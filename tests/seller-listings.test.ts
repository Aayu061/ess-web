// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';

// ---- Fakes: the seller PYS client (real error classes), Next's cache calls, the router, redirect() and notFound() ----
// The real server actions run, so these tests show exactly what reaches PYS.

type Call = { method: string; path: string; body?: unknown };
const calls: Call[] = [];
let answer: (method: string, path: string, body?: unknown) => unknown = () => undefined;
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    return answer(method, path, body);
  },
}));
const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
  getMe: async () => ({ roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'a@example.com' }),
}));
const updateTag = vi.fn();
vi.mock('next/cache', () => ({ updateTag: (tag: string) => updateTag(tag), revalidatePath: vi.fn() }));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
class NotFound extends Error {}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/seller/products',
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
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/products' }) }));

import { PysError } from '@/lib/pys/client';
import { SellerDisabledError, SellerForbiddenError, SellerValidationError } from '@/lib/seller/pys-seller';
import SellerProductsPage from '@/app/seller/(panel)/products/page';
import SellerProductPage from '@/app/seller/(panel)/products/[id]/page';
import SellerNewListingPage from '@/app/seller/(panel)/listings/new/page';
import SellerListingPage from '@/app/seller/(panel)/listings/[id]/page';
import {
  createSellerChangeAction,
  createSellerListingAction,
  putBackSellerProductAction,
  saveSellerDraftAction,
  sellerPhotoUploadLinkAction,
  setSellerStockAction,
  takeDownSellerProductAction,
  withdrawSellerListingAction,
} from '@/app/seller/actions/listings';
import { ListingForm } from '@/components/seller/listing-form';
import { ProductControls } from '@/components/seller/listing-controls';
import { ListingReview } from '@/components/admin/listing-review';
import { ListingDetailScreen } from '@/components/admin/listings-view';
import { ProductEditScreen } from '@/components/admin/products-view';
import { listingFormValues, type RevisionView } from '@/lib/admin/listings';
import { formDataOf } from '@/lib/admin/product-form';

const PRODUCT_ID = 'coolco-split-1-5-a1b2c3';
const REV_ID = '9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11';
const SELLER_ID = '7c1d3e52-6a40-4b8e-a2f1-3d9b5c0e8a21';
const UPDATED_AT = '2026-12-18T10:15:30.123456+00:00';
const BUCKET = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos';
const ESS_PHOTO = `${BUCKET}/2026-12-14/0b5f3c1e-7a2d-4c8e-9f10-2a3b4c5d6e7f.png`;
const OWN_PHOTO = `${BUCKET}/sellers/COOLCO/2026-12-18/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.jpg`;

const ME = (status = 'ACTIVE') => ({
  name: 'Asha Rao',
  email: 'asha@coolco.example',
  role: 'OWNER',
  seller: { id: SELLER_ID, code: 'COOLCO', name: 'CoolCo Appliances', status },
  mustChangePassword: false,
});

const summary = (over: Record<string, unknown> = {}) => ({
  productId: PRODUCT_ID,
  name: 'CoolCo 1.5 Ton Split AC',
  price: 38990,
  stock: 4,
  isPublished: true,
  takenDownBy: null,
  openRevision: null,
  lastRejection: null,
  ...over,
});

const live = {
  name: 'CoolCo 1.5 Ton Split AC',
  category: 'residential',
  brand: 'CoolCo',
  modelNumber: 'CC-15',
  tonnage: '1.5 TR',
  starRating: '3 Star',
  price: 38990,
  mrp: 45000,
  isCustomQuote: false,
  description: 'A quiet split AC.',
  coolingCapacity: null,
  powerConsumption: null,
  refrigerant: null,
  noiseLevel: null,
  dimensions: null,
  keyFeatures: ['Inverter'],
  imageUrl: ESS_PHOTO,
  warranty: '1 year',
  countryOfOrigin: 'India',
  spaceType: null,
  idealFor: null,
  manufacturerName: 'CoolCo',
  manufacturerAddress: 'Mumbai',
  consumerCare: '1800 000 000',
  stock: 4,
  isPublished: true,
};

