// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
const me = { current: { roles: ['ESS_ADMIN'] } as unknown };
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
  getMe: async () => me.current,
}));
vi.mock('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {} }));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/ac-models' }) }));

import { AcModelsScreen } from '@/components/admin/ac-models-view';
import { AC_MODELS, type AcModel } from '@/lib/ac-models';
import { AC_ADMIN_MESSAGES as M } from '@/lib/admin/ac-models';
import { ADMIN_NAV, visibleNav } from '@/lib/admin/nav';
import { AdminAuthError, AdminForbiddenError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';

const A: AcModel = { id: 'a', brand: 'Voltas', model: 'SAC-1', ton: 1, stars: 3, type: 'split', inverter: true };
const B: AcModel = { id: 'b', brand: 'Akabishi', model: 'RWM 2', ton: 1.5, stars: null, type: 'window', inverter: false, hidden: true };
let published: AcModel[];

beforeEach(() => {
  me.current = { roles: ['ESS_ADMIN'] };
  published = [A, B];
  router.replace.mockReset();
  adminRequest.mockReset().mockImplementation(async (method, _path, body) => {
    if (method === 'GET') return { published: { models: published }, draft: {} };
    if (method === 'PUT') published = (body as { body: { models: AcModel[] } }).body.models;
    return {};
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(cleanup);

const open = async () => render((await AcModelsScreen()) as ReactElement);
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('menu', () => {
  it('has "AC models" after Products, for ESS Staff too', () => {
    const labels = ADMIN_NAV.map((i) => i.label);
    expect(labels[labels.indexOf('Products') + 1]).toBe('AC models');
    expect(visibleNav(['ESS_STAFF']).map((i) => i.href)).toContain('/admin/ac-models');
  });
});

describe('the page', () => {
  it('lists the models with their facts and whether they are on the website', async () => {
    await open();
    expect(heading()).toBe('AC models (2)');
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Brand', 'Model', 'Ton', 'Stars', 'Type', 'Inverter', 'On website', 'Change']);
    const cells = (i: number) => within(rows()[i]).getAllByRole('cell').slice(0, 7).map((c) => c.textContent!.replace(/^(Brand|Model|Ton|Stars|Type|Inverter|On website)/, ''));
    expect(cells(0)).toEqual(['Voltas', 'SAC-1', '1', '3', 'Split', 'Yes', 'Yes']);
    expect(cells(1)).toEqual(['Akabishi', 'RWM 2', '1.5', 'Not rated', 'Window', 'No', 'Hidden']);
  });

  it('starts from the built-in list when nothing was saved yet', async () => {
    adminRequest.mockRejectedValue(new PysError(404, 'NOT_FOUND', 'x'));
    await open();
    expect(heading()).toBe(`AC models (${AC_MODELS.length})`);
  });

  it.each([new PysError(503, 'PYS_UNREACHABLE', 'x'), new PysError(500, 'HTTP_500', 'x')])('shows "couldn\'t reach PYS", never the built-in list, on %o', async (error) => {
    adminRequest.mockRejectedValue(error);
    await open();
    expect(screen.getByRole('alert').textContent).toContain("We couldn't reach PYS");
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('sends an ended session to sign in and no access away', async () => {
    adminRequest.mockRejectedValue(new AdminAuthError());
    await expect(AcModelsScreen()).rejects.toMatchObject({ url: '/admin/login?expired=1&next=%2Fadmin%2Fac-models' });
    adminRequest.mockRejectedValue(new AdminForbiddenError());
    await expect(AcModelsScreen()).rejects.toMatchObject({ url: '/admin/no-access' });
  });

  it('lets ESS Staff look only', async () => {
    me.current = { roles: ['ESS_STAFF'] };
    await open();
    expect(rows()).toHaveLength(2);
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add a model' })).toBeNull();
  });

  it('searches the model number and filters by brand', async () => {
    await open();
    type('Search by model number', 'sac1');
    expect(rows()).toHaveLength(1);
    type('Search by model number', '');
    type('Brand', 'Akabishi');
    expect(rows()).toHaveLength(1);
    expect(screen.getByText('Showing 1 of 2')).toBeTruthy();
    type('Search by model number', 'zzz');
    expect(screen.getByText('No model matches.')).toBeTruthy();
  });

  it('adds a variant of an existing model number', async () => {
    await open();
    press('Add a model');
    type(/^Brand \(/, 'Voltas');
    type(/^Model number/, 'SAC-1');
    type(/^Ton/, '2');
    type(/^Stars/, '5');
    type(/^Type/, 'floor');
    type(/^Inverter/, 'no');
    press('Save');
    await waitFor(() => expect(heading()).toBe('AC models (3)'));
    expect(published[2]).toMatchObject({ brand: 'Voltas', model: 'SAC-1', ton: 2, stars: 5, type: 'floor', inverter: false });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(M.saved);
  });

  it('uploads a photo for one model; Save waits for it, and no other photos are offered', async () => {
    const photo = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos/2026-12-31/9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11.png';
    let arrived: (r: Response) => void = () => {};
    const fetchMock = vi.fn((url: string) => (url === '/api/admin/photos/upload-link' ? Promise.resolve(Response.json({ signedUrl: 'https://abcdefghijklmnopqrst.supabase.co/put', publicUrl: photo })) : new Promise<Response>((r) => (arrived = r))));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await open();
      press('Edit Voltas SAC-1, 1 ton, 3 star');
      expect(screen.queryAllByRole('radio')).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
      fireEvent.change(screen.getByLabelText('Upload a photo'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(save.disabled).toBe(true);
      arrived(new Response(null, { status: 200 }));
      await waitFor(() => expect(save.disabled).toBe(false));
      press('Save');
      await waitFor(() => expect(published[0]).toEqual({ ...A, photo }));
      expect(published[1]).toEqual(B);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('takes a new brand typed by hand', async () => {
    await open();
    press('Add a model');
    type(/^Brand \(/, '+new');
    type(/^New brand/, 'Daikin');
    type(/^Model number/, 'D1');
    type(/^Ton/, '1');
    press('Save');
    await waitFor(() => expect(published[2]?.brand).toBe('Daikin'));
  });

  it('shows messages beside the fields and sends nothing', async () => {
    await open();
    press('Add a model');
    press('Save');
    for (const text of [M.brandEmpty, M.modelEmpty, M.ton]) expect(screen.getByText(text)).toBeTruthy();
    expect(adminRequest.mock.calls.filter((c) => c[0] === 'PUT')).toEqual([]);
  });

  it('refuses a duplicate and keeps the form', async () => {
    await open();
    press('Add a model');
    type(/^Brand \(/, 'Voltas');
    type(/^Model number/, 'sac 1');
    type(/^Ton/, '1');
    type(/^Stars/, '3');
    press('Save');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(M.duplicate));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('edits a row, and Cancel closes the form', async () => {
    await open();
    press('Edit Voltas SAC-1, 1 ton, 3 star');
    expect((screen.getByLabelText(/^Model number/) as HTMLInputElement).value).toBe('SAC-1');
    press('Cancel');
    expect(screen.queryByLabelText(/^Model number/)).toBeNull();
    press('Edit Voltas SAC-1, 1 ton, 3 star');
    type(/^Model number/, 'SAC-9');
    press('Save');
    await waitFor(() => expect(published[0].model).toBe('SAC-9'));
    expect(published[0].id).toBe('a');
  });

  it('shows the new values when someone else changed the row', async () => {
    await open();
    press('Edit Voltas SAC-1, 1 ton, 3 star');
    published = [{ ...A, ton: 2 }, B];
    press('Save');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(M.changed));
    expect((screen.getByLabelText(/^Ton/) as HTMLInputElement).value).toBe('2');
  });

  it('hides and shows a row', async () => {
    await open();
    press('Hide Voltas SAC-1, 1 ton, 3 star');
    await waitFor(() => expect(published[0].hidden).toBe(true));
    await screen.findByRole('button', { name: 'Show Voltas SAC-1, 1 ton, 3 star' });
    // The buttons stay off until the first save has finished.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Show Akabishi RWM 2, 1.5 ton' }) as HTMLButtonElement).disabled).toBe(false));
    press('Show Akabishi RWM 2, 1.5 ton');
    await screen.findByRole('button', { name: 'Hide Akabishi RWM 2, 1.5 ton' });
    expect(published[1].hidden).toBeUndefined();
  });

  it('says so at the top when the row to hide is gone', async () => {
    await open();
    published = [B];
    press('Hide Voltas SAC-1, 1 ton, 3 star');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(M.gone));
    expect(heading()).toBe('AC models (1)');
  });

  it('says that an edited hidden AC is still hidden', async () => {
    await open();
    press('Edit Akabishi RWM 2, 1.5 ton');
    type(/^Ton/, '2');
    press('Save');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(M.savedHidden));
    expect(published[1]).toMatchObject({ ton: 2, hidden: true });
  });

  it('keeps the keyboard in place after Cancel, Hide and a failed check', async () => {
    await open();
    const press2 = (name: string) => {
      screen.getByRole('button', { name }).focus();
      press(name);
    };
    press2('Edit Voltas SAC-1, 1 ton, 3 star');
    press2('Cancel');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Voltas SAC-1, 1 ton, 3 star' })));
    press2('Add a model');
    press2('Save');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Brand \(/)));
    press2('Cancel');
    // A browser drops the focus of a button that is switched off; jsdom does not.
    screen.getByRole('button', { name: 'Hide Voltas SAC-1, 1 ton, 3 star' }).focus();
    press('Hide Voltas SAC-1, 1 ton, 3 star');
    (document.activeElement as HTMLElement).blur();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show Voltas SAC-1, 1 ton, 3 star' })));
  });

  it('allows one change at a time', async () => {
    await open();
    let finish!: () => void;
    adminRequest.mockImplementation(() => new Promise((resolve) => (finish = () => resolve({ published: { models: published } }))));
    press('Hide Voltas SAC-1, 1 ton, 3 star');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Show Akabishi RWM 2, 1.5 ton' }) as HTMLButtonElement).disabled).toBe(true));
    finish();
  });
});
