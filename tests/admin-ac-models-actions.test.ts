import { beforeEach, describe, expect, it, vi } from 'vitest';

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
const getMe = vi.fn<() => Promise<unknown>>();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
  getMe: () => getMe(),
}));
const updateTag = vi.fn();
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ updateTag: (t: string) => updateTag(t), revalidatePath: (p: string) => revalidatePath(p) }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

import { saveAcModel, setAcModelHidden } from '@/app/admin/actions/ac-models';
import { AC_MODELS, type AcModel } from '@/lib/ac-models';
import { AC_ADMIN_MESSAGES as M, toAcValues } from '@/lib/admin/ac-models';
import { AdminAuthError, AdminForbiddenError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';

const PATH = '/content/shop.ac-models';
const A: AcModel = { id: 'a', brand: 'Voltas', model: 'A1', ton: 1, stars: 3, type: 'split', inverter: true };
const B: AcModel = { ...A, id: 'b', model: 'B1', hidden: true };
const NEW = { brand: 'Voltas', model: 'C1', ton: '2', stars: '', type: 'cassette', inverter: false, photo: '' };
const missing = () => new PysError(404, 'NOT_FOUND', 'Content block not found');

/** PYS with this published list (null: the block does not exist). */
function pys(published: unknown, opts: { put?: Error; publish?: Error } = {}) {
  adminRequest.mockImplementation(async (method) => {
    if (method === 'GET') {
      if (published === null) throw missing();
      return { key: 'shop.ac-models', published, draft: { models: [] } };
    }
    if (method === 'PUT' && opts.put) throw opts.put;
    if (method === 'POST' && opts.publish) throw opts.publish;
    return {};
  });
}
const sentModels = () => (adminRequest.mock.calls.find((c) => c[0] === 'PUT')![2] as { body: { models: unknown[] } }).body.models;
const methods = () => adminRequest.mock.calls.map((c) => c[0]);

beforeEach(() => {
  adminRequest.mockReset();
  getMe.mockReset().mockResolvedValue({ roles: ['ESS_ADMIN'] });
  updateTag.mockReset();
  revalidatePath.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('who may change', () => {
  it('refuses ESS Staff before PYS is asked anything', async () => {
    getMe.mockResolvedValue({ roles: ['ESS_STAFF'] });
    expect(await saveAcModel({ values: NEW })).toEqual({ forbidden: true });
    expect(await setAcModelHidden('a', true)).toEqual({ forbidden: true });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('returns an ended session and missing access as flags', async () => {
    getMe.mockRejectedValue(new AdminAuthError());
    expect(await saveAcModel({ values: NEW })).toEqual({ authError: true });
    getMe.mockRejectedValue(new AdminForbiddenError());
    expect(await setAcModelHidden('a', true)).toEqual({ forbidden: true });
  });
});

describe('saving', () => {
  it('reads the published list, writes it with the one change, publishes and expires the public cache', async () => {
    pys({ models: [A, B] });
    const answer = await saveAcModel({ values: NEW });
    expect(answer.ok).toBe(true);
    expect(methods()).toEqual(['GET', 'PUT', 'POST']);
    expect(adminRequest.mock.calls.map((c) => c[1])).toEqual([PATH, PATH, `${PATH}/publish`]);
    expect(sentModels().slice(0, 2)).toEqual([A, B]);
    expect(sentModels()[2]).toMatchObject({ model: 'C1', ton: 2, stars: null, type: 'cassette' });
    expect(answer.models).toHaveLength(3);
    expect(updateTag).toHaveBeenCalledWith('content');
    expect(revalidatePath).toHaveBeenCalledWith('/admin/ac-models');
  });

  it('the first save writes the whole built-in list plus the change', async () => {
    pys(null);
    await saveAcModel({ values: NEW });
    expect(sentModels()).toHaveLength(AC_MODELS.length + 1);
    expect(sentModels().slice(0, AC_MODELS.length)).toEqual(AC_MODELS);
  });

  it('a block saved but never published also starts from the built-in list', async () => {
    adminRequest.mockImplementation(async (m) => (m === 'GET' ? { published: null, draft: { models: [A] } } : {}));
    await setAcModelHidden(AC_MODELS[0].id, true);
    expect(sentModels()).toHaveLength(AC_MODELS.length);
  });

  it.each([
    ['PYS asleep', () => new PysError(503, 'PYS_UNREACHABLE', 'x')],
    ['a server error', () => new PysError(500, 'HTTP_500', 'x')],
    ['a 404 that is not PYS saying "not found"', () => new PysError(404, 'HTTP_404', 'x')],
    ['another failure', () => new Error('x')],
  ])('%s on reading saves nothing', async (_n, error) => {
    adminRequest.mockRejectedValue(error());
    expect(await saveAcModel({ values: NEW })).toEqual({ error: M.unreachable });
    expect(methods()).toEqual(['GET']);
  });

  it.each([undefined, {}, { published: 'x' }, { published: { models: 'x' } }, { published: { models: [] } }, { published: { models: [{ junk: 1 }] } }])(
    'a bad answer %o saves nothing',
    async (answer) => {
      adminRequest.mockResolvedValue(answer);
      expect(await setAcModelHidden(AC_MODELS[0].id, true)).toEqual({ error: M.unreachable });
      expect(methods()).toEqual(['GET']);
    },
  );

  it('checks the values again and sends nothing when they are bad', async () => {
    pys({ models: [A] });
    expect((await saveAcModel({ values: { ...NEW, ton: '99' } })).fields).toEqual({ ton: M.ton });
    expect(await saveAcModel(null as never)).toEqual({ error: M.notSaved });
    expect(await setAcModelHidden('a', 'yes' as never)).toEqual({ error: M.notSaved });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('says it was not saved when publishing failed', async () => {
    pys({ models: [A] }, { publish: new PysError(503, 'PYS_UNREACHABLE', 'x') });
    expect(await saveAcModel({ values: NEW })).toEqual({ error: M.notPublished });
    expect(updateTag).not.toHaveBeenCalled();
  });

  it('does not publish when storing failed', async () => {
    pys({ models: [A] }, { put: new PysError(400, 'BAD_REQUEST', 'x') });
    expect(await saveAcModel({ values: NEW })).toEqual({ error: M.notSaved });
    expect(methods()).toEqual(['GET', 'PUT']);
  });

  it('edits one row, keeping the others', async () => {
    pys({ models: [A, B] });
    await saveAcModel({ id: 'a', before: A, values: { ...toAcValues(A), stars: '5' } });
    expect(sentModels()).toEqual([{ ...A, stars: 5 }, B]);
  });

  it('refuses a changed row and sends back the new values', async () => {
    const now = { ...A, ton: 1.5 };
    pys({ models: [now, B] });
    const answer = await saveAcModel({ id: 'a', before: A, values: toAcValues(A) });
    expect(answer).toEqual({ error: M.changed, current: now, models: [now, B] });
    expect(methods()).toEqual(['GET']);
  });

  it('says a row that is gone is gone', async () => {
    pys({ models: [B] });
    expect(await saveAcModel({ id: 'a', before: A, values: toAcValues(A) })).toEqual({ error: M.gone, models: [B] });
  });

  it('hides and shows one row', async () => {
    pys({ models: [A, B] });
    await setAcModelHidden('b', false);
    expect(sentModels()).toEqual([A, { ...B, hidden: undefined }]);
    expect('hidden' in (sentModels()[1] as object)).toBe(false);
  });
});
