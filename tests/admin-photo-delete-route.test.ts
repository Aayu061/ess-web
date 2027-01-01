import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---- Fakes: the admin session, Next's request-time marker and the PYS admin client ----
let session: { accessToken: string } | null = null;
vi.mock('@/lib/admin/session', () => ({ getAdminSession: async () => session }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: async () => {},
}));
const adminRequest = vi.fn();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (...args: unknown[]) => adminRequest(...args),
}));

import { DELETE } from '@/app/api/admin/photos/route';
import { AdminAuthError, AdminForbiddenError, AdminValidationError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';

const BUCKET = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos';
const PATH = '2026-12-10/9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11.jpg';
const URL_OK = `${BUCKET}/${PATH}`;
const GENERIC = 'The photo could not be deleted. Please try again.';
const del = (body: unknown) => DELETE(new Request('http://x/api/admin/photos', { method: 'DELETE', body: typeof body === 'string' ? body : JSON.stringify(body) }));

beforeEach(() => {
  session = { accessToken: 't' };
  adminRequest.mockReset();
  // First the AC models list is read (no list saved yet), then the photo is deleted.
  adminRequest.mockImplementation(async (method: string) => (method === 'GET' ? { published: null } : { deleted: true, path: PATH }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function answer(res: Response) {
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  return { status: res.status, body: (await res.json()) as { error?: string; deleted?: boolean } };
}

describe('DELETE /api/admin/photos', () => {
  it('401 without an admin session (PYS is not asked)', async () => {
    session = null;
    expect((await answer(await del({ url: URL_OK }))).status).toBe(401);
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('400 for anything that is not an ESS uploaded photo, a seller folder included', async () => {
    const bad = [
      'voltas-185v.jpg',
      `${BUCKET}/sellers/COOLCO/${PATH}`,
      `${URL_OK}?x=1`,
      URL_OK.replace('ess-product-photos', 'other'),
      PATH,
      null,
      7,
    ];
    for (const url of bad) expect((await answer(await del({ url }))).status).toBe(400);
    expect((await answer(await del('not json'))).status).toBe(400);
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('sends PYS exactly the path taken from the address', async () => {
    const res = await answer(await del({ url: URL_OK }));
    expect(res).toEqual({ status: 200, body: { deleted: true } });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/product-photos/delete', { path: PATH });
  });

  it('409 when a model on the AC models page uses the photo, hidden ones too: nothing is deleted', async () => {
    const model = { id: 'a', brand: 'Voltas', model: 'SAC-1', ton: 1, stars: 3, type: 'split', inverter: true, hidden: true, photo: URL_OK };
    adminRequest.mockResolvedValue({ published: { models: [model] } });
    const res = await answer(await del({ url: URL_OK }));
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('Voltas SAC-1');
    expect(adminRequest).not.toHaveBeenCalledWith('POST', expect.anything(), expect.anything());
  });

  it('409 passes on the PYS message as it is', async () => {
    adminRequest.mockRejectedValue(new PysError(409, 'PHOTO_IN_USE', 'A listing uses this photo.'));
    expect(await answer(await del({ url: URL_OK }))).toEqual({ status: 409, body: { error: 'A listing uses this photo.' } });
  });

  it('maps the other errors in the same style as the upload link', async () => {
    const cases: Array<[Error, number, string]> = [
      [new AdminAuthError(), 401, 'Please sign in again.'],
      [new AdminForbiddenError(), 403, "You don't have access to this."],
      [new AdminValidationError({}), 400, GENERIC],
      [new PysError(400, 'BAD_REQUEST', 'Bad path'), 400, GENERIC],
      [new PysError(503, 'PHOTO_DELETE_UNAVAILABLE', 'secret detail'), 502, GENERIC],
      [new Error('down'), 502, GENERIC],
    ];
    for (const [err, status, error] of cases) {
      adminRequest.mockRejectedValue(err);
      expect(await answer(await del({ url: URL_OK }))).toEqual({ status, body: { error } });
    }
  });

  it('logs only the error name', async () => {
    adminRequest.mockRejectedValue(new PysError(500, 'X', 'secret detail'));
    await del({ url: URL_OK });
    expect(console.error).toHaveBeenCalledWith('photo delete failed', 'PysError');
  });
});
