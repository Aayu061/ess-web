// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Activity, type ReactElement } from 'react';
import { renderToString } from 'react-dom/server';

// ---- Fakes: the server actions, the router, PYS answers by path, redirect()/notFound() throwing like Next ----

type State = Record<string, unknown>;
const createListingAction = vi.fn<(sellerId: unknown, fd: FormData) => Promise<State>>(async () => ({}));
const createChangeDraftAction = vi.fn<(productId: unknown, fd: FormData, loaded: unknown) => Promise<State>>(async () => ({}));
const saveDraftAction = vi.fn<(...args: unknown[]) => Promise<State>>(async () => ({ ok: true }));
const withdrawListingAction = vi.fn<(id: unknown) => Promise<State>>(async () => ({ ok: true }));
const setStockAction = vi.fn<(id: unknown, stock: unknown) => Promise<State>>(async () => ({ ok: true }));
const takeDownAction = vi.fn<(id: unknown) => Promise<State>>(async () => ({ ok: true }));
const putBackAction = vi.fn<(id: unknown) => Promise<State>>(async () => ({ ok: true }));
const setDisplayOrderAction = vi.fn<(id: unknown, n: unknown) => Promise<State>>(async () => ({ ok: true }));
vi.mock('@/app/admin/actions/listings', () => ({
  createListingAction: (...a: [unknown, FormData]) => createListingAction(...a),
  createChangeDraftAction: (...a: [unknown, FormData, unknown]) => createChangeDraftAction(...a),
  saveDraftAction: (...a: unknown[]) => saveDraftAction(...a),
  withdrawListingAction: (...a: [unknown]) => withdrawListingAction(...a),
  setStockAction: (...a: [unknown, unknown]) => setStockAction(...a),
  takeDownAction: (...a: [unknown]) => takeDownAction(...a),
  putBackAction: (...a: [unknown]) => putBackAction(...a),
  setDisplayOrderAction: (...a: [unknown, unknown]) => setDisplayOrderAction(...a),
}));

const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
class NotFound extends Error {}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/products',
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  notFound: () => {
    throw new NotFound('not found');
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected || err instanceof NotFound) throw err;
  },
}));

const answers = new Map<string, unknown>();
const adminRequest = vi.fn(async (_method: string, path: string) => {
  const a = answers.get(path);
  if (a instanceof Error) throw a;
  if (a === undefined) throw new Error(`unexpected PYS call ${path}`);
  return a;
});
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string) => adminRequest(method, path),
  getMe: async () => adminRequest('GET', '/me'),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/products' }) }));

import { PysError } from '@/lib/pys/client';
import { PHOTO_ORIGIN } from '@/lib/product-photo';
import { PRODUCT_MESSAGES } from '@/lib/admin/product-form';
import type { RevisionView, SellerOption } from '@/lib/admin/listings';
import type { AdminProduct } from '@/lib/admin/types';
import { PhotoPicker } from '@/components/admin/photo-picker';
import { ProductForm } from '@/components/admin/product-form';
import { ProductsTable } from '@/components/admin/products-table';
import { ProductEditScreen, ProductNewScreen, ProductsScreen } from '@/components/admin/products-view';

const product = (extra: Partial<AdminProduct> = {}): AdminProduct => ({
  id: 'daikin-ftkm50-1a2b3c',
  name: 'Daikin 1.5 Ton 5 Star Inverter Split AC',
  category: 'residential',
  brand: 'Daikin',
  modelNumber: 'FTKM50',
  tonnage: '1.5 TR',
  starRating: '5 Star',
  price: 45990,
  mrp: 58400,
  stock: 4,
  inStock: true,
  isCustomQuote: false,
  description: 'Quiet inverter split AC for a bedroom.',
  coolingCapacity: null,
  powerConsumption: null,
  refrigerant: 'R32',
  noiseLevel: null,
  dimensions: null,
  warranty: null,
  keyFeatures: ['Copper condenser'],
  imageUrl: `${PHOTO_ORIGIN}/images/products/daikin-ftkm71u.jpg`,
  spaceType: 'homes',
  idealFor: null,
  countryOfOrigin: null,
  manufacturerName: null,
  manufacturerAddress: null,
  consumerCare: null,
  isPublished: true,
  displayOrder: 100,
  seller: null,
  updatedAt: null,
  ...extra,
});