function revision(over: Partial<RevisionView> & Record<string, unknown> = {}): RevisionView & { authorKind: 'STAFF' | 'SELLER' } {
  return {
    id: REV_ID,
    productId: PRODUCT_ID,
    sellerId: SELLER_ID,
    sellerName: 'CoolCo Appliances',
    kind: 'CHANGE',
    status: 'APPROVED',
    authorKind: 'SELLER',
    payload: { price: 37990, mrp: 45000, isCustomQuote: false },
    before: { price: 38990, mrp: 45000, isCustomQuote: false },
    live,
    createdBy: 'p-asha',
    createdByName: 'Asha Rao',
    submittedAt: '2026-12-18T10:00:00Z',
    submittedBy: 'p-asha',
    reviewedAt: '2026-12-18T11:00:00Z',
    reviewedBy: 'p-staff',
    reviewedByName: 'ESS team',
    reviewReason: null,
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt: UPDATED_AT,
    baseUpdatedAt: null,
    ...over,
  } as RevisionView & { authorKind: 'STAFF' | 'SELLER' };
}

/** PYS as the seller pages read it. */
function pys(opts: { me?: unknown; products?: unknown[]; history?: unknown[]; listings?: unknown[]; listing?: unknown } = {}) {
  answer = (method, path) => {
    if (method === 'GET' && path === '/me') return opts.me ?? ME();
    if (method === 'GET' && path === '/products') return { products: opts.products ?? [summary()] };
    if (method === 'GET' && path.endsWith('/history')) {
      if (!opts.history || opts.history.length === 0) throw new PysError(404, 'NOT_FOUND', 'Product not found');
      return { revisions: opts.history };
    }
    if (method === 'GET' && path.startsWith('/listings?')) return { revisions: opts.listings ?? [], page: 0, hasMore: false };
    if (method === 'GET' && path.startsWith('/listings/')) {
      if (!opts.listing) throw new PysError(404, 'NOT_FOUND', 'Listing not found');
      return opts.listing;
    }
    return undefined;
  };
}

const show = async (el: Promise<ReactElement> | ReactElement) => render(await el);
const productPage = (search: Record<string, string> = {}) => SellerProductPage({ params: Promise.resolve({ id: PRODUCT_ID }), searchParams: Promise.resolve(search) });
const listingPage = (id = REV_ID) => SellerListingPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });

/** Every body any seller action sent PYS, as text. */
const sentBodies = () => JSON.stringify(calls.filter((c) => c.method !== 'GET').map((c) => c.body ?? null));

beforeEach(() => {
  calls.length = 0;
  answer = () => undefined;
  adminRequest.mockReset();
  updateTag.mockReset();
  router.refresh.mockReset();
  router.replace.mockReset();
});
afterEach(() => cleanup());

describe('seller products page', () => {
  it('products page lists rows from GET /products with "Live", "Taken down", "Change waiting", "Rejected: <reason>"', async () => {
    pys({
      products: [
        summary({ productId: 'a-live', name: 'Live AC' }),
        summary({ productId: 'b-down', name: 'Down AC', isPublished: false, takenDownBy: 'SELLER' }),
        summary({ productId: 'c-change', name: 'Change AC', openRevision: { id: REV_ID, status: 'SUBMITTED', authorKind: 'SELLER' } }),
        summary({ productId: 'd-rejected', name: 'Rejected AC', lastRejection: { reason: 'Photo is blurry', at: '2026-12-18T11:00:00Z' } }),
      ],
    });
    await show(SellerProductsPage());
    expect(calls.some((c) => c.method === 'GET' && c.path === '/products')).toBe(true);
    const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
    expect(row('Live AC').textContent).toContain('Live');
    expect(row('Down AC').textContent).toContain('Taken down');
    expect(row('Change AC').textContent).toContain('Change waiting');
    expect(row('Rejected AC').textContent).toContain('Rejected: Photo is blurry');
    expect(screen.getByRole('link', { name: 'Live AC' }).getAttribute('href')).toBe('/seller/products/a-live');
    expect(screen.getByRole('link', { name: 'Start a new listing' }).getAttribute('href')).toBe('/seller/listings/new');
  });

  it('lists new listings that are not live yet, with their status', async () => {
    pys({
      products: [],
      listings: [revision({ kind: 'NEW', status: 'DRAFT', payload: { name: 'New CoolCo AC' } }), revision({ id: '1d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d12', kind: 'NEW', status: 'APPROVED', payload: { name: 'Old approved' } })],
    });
    await show(SellerProductsPage());
    expect(screen.getByRole('link', { name: 'New CoolCo AC' }).getAttribute('href')).toBe(`/seller/listings/${REV_ID}`);
    expect(screen.queryByText('Old approved')).toBeNull();
  });
});