const LEGAL = { manufacturerName: 'Daikin Airconditioning India Pvt Ltd', manufacturerAddress: 'Neemrana, Rajasthan 301705', consumerCare: '1800 102 5200' };
const PHOTOS = ['daikin-ftkm71u.jpg', 'voltas-185v.jpg'];
const UPLOADED = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos/2026-12-10/9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11.jpg';
const UPLOADED_NAME = 'Uploaded photo (2026-12-10)';
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ photos: PHOTOS, uploaded: [UPLOADED] }), { status: 200 }));

const SELLERS: SellerOption[] = [
  { id: '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11', name: 'Acme Traders', code: 'ACME', status: 'PENDING_REVIEW' },
  { id: 'e5500000-0000-4000-8000-000000000001', name: 'Extreme Sales Service', code: 'ESS', status: 'ACTIVE' },
];
const ESS_SELLER_ID = SELLERS[1].id;

beforeEach(() => {
  for (const f of [createListingAction, createChangeDraftAction, saveDraftAction, withdrawListingAction, setStockAction, takeDownAction, putBackAction, setDisplayOrderAction]) {
    f.mockReset();
    f.mockImplementation(async () => ({ ok: true }));
  }
  createListingAction.mockImplementation(async () => ({}));
  createChangeDraftAction.mockImplementation(async () => ({}));
  router.replace.mockClear();
  router.refresh.mockClear();
  // jsdom has no modal dialogs: the open attribute is enough to show or hide the box
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  answers.clear();
  answers.set('/me', { roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'a@example.com' });
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = (label: RegExp | string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: RegExp | string, value: string) => fireEvent.change(field(label), { target: { value } });

describe('PhotoPicker', () => {
  it('lists the given photos and "Drawn AC (no photo)", with the current one chosen', () => {
    const onChange = vi.fn();
    render(<PhotoPicker photos={PHOTOS} value="voltas-185v.jpg" onChange={onChange} />);
    const group = screen.getByRole('radiogroup', { name: 'Photo' });
    const options = within(group).getAllByRole('radio');
    expect(options.map((o) => o.getAttribute('aria-label') ?? (o as HTMLInputElement).labels?.[0]?.textContent?.trim())).toEqual([
      'Drawn AC (no photo)',
      'daikin-ftkm71u.jpg',
      'voltas-185v.jpg',
    ]);
    expect((within(group).getByRole('radio', { name: 'voltas-185v.jpg' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(group).getByRole('radio', { name: 'Drawn AC (no photo)' }));
    expect(onChange).toHaveBeenCalledWith('');
    fireEvent.click(within(group).getByRole('radio', { name: 'daikin-ftkm71u.jpg' }));
    expect(onChange).toHaveBeenLastCalledWith('daikin-ftkm71u.jpg');
  });

  it('keeps a chosen photo that is no longer in the folder, so saving does not drop it silently', () => {
    render(<PhotoPicker photos={PHOTOS} value="old-photo.jpg" onChange={() => {}} />);
    expect((screen.getByRole('radio', { name: /old-photo\.jpg/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('says when the photos are still loading or could not be loaded, and still offers the drawn AC', () => {
    const { rerender } = render(<PhotoPicker photos={null} value="" onChange={() => {}} />);
    expect(screen.getByText('Loading the photos…')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Drawn AC (no photo)' })).toBeTruthy();
    rerender(<PhotoPicker photos={null} failed value="" onChange={() => {}} />);
    expect(screen.getByText(/couldn't load the photos/)).toBeTruthy();
  });
});

const chooseSeller = (id = ESS_SELLER_ID) => fireEvent.change(screen.getByLabelText(/^Seller/), { target: { value: id } });

describe('ProductForm (new listing)', () => {
  it('before the page is ready, pressing the button cannot put the details in the address (no GET form)', () => {
    const forms = renderToString(<ProductForm mode="create" sellers={SELLERS} />).match(/<form[^>]*>/g) ?? [];
    expect(forms.length).toBeGreaterThan(0);
    for (const tag of forms) expect(tag).toMatch(/method="post"|action="javascript:/i);
  });

  it('offers the given sellers in a picker, and no stock, shop order, product id or "show" box', () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    const picker = screen.getByLabelText(/^Seller/) as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => o.textContent)).toEqual(['Choose a seller…', 'Acme Traders (ACME, waiting for review)', 'Extreme Sales Service (ESS)']);
    for (const label of [/^Units in stock/, /^Order in the shop/, /^Product ID/, 'Show on the website']) expect(screen.queryByLabelText(label)).toBeNull();
    expect(screen.getByText(/saved as a draft/i)).toBeTruthy();
  });

  it('loads the photo list from /api/admin/photos for the picker', async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    expect(await screen.findByRole('radio', { name: UPLOADED_NAME })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/photos', expect.objectContaining({ cache: 'no-store' }));
    expect(screen.getByRole('radio', { name: 'No photo yet' })).toBeTruthy();
  });

  it('an admin can delete an uploaded photo, and it leaves the list', async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    await screen.findByRole('radio', { name: UPLOADED_NAME });
    fireEvent.click(screen.getByRole('button', { name: 'Delete uploaded photo (2026-12-10)' }));
    await act(async () => {
      fireEvent.click(screen.getByText('Delete photo', { selector: 'button' }));
    });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/photos', expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ url: UPLOADED }) }));
    expect(screen.queryByRole('radio', { name: UPLOADED_NAME })).toBeNull();
  });

  it('offers only uploaded photos (PYS bucket) and the drawn AC, never the site-folder photos', async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    await screen.findByRole('radio', { name: UPLOADED_NAME });
    const group = screen.getByRole('radiogroup', { name: 'Photo' });
    const names = within(group).getAllByRole('radio').map((r) => (r as HTMLInputElement).value);
    expect(names).toEqual(['', UPLOADED]);
    expect(screen.getByRole('radio', { name: 'No photo yet' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'voltas-185v.jpg' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'daikin-ftkm71u.jpg' })).toBeNull();
  });

  it("shows the owner's rule about claims next to the description and key features", async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    const note = screen.getAllByRole('note').find((n) => /arrival times/.test(n.textContent ?? ''))!;
    for (const word of [/arrival times/, /genuine/, /OEM/, /certified/, /verified/, /reviews/]) expect(note.textContent).toMatch(word);
    await screen.findByRole('radio', { name: UPLOADED_NAME });
  });

  it('updates the preview card as you type', async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(within(preview).getByRole('article', { name: 'New AC' })).toBeTruthy();
    type(/^Name/, 'Voltas 1.5 Ton 3 Star Window AC');
    type(/^Price/, '32,990');
    expect(within(preview).getByRole('article', { name: 'Voltas 1.5 Ton 3 Star Window AC' })).toBeTruthy();
    expect(preview.textContent).toContain('₹32,990');
    await screen.findByRole('radio', { name: UPLOADED_NAME });
  });

  it('needs a seller before anything is sent', async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    type(/^Name/, 'Voltas 1.5 Ton Window AC');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Choose the seller this product belongs to.')).toBeTruthy();
    expect(createListingAction).not.toHaveBeenCalled();
  });

  it("says \"Price can't be more than the MRP.\" and sends nothing", async () => {
    render(<ProductForm mode="create" sellers={SELLERS} />);
    chooseSeller();
    type(/^Name/, 'Voltas 1.5 Ton Window AC');
    type(/^Price/, '60,000');
    type(/^MRP/, '50,000');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText("Price can't be more than the MRP.")).toBeTruthy();
    expect(field(/^Price/).getAttribute('aria-invalid')).toBe('true');
    expect(createListingAction).not.toHaveBeenCalled();
  });

  it('saves the draft once for the chosen seller, even on a double click, and keeps what was typed when PYS refuses', async () => {
    let finish: (s: State) => void = () => {};
    createListingAction.mockImplementation(() => new Promise((r) => (finish = r)));
    render(<ProductForm mode="create" sellers={SELLERS} />);
    chooseSeller();
    type(/^Name/, 'Voltas 1.5 Ton Window AC');
    const button = screen.getByRole('button', { name: 'Save draft' });
    const formEl = button.closest('form')!;
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.submit(formEl);
    });
    expect(createListingAction).toHaveBeenCalledTimes(1);
    expect(createListingAction.mock.calls[0][0]).toBe(ESS_SELLER_ID);
    expect((createListingAction.mock.calls[0][1] as FormData).get('name')).toBe('Voltas 1.5 Ton Window AC');
    await act(async () => finish({ fields: { brand: 'Enter the brand' } }));
    expect(await screen.findByText('Enter the brand')).toBeTruthy();
    expect(field(/^Name/).value).toBe('Voltas 1.5 Ton Window AC');
  });

  it('sends the person to sign in again when the session has ended', async () => {
    createListingAction.mockResolvedValueOnce({ authError: true });
    render(<ProductForm mode="create" sellers={SELLERS} />);
    chooseSeller();
    type(/^Name/, 'Voltas 1.5 Ton Window AC');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/login\?expired=1&next=/));
  });
});

describe('ProductForm (change a live product)', () => {
  it('before the page is ready, pressing the button cannot put the details in the address (no GET form)', () => {
    const forms = renderToString(<ProductForm mode="change" product={product()} />).match(/<form[^>]*>/g) ?? [];
    expect(forms.length).toBeGreaterThan(0);
    for (const tag of forms) expect(tag).toMatch(/method="post"|action="javascript:/i);
  });

  it("starts with the product's details and its photo chosen, with no seller picker", async () => {
    render(<ProductForm mode="change" product={product()} />);
    expect(field(/^Name/).value).toBe('Daikin 1.5 Ton 5 Star Inverter Split AC');
    expect(field(/^Price/).value).toBe('45990');
    expect(screen.queryByLabelText(/^Seller/)).toBeNull();
    await screen.findByRole('radio', { name: UPLOADED_NAME });
    // The live product's photo is preselected.
    const live = screen.getByRole('radio', { name: /daikin-ftkm71u\.jpg/ }) as HTMLInputElement;
    expect(live.checked).toBe(true);
  });

  it('saves a draft change for this product, sending the live details to compare with', async () => {
    render(<ProductForm mode="change" product={product()} />);
    type(/^Price/, '44,990');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(createChangeDraftAction).toHaveBeenCalledTimes(1));
    const [id, fd, loaded] = createChangeDraftAction.mock.calls[0];
    expect(id).toBe('daikin-ftkm50-1a2b3c');
    expect((fd as FormData).get('price')).toBe('44,990');
    expect(loaded).toMatchObject({ price: '45990', name: 'Daikin 1.5 Ton 5 Star Inverter Split AC' });
  });

  it('shows the PYS field messages on the fields', async () => {
    createChangeDraftAction.mockResolvedValueOnce({ fields: { price: "Price can't be more than the MRP." } });
    render(<ProductForm mode="change" product={product()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText("Price can't be more than the MRP.")).toBeTruthy();
  });
});

describe('ProductForm (open draft)', () => {
  const draft = (over: Partial<RevisionView> = {}): RevisionView =>
    ({
      id: 'd1',
      productId: 'daikin-ftkm50-1a2b3c',
      kind: 'CHANGE',
      status: 'DRAFT',
      payload: { price: 44990 },
      before: { price: 45990 },
      live: { name: 'Daikin 1.5 Ton 5 Star Inverter Split AC', category: 'residential', price: 45990, mrp: 58400, starRating: '5 Star', ...LEGAL, stock: 4, isPublished: true },
      updatedAt: '2026-12-10T10:15:30.123456+00:00',
      ...over,
    }) as RevisionView;

  it("starts with the live details with the draft's changes on top", () => {
    render(<ProductForm mode="draft" revision={draft()} />);
    expect(field(/^Name/).value).toBe('Daikin 1.5 Ton 5 Star Inverter Split AC');
    expect(field(/^Price/).value).toBe('44990');
  });

  it('saves with the updatedAt it loaded, and "Save and send for review" asks to send after saving', async () => {
    render(<ProductForm mode="draft" revision={draft({ payload: { price: 44990, imageUrl: UPLOADED } })} />);
    type(/^Price/, '43,990');
    fireEvent.click(screen.getByRole('button', { name: 'Save and send for review' }));
    await waitFor(() => expect(saveDraftAction).toHaveBeenCalledTimes(1));
    const args = saveDraftAction.mock.calls[0];
    expect(args.slice(0, 3)).toEqual(['d1', '2026-12-10T10:15:30.123456+00:00', 'CHANGE']);
    expect((args[3] as FormData).get('price')).toBe('43,990');
    expect(args[4]).toMatchObject({ price: '45990' });
    expect(args[5]).toBe(true);
    expect(await screen.findByText('Sent for review.')).toBeTruthy();
  });

  it('"Save draft" only saves; a stale draft (409) shows PYS\'s sentence with Reload', async () => {
    saveDraftAction.mockResolvedValueOnce({ conflict: true, error: 'This listing changed. Reload it and try again.' });
    render(<ProductForm mode="draft" revision={draft()} />);
    type(/^Price/, '43,990');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('This listing changed. Reload it and try again.')).toBeTruthy();
    expect(saveDraftAction.mock.calls[0][5]).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(router.refresh).toHaveBeenCalled();
  });

  it('keeps what PYS saved when sending is refused, and shows the missing details on their fields', async () => {
    saveDraftAction.mockResolvedValueOnce({ fields: { brand: 'Enter the brand' }, revision: { updatedAt: 'NEXT' } });
    render(<ProductForm mode="draft" revision={draft({ payload: { price: 44990, imageUrl: UPLOADED } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save and send for review' }));
    expect(await screen.findByText('Enter the brand')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(saveDraftAction).toHaveBeenCalledTimes(2));
    expect(saveDraftAction.mock.calls[1][1]).toBe('NEXT');
  });

  describe('sending for review needs an uploaded photo', () => {
    const asked = () => saveDraftAction.mock.calls.length;

    it('refuses "No photo yet" before any call, with the message on the photo field; saving a draft stays allowed', async () => {
      render(<ProductForm mode="draft" revision={draft({ live: { ...draft().live, imageUrl: null } as never })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Save and send for review' }));
      expect(await screen.findByText('Upload a photo before sending for review')).toBeTruthy();
      expect(asked()).toBe(0);
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(asked()).toBe(1));
      expect(saveDraftAction.mock.calls[0][5]).toBe(false);
    });

    it('refuses a legacy site-folder photo kept in a change draft', async () => {
      render(<ProductForm mode="draft" revision={draft({ live: { ...draft().live, imageUrl: product().imageUrl } as never })} />);
      expect((screen.getByRole('radio', { name: /daikin-ftkm71u\.jpg/ }) as HTMLInputElement).checked).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Save and send for review' }));
      expect(await screen.findByText('Upload a photo before sending for review')).toBeTruthy();
      expect(asked()).toBe(0);
    });

    it('sends when the photo is an uploaded one', async () => {
      render(<ProductForm mode="draft" revision={draft({ payload: { price: 44990, imageUrl: UPLOADED } })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Save and send for review' }));
      await waitFor(() => expect(asked()).toBe(1));
      expect(saveDraftAction.mock.calls[0][5]).toBe(true);
    });
  });

  describe('sending for review needs the legal details (same messages as PYS)', () => {
    const asked = () => saveDraftAction.mock.calls.length;
    const send = () => fireEvent.click(screen.getByRole('button', { name: 'Save and send for review' }));
    const withPhoto = (live: Record<string, unknown>) => draft({ payload: { imageUrl: UPLOADED }, live: { ...draft().live, ...live } as never });

    it('shows the 5 messages on their fields before any call; saving a draft still works with all of them empty', async () => {
      render(<ProductForm mode="draft" revision={withPhoto({ mrp: null, starRating: null, manufacturerName: null, manufacturerAddress: null, consumerCare: null })} />);
      send();
      for (const m of ['Enter the MRP', 'Enter the star rating', 'Enter the manufacturer or importer', 'Enter the manufacturer or importer address', 'Enter the consumer care phone or email']) {
        expect(await screen.findByText(m)).toBeTruthy();
      }
      expect(asked()).toBe(0);
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(asked()).toBe(1));
      expect(saveDraftAction.mock.calls[0][5]).toBe(false);
    });

    it('treats a blank (spaces) value as missing, and MRP 0 as "Enter the MRP"', async () => {
      render(<ProductForm mode="draft" revision={withPhoto({ manufacturerName: '   ', mrp: 0 })} />);
      send();
      expect(await screen.findByText('Enter the manufacturer or importer')).toBeTruthy();
      expect(screen.getByText('Enter the MRP')).toBeTruthy();
      expect(asked()).toBe(0);
    });

    it('an out-of-range MRP gets PYS\'s range message, not "Enter the MRP"', async () => {
      render(<ProductForm mode="draft" revision={withPhoto({})} />);
      for (const bad of ['-5', '10000001', 'abc']) {
        type(/^MRP/, bad);
        send();
        expect(await screen.findByText('MRP must be a number from 1 to 1,00,00,000')).toBeTruthy();
        expect(screen.queryByText('Enter the MRP')).toBeNull();
      }
      expect(asked()).toBe(0);
    });

    it('sends when every required detail is there, and a PYS 422 message is still shown on its field', async () => {
      saveDraftAction.mockResolvedValueOnce({ fields: { consumerCare: 'Enter the consumer care phone or email' }, revision: { updatedAt: 'NEXT' } });
      render(<ProductForm mode="draft" revision={withPhoto({})} />);
      send();
      await waitFor(() => expect(asked()).toBe(1));
      expect(await screen.findByText('Enter the consumer care phone or email')).toBeTruthy();
    });
  });

  it('has the 3 legal fields with PYS\'s limits, MRP and star rating marked required, and an old product without the keys still opens', () => {
    const { manufacturerName, manufacturerAddress, consumerCare, ...old } = product();
    void manufacturerName; void manufacturerAddress; void consumerCare;
    render(<ProductForm mode="change" product={old as never} />);
    expect(field('Manufacturer or importer').maxLength).toBe(200);
    expect(field('Manufacturer or importer address').maxLength).toBe(500);
    expect(field('Consumer care (phone or email)').maxLength).toBe(300);
    expect(field('Manufacturer or importer').value).toBe('');
    for (const l of [/^MRP/, /^Star rating/, 'Manufacturer or importer', 'Manufacturer or importer address', 'Consumer care (phone or email)']) {
      expect(screen.getByLabelText(l).closest('div')?.textContent).toContain('Needed to send for review');
    }
  });

  it('withdraws the draft', async () => {
    render(<ProductForm mode="draft" revision={draft()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(withdrawListingAction).toHaveBeenCalledWith('d1'));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });
});

describe('ProductForm (change) when the product changes while the page is kept', () => {
  // Next (Cache Components) keeps a page the person leaves in a hidden <Activity> and shows it
  // again with fresh server data: the form must follow that data, not the copy it started with.
  const page = (mode: 'visible' | 'hidden', p: AdminProduct) => (
    <Activity mode={mode}>
      <ProductForm mode="change" product={p} />
    </Activity>
  );

  it('shows the latest details when the product changed meanwhile', async () => {
    const { rerender } = render(page('visible', product()));
    await act(async () => rerender(page('hidden', product())));
    await act(async () => rerender(page('visible', product({ price: 43990 }))));
    expect(field(/^Price/).value).toBe('43990');
    expect(screen.queryByText(PRODUCT_MESSAGES.changedElsewhere)).toBeNull();
  });

  it('says so when it replaces changes that were not saved', async () => {
    const { rerender } = render(page('visible', product()));
    type(/^Price/, '44,990');
    await act(async () => rerender(page('hidden', product())));
    await act(async () => rerender(page('visible', product({ brand: 'Daikin India' }))));
    expect(field(/^Price/).value).toBe('45990');
    expect(field(/^Brand/).value).toBe('Daikin India');
    expect(screen.getByText(PRODUCT_MESSAGES.changedElsewhere)).toBeTruthy();
  });

  it('compares with the details it started from, so a draft only holds what was changed', async () => {
    const { rerender } = render(page('visible', product()));
    await act(async () => rerender(page('hidden', product())));
    await act(async () => rerender(page('visible', product({ brand: 'Daikin India' }))));
    type(/^Price/, '44,990');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(createChangeDraftAction).toHaveBeenCalledTimes(1));
    expect(createChangeDraftAction.mock.calls[0][2]).toMatchObject({ brand: 'Daikin India', price: '45990' });
  });
});

describe('ProductsTable', () => {
  const list = [
    product({ id: 'a', name: 'Daikin Split' }),
    product({ id: 'b', name: 'Voltas Window', isPublished: false, price: null, pendingRevision: { id: 'rev-1', status: 'SUBMITTED' } }),
  ];

  it('a price-on-request product (flag set, or stored price 0) shows "Price on request", never ₹0', () => {
    render(
      <ProductsTable
        products={[product({ id: 'q', name: 'Flagged', price: 0, isCustomQuote: true }), product({ id: 'z', name: 'Zero', price: 0 }), product({ id: 'f', name: 'Flag only', price: 45990, isCustomQuote: true })]}
        roles={['ESS_STAFF']}
      />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    for (const row of rows) {
      expect(within(row).getByText('Price on request')).toBeTruthy();
      expect(row.textContent).not.toContain('₹');
    }
  });

  it('marks hidden products with a "Hidden" badge, a pending change, and links to the product, its change and its history', () => {
    render(<ProductsTable products={list} roles={['ESS_STAFF']} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).queryByText('Hidden')).toBeNull();
    expect(within(rows[0]).queryByText('Change pending')).toBeNull();
    expect(within(rows[0]).getByText('Shown')).toBeTruthy();
    expect(within(rows[1]).getByText('Hidden')).toBeTruthy();
    expect(within(rows[1]).getByText('Price on request')).toBeTruthy();
    expect(within(rows[1]).getByRole('link', { name: 'Change pending' }).getAttribute('href')).toBe('/admin/listings/rev-1');
    expect(within(rows[0]).getByRole('link', { name: 'Daikin Split' }).getAttribute('href')).toBe('/admin/products/a');
    expect(within(rows[0]).getByRole('link', { name: 'Edit Daikin Split' }).getAttribute('href')).toBe('/admin/products/a');
    expect(within(rows[0]).getByRole('link', { name: 'History of Daikin Split' }).getAttribute('href')).toBe('/admin/products/a/history');
  });

  it('puts a hidden product back with one call, even on a double click', async () => {
    let finish: (s: State) => void = () => {};
    putBackAction.mockImplementation(() => new Promise((r) => (finish = r)));
    render(<ProductsTable products={list} roles={['ESS_STAFF']} />);
    const putBack = screen.getByRole('button', { name: 'Put back Voltas Window' });
    await act(async () => {
      fireEvent.click(putBack);
      fireEvent.click(putBack);
    });
    expect(putBackAction).toHaveBeenCalledTimes(1);
    expect(putBackAction).toHaveBeenCalledWith('b');
    await act(async () => finish({ ok: true }));
    expect(router.refresh).toHaveBeenCalled();
    expect(await screen.findByText('Voltas Window is back on the website.')).toBeTruthy();
  });

  it('keeps the notice above the list (and moves focus to it) when a filter makes the row leave', async () => {
    const { rerender } = render(<ProductsTable products={[list[1]]} roles={['ESS_STAFF']} filtered empty={<p>No products match</p>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Put back Voltas Window' }));
    const notice = await screen.findByText('Voltas Window is back on the website.');
    rerender(<ProductsTable products={[]} roles={['ESS_STAFF']} filtered empty={<p>No products match</p>} />);
    expect(screen.getByText('No products match')).toBeTruthy();
    expect(screen.getByText('Voltas Window is back on the website.')).toBe(notice);
    await waitFor(() => expect(document.activeElement).toBe(notice));
  });

  it('takes a shown product down', async () => {
    render(<ProductsTable products={list} roles={['ESS_STAFF']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take down Daikin Split' }));
    await waitFor(() => expect(takeDownAction).toHaveBeenCalledWith('a'));
  });

  it('sets the stock at once, refusing what is not a whole number', async () => {
    render(<ProductsTable products={list} roles={['ESS_STAFF']} />);
    const box = screen.getByLabelText('Stock of Daikin Split') as HTMLInputElement;
    expect(box.value).toBe('4');
    fireEvent.change(box, { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set stock of Daikin Split' }));
    expect(await screen.findByText('Enter a whole number from 0 to 1,00,000.')).toBeTruthy();
    expect(setStockAction).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set stock of Daikin Split' }));
    await waitFor(() => expect(setStockAction).toHaveBeenCalledWith('a', 12));
  });

  it('the shop order is for an ESS Admin only', async () => {
    const { unmount } = render(<ProductsTable products={list} roles={['ESS_STAFF']} />);
    expect(screen.queryByLabelText('Shop order of Daikin Split')).toBeNull();
    unmount();
    render(<ProductsTable products={list} roles={['ESS_ADMIN']} />);
    fireEvent.change(screen.getByLabelText('Shop order of Daikin Split'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set shop order of Daikin Split' }));
    await waitFor(() => expect(setDisplayOrderAction).toHaveBeenCalledWith('a', 7));
  });

  it('goes to sign in again, or to no access, when PYS says so', async () => {
    takeDownAction.mockResolvedValueOnce({ authError: true });
    render(<ProductsTable products={list} roles={['ESS_STAFF']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take down Daikin Split' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/login\?expired=1/)));
    takeDownAction.mockResolvedValueOnce({ forbidden: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Take down Daikin Split' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/admin/no-access'));
  });
});

describe('ProductsScreen', () => {
  const list = [
    product({ id: 'a', name: 'Daikin Split', brand: 'Daikin' }),
    product({ id: 'b', name: 'Voltas Window', brand: 'Voltas', isPublished: false }),
    product({ id: 'c', name: 'Blue Star Tower', brand: 'Blue Star' }),
  ];
  const screenFor = async (searchParams: Record<string, string>) =>
    render((await ProductsScreen({ searchParams: Promise.resolve(searchParams) })) as ReactElement);

  it('lists all products with counts and a way to add one', async () => {
    answers.set('/products', { products: list });
    await screenFor({});
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.getByText('3 products · 2 shown · 1 hidden')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a product' }).getAttribute('href')).toBe('/admin/products/new');
  });

  it('has a search box and a shown/hidden filter, kept in the address', async () => {
    answers.set('/products', { products: list });
    await screenFor({ q: 'voltas', show: 'hidden' });
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('voltas');
    expect((screen.getByLabelText('On the website') as HTMLSelectElement).value).toBe('hidden');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Voltas Window');
    const formEl = screen.getByRole('search');
    expect(formEl.getAttribute('method')).toBe('get');
    expect(formEl.getAttribute('action')).toBe('/admin/products');
  });

  it('says when nothing matches, with a way back to all products', async () => {
    answers.set('/products', { products: list });
    await screenFor({ q: 'nothing-like-this' });
    expect(screen.getByText('No products match')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Show all products' }).getAttribute('href')).toBe('/admin/products');
  });

  it('says plainly when PYS cannot be reached', async () => {
    answers.set('/products', new PysError(503, 'PYS_UNREACHABLE', 'down'));
    await screenFor({ show: 'shown' });
    expect(screen.getByRole('alert').textContent).toContain("We couldn't reach PYS");
    expect(screen.getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/admin/products?show=shown');
  });
});

describe('ProductEditScreen', () => {
  it('shows the form and the live preview card for the product', async () => {
    answers.set('/products', { products: [product()] });
    render((await ProductEditScreen({ params: Promise.resolve({ id: 'daikin-ftkm50-1a2b3c' }) })) as ReactElement);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Daikin 1.5 Ton 5 Star Inverter Split AC');
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(within(preview).getByRole('article', { name: 'Daikin 1.5 Ton 5 Star Inverter Split AC' })).toBeTruthy();
    await screen.findByRole('radio', { name: UPLOADED_NAME });
  });

  it('shows the admin "not found" for an unknown id', async () => {
    answers.set('/products', { products: [product()] });
    await expect(ProductEditScreen({ params: Promise.resolve({ id: 'no-such-ac' }) })).rejects.toBeInstanceOf(NotFound);
  });

  it('offers the open change instead of a form when the product already has one waiting', async () => {
    answers.set('/products', { products: [product({ pendingRevision: { id: 'rev-9', status: 'DRAFT' } })] });
    render((await ProductEditScreen({ params: Promise.resolve({ id: 'daikin-ftkm50-1a2b3c' }) })) as ReactElement);
    expect(screen.getByRole('link', { name: 'Open the change' }).getAttribute('href')).toBe('/admin/listings/rev-9');
    expect(screen.queryByLabelText(/^Name/)).toBeNull();
  });
});

describe('ProductNewScreen', () => {
  it('lists only ACTIVE and PENDING_REVIEW sellers in the picker', async () => {
    const mk = (id: string, name: string, status: string) => ({ id, code: name.toUpperCase(), name, status });
    answers.set('/sellers', {
      sellers: [mk('1', 'Alpha', 'ACTIVE'), mk('2', 'Beta', 'PENDING_REVIEW'), mk('3', 'Gamma', 'SUSPENDED'), mk('4', 'Delta', 'REJECTED')],
    });
    render((await ProductNewScreen()) as ReactElement);
    const picker = screen.getByLabelText(/^Seller/) as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => o.value)).toEqual(['', '1', '2']);
  });
});