describe('seller product page', () => {
  it('put-back button absent when takenDownBy = STAFF; text "Taken down by ESS. Contact ESS to show it again."', async () => {
    pys({ products: [summary({ isPublished: false, takenDownBy: 'STAFF' })], history: [revision()] });
    await show(productPage());
    expect(screen.getByText('Taken down by ESS. Contact ESS to show it again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Put back' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Take down' })).toBeNull();
  });

  it('a product the seller took down offers Put back; a live one offers Take down', async () => {
    pys({ products: [summary({ isPublished: false, takenDownBy: 'SELLER' })], history: [revision()] });
    await show(productPage());
    expect(screen.getByRole('button', { name: 'Put back' })).toBeTruthy();
    cleanup();
    pys({ products: [summary()], history: [revision()] });
    await show(productPage());
    expect(screen.getByRole('button', { name: 'Take down' })).toBeTruthy();
    expect(screen.getByLabelText(/Units in stock/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start a change' }).getAttribute('href')).toBe(`/seller/products/${PRODUCT_ID}?change=1`);
  });

  it('an ESS draft shows "ESS is preparing a change to this listing." with no edit', async () => {
    pys({ products: [summary({ openRevision: { id: REV_ID, status: 'DRAFT', authorKind: 'STAFF' } })], history: [revision()] });
    await show(productPage());
    expect(screen.getByText('ESS is preparing a change to this listing.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Start a change' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open the change' })).toBeNull();
    cleanup();
    // the same draft opened by its address: no form, no buttons
    pys({ listing: revision({ status: 'DRAFT', authorKind: 'STAFF', createdByName: 'ESS team', reviewedAt: null, reviewedBy: null, reviewedByName: null }) });
    await show(listingPage());
    expect(screen.getByText('ESS is preparing a change to this listing.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });

  it('a change of its own shows a link to it instead of Start a change', async () => {
    pys({ products: [summary({ openRevision: { id: REV_ID, status: 'DRAFT', authorKind: 'SELLER' } })], history: [revision()] });
    await show(productPage());
    expect(screen.getByRole('link', { name: 'Open the change' }).getAttribute('href')).toBe(`/seller/listings/${REV_ID}`);
    expect(screen.queryByRole('link', { name: 'Start a change' })).toBeNull();
  });

  it('history shows "ESS team" for staff entries', async () => {
    pys({
      history: [
        revision({ authorKind: 'STAFF', createdByName: 'Priya Staff', reviewedByName: 'Ravi Admin', status: 'REJECTED', reviewReason: 'Wrong MRP' }),
        revision({ id: '1d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d12', authorKind: 'SELLER', createdByName: 'Asha Rao' }),
      ],
    });
    await show(productPage());
    const history = screen.getByRole('list', { name: 'History' });
    expect(history.textContent).toContain('ESS team');
    expect(history.textContent).toContain('Asha Rao');
    expect(history.textContent).toContain('Wrong MRP');
    expect(history.textContent).not.toContain('Priya');
    expect(history.textContent).not.toContain('Ravi');
  });

  it('?change=1 opens the change form with the live details', async () => {
    pys({ history: [revision()] });
    await show(productPage({ change: '1' }));
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('CoolCo 1.5 Ton Split AC');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
  });

  it("another seller's product id is not found", async () => {
    pys({ products: [summary({ productId: 'someone-else' })] });
    await expect(productPage()).rejects.toBeInstanceOf(NotFound);
    pys({});
    await expect(listingPage()).rejects.toBeInstanceOf(NotFound);
  });
});

describe('the seller listing form', () => {
  it('listing form has no display order, no approve or reject', () => {
    render(createElement(ListingForm, { mode: 'create', sellerCode: 'COOLCO' }));
    expect(screen.queryByLabelText(/order/i)).toBeNull();
    expect(screen.queryByLabelText(/^Seller/)).toBeNull();
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /reject/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
    cleanup();
    render(createElement(ListingForm, { mode: 'draft', sellerCode: 'COOLCO', revision: revision({ status: 'DRAFT', kind: 'NEW', payload: { name: 'New AC' }, before: null, live: null }) }));
    expect(screen.getByRole('button', { name: 'Save and send for review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /reject/i })).toBeNull();
    expect(screen.queryByLabelText(/order/i)).toBeNull();
  });

  it('a draft of its own opens the form on the listing page', async () => {
    pys({ listing: revision({ status: 'DRAFT', kind: 'NEW', payload: { name: 'New AC' }, before: null, live: null, reviewedAt: null, reviewedBy: null, reviewedByName: null }) });
    await show(listingPage());
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('New AC');
  });

  it('a listing waiting for review shows its changes and Withdraw', async () => {
    pys({ listing: revision({ status: 'SUBMITTED', reviewedAt: null, reviewedBy: null, reviewedByName: null }) });
    await show(listingPage());
    expect(screen.getByRole('table', { name: 'What changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });
});

describe('seller actions', () => {
  it('actions never send a sellerId', async () => {
    answer = (method, path) => {
      if (path === '/product-photos/upload-link') return { signedUrl: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/x?token=t', publicUrl: OWN_PHOTO };
      if (method === 'POST' && (path === '/listings' || path.endsWith('/revisions'))) return revision({ status: 'DRAFT' });
      if (path.startsWith('/listings/')) return revision({ status: 'DRAFT' });
      return { productId: PRODUCT_ID, stock: 3, isPublished: true, takenDownBy: null };
    };
    const fd = formDataOf({ ...listingFormValues(live), name: 'CoolCo 2 Ton' });
    fd.set('sellerId', SELLER_ID);
    fd.set('displayOrder', '5');
    await createSellerListingAction(fd).catch((e) => {
      if (!(e instanceof Redirected)) throw e;
    });
    await createSellerChangeAction(PRODUCT_ID, fd, listingFormValues(live)).catch((e) => {
      if (!(e instanceof Redirected)) throw e;
    });
    await saveSellerDraftAction(REV_ID, UPDATED_AT, 'NEW', fd, null, true);
    await withdrawSellerListingAction(REV_ID);
    await setSellerStockAction(PRODUCT_ID, 3);
    await takeDownSellerProductAction(PRODUCT_ID);
    await putBackSellerProductAction(PRODUCT_ID);
    await sellerPhotoUploadLinkAction('image/jpeg', 1000);
    expect(calls.filter((c) => c.method !== 'GET').length).toBeGreaterThanOrEqual(9);
    expect(sentBodies()).not.toContain('sellerId');
    expect(sentBodies()).not.toContain(SELLER_ID);
    expect(sentBodies()).not.toContain('displayOrder');
    expect(calls.map((c) => c.path)).toEqual(
      expect.arrayContaining(['/listings', `/products/${PRODUCT_ID}/revisions`, `/listings/${REV_ID}`, `/listings/${REV_ID}/submit`, `/listings/${REV_ID}/withdraw`, `/products/${PRODUCT_ID}/stock`, `/products/${PRODUCT_ID}/take-down`, `/products/${PRODUCT_ID}/put-back`, '/product-photos/upload-link']),
    );
  });

  it('a change sends only the fields the seller changed: an untouched (ESS-set) photo is never sent', async () => {
    answer = () => revision({ status: 'DRAFT' });
    const loaded = listingFormValues(live);
    expect(loaded.photo).toBe(ESS_PHOTO);
    const fd = formDataOf({ ...loaded, name: 'CoolCo 1.5 Ton Split AC (2026)' });
    await expect(createSellerChangeAction(PRODUCT_ID, fd, loaded)).rejects.toBeInstanceOf(Redirected);
    const sent = calls.find((c) => c.path === `/products/${PRODUCT_ID}/revisions`)!.body as { payload: Record<string, unknown> };
    expect(sent).toEqual({ payload: { name: 'CoolCo 1.5 Ton Split AC (2026)' } });
    expect(JSON.stringify(sent)).not.toContain('imageUrl');

    // the same on an open change draft
    calls.length = 0;
    await saveSellerDraftAction(REV_ID, UPDATED_AT, 'CHANGE', fd, loaded, false);
    const patched = calls.find((c) => c.method === 'PATCH')!.body as { payload: Record<string, unknown>; expectedUpdatedAt: string };
    expect(patched).toEqual({ payload: { name: 'CoolCo 1.5 Ton Split AC (2026)' }, expectedUpdatedAt: UPDATED_AT });

    // a photo the seller did change is sent
    calls.length = 0;
    await expect(createSellerChangeAction(PRODUCT_ID, formDataOf({ ...loaded, photo: OWN_PHOTO }), loaded)).rejects.toBeInstanceOf(Redirected);
    expect((calls[0].body as { payload: Record<string, unknown> }).payload).toEqual({ imageUrl: OWN_PHOTO });
  });

  it('a 409 TAKEN_DOWN_BY_ESS shows its message', async () => {
    answer = () => {
      throw new PysError(409, 'TAKEN_DOWN_BY_ESS', 'ESS took this product down. Contact ESS.');
    };
    expect(await putBackSellerProductAction(PRODUCT_ID)).toMatchObject({ conflict: true, error: 'ESS took this product down. Contact ESS.' });
    render(createElement(ProductControls, { productId: PRODUCT_ID, stock: 4, isPublished: false, takenDownBy: 'SELLER' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('ESS took this product down. Contact ESS.'));
  });

  it('maps PYS refusals to fixed texts', async () => {
    const run = async (err: unknown) => {
      answer = () => {
        throw err;
      };
      return takeDownSellerProductAction(PRODUCT_ID);
    };
    expect(await run(new PysError(409, 'CONFLICT', 'ESS is preparing a change to this listing.'))).toMatchObject({ conflict: true, error: 'ESS is preparing a change to this listing.' });
    expect(await run(new PysError(404, 'NOT_FOUND', 'Product not found'))).toMatchObject({ notFound: true });
    expect(await run(new SellerForbiddenError('FORBIDDEN', 'Your seller account is suspended.'))).toMatchObject({ readOnly: true, error: 'Your seller account is suspended.' });
    expect(await run(new SellerForbiddenError('FORBIDDEN', 'Your seller account is not active.'))).toMatchObject({ readOnly: true, error: 'Your seller account is not active.' });
    expect(await run(new SellerForbiddenError('PASSWORD_CHANGE_REQUIRED'))).toMatchObject({ passwordStep: true });
    expect(await run(new SellerDisabledError())).toMatchObject({ error: 'The seller area is not available yet.' });
    expect(await run(new PysError(503, 'PYS_UNREACHABLE', 'x'))).toMatchObject({ error: "We couldn't reach PYS. It may be waking up — try again in a minute." });
  });

  it('a 422 puts PYS’s words on the form box (a foreign photo on the photo)', async () => {
    answer = (method, path) => {
      if (path.endsWith('/submit')) throw new SellerValidationError({ 'payload.imageUrl': 'Use a photo you uploaded for this seller.' });
      return revision({ status: 'DRAFT', kind: 'NEW' });
    };
    const state = await saveSellerDraftAction(REV_ID, UPDATED_AT, 'NEW', formDataOf({ ...listingFormValues(live), photo: OWN_PHOTO }), null, true);
    expect(state.fields).toEqual({ photo: 'Use a photo you uploaded for this seller.' });
    expect(state.revision).toBeTruthy();
  });

  it('stock, take-down and put-back refresh the shop', async () => {
    answer = () => ({ productId: PRODUCT_ID, stock: 2, isPublished: false, takenDownBy: 'SELLER' });
    expect(await setSellerStockAction(PRODUCT_ID, 2)).toMatchObject({ ok: true });
    expect(calls[0]).toEqual({ method: 'PUT', path: `/products/${PRODUCT_ID}/stock`, body: { stock: 2 } });
    expect(updateTag).toHaveBeenCalledWith('products');
    expect(await setSellerStockAction(PRODUCT_ID, -1)).toMatchObject({ error: 'Enter a whole number from 0 to 1,00,000.' });
    expect(await takeDownSellerProductAction('')).toMatchObject({ notFound: true });
  });

  it('the upload link is only passed on when it points into a seller folder', async () => {
    answer = () => ({ signedUrl: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/upload/sign/x?token=t', publicUrl: ESS_PHOTO });
    expect(await sellerPhotoUploadLinkAction('image/jpeg', 1000)).toEqual({ error: 'The upload could not be prepared. Please try again.' });
    expect(await sellerPhotoUploadLinkAction('image/gif', 1000)).toEqual({ error: 'Use a JPEG, PNG or WebP photo.' });
    expect(await sellerPhotoUploadLinkAction('image/png', 6 * 1024 * 1024)).toEqual({ error: 'The photo must be smaller than 5 MB.' });
  });
});

describe('a non-active seller', () => {
  it('a suspended seller sees the pages without write buttons', async () => {
    pys({ me: ME('SUSPENDED'), products: [summary(), summary({ productId: 'b-down', name: 'Down AC', isPublished: false, takenDownBy: 'SELLER' })], history: [revision()] });
    await show(SellerProductsPage());
    expect(screen.getByText('Your seller account is suspended.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CoolCo 1.5 Ton Split AC' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Start a new listing' })).toBeNull();
    cleanup();
    await show(productPage());
    expect(screen.getByText('Your seller account is suspended.')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'History' })).toBeTruthy();
    for (const name of ['Take down', 'Put back', 'Save stock']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Start a change' })).toBeNull();
    cleanup();
    await show(productPage({ change: '1' }));
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    cleanup();
    await show(SellerNewListingPage());
    expect(screen.getByText('Your seller account is suspended.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    cleanup();
    pys({ me: ME('PENDING_REVIEW'), listing: revision({ status: 'DRAFT', kind: 'NEW', payload: { name: 'New AC' }, before: null, live: null }) });
    await show(listingPage());
    expect(screen.getByText('Your seller account is not active.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });

  it('a seller still on the first password is sent to the password step', async () => {
    pys({ me: { ...ME(), mustChangePassword: true } });
    await expect(SellerProductsPage()).rejects.toMatchObject({ url: '/seller/welcome?step=password' });
  });
});

describe('admin side', () => {
  const adminProduct = (over: Record<string, unknown>) => ({ id: PRODUCT_ID, ...live, inStock: true, seller: null, displayOrder: 100, updatedAt: UPDATED_AT, pendingRevision: null, ...over });

  it('the admin product page shows who took a product down', async () => {
    adminRequest.mockResolvedValue({ products: [adminProduct({ isPublished: false, takenDownBy: 'STAFF' })] });
    render(await ProductEditScreen({ params: Promise.resolve({ id: PRODUCT_ID }) }));
    expect(screen.getByText(/Taken down by ESS/)).toBeTruthy();
    cleanup();
    adminRequest.mockResolvedValue({ products: [adminProduct({ isPublished: false, takenDownBy: 'SELLER' })] });
    render(await ProductEditScreen({ params: Promise.resolve({ id: PRODUCT_ID }) }));
    expect(screen.getByText(/Taken down by the seller/)).toBeTruthy();
  });

  it('a SELLER draft shows approve and reject only, with the note', () => {
    render(createElement(ListingReview, { revision: revision({ status: 'SUBMITTED', reviewedAt: null, reviewedBy: null, reviewedByName: null }), roles: ['ESS_ADMIN'] }));
    expect(screen.getByText('Sent by the seller. You can approve or reject it.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });

  it('staff never get the edit form for a seller draft', async () => {
    adminRequest.mockResolvedValueOnce(revision({ status: 'DRAFT', reviewedAt: null, reviewedBy: null, reviewedByName: null }));
    render(await ListingDetailScreen({ params: Promise.resolve({ id: REV_ID }), searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});
