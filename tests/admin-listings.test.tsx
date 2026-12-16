// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';

// ---- Fakes: PYS (adminRequest + getMe), Next's cache calls, the router, redirect() throwing like Next ----
// The real server actions run, so a click on a screen goes through the action to adminRequest and these
// tests also show exactly what reaches PYS.

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
const me = { current: { roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'test-admin@example.com' } as unknown };
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
  getMe: async () => me.current,
}));
const updateTag = vi.fn();
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({
  updateTag: (tag: string) => updateTag(tag),
  revalidatePath: (p: string, type?: string) => revalidatePath(p, type),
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
  usePathname: () => '/admin/listings',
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
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/listings' }) }));

import { ADMIN_NAV, visibleNav } from '@/lib/admin/nav';
import { AdminValidationError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import {
  STATUS_LABELS,
  changedFields,
  diffPayload,
  draftFormValues,
  listingActions,
  FIELD_LABELS,
  LISTING_FIELDS,
  listingFormValues,
  pysListingFields,
  submitMissing,
  toListingPayload,
  type RevisionStatus,
  type RevisionView,
} from '@/lib/admin/listings';
import { approveListingAction, createChangeDraftAction, createListingAction, rejectListingAction, saveDraftAction, setStockAction } from '@/app/admin/actions/listings';
import { ListingReview, ListingStatusBadge } from '@/components/admin/listing-review';
import { ListingHistory } from '@/components/admin/listing-history';
import { ListingDetailScreen, ListingsScreen, ProductHistoryScreen } from '@/components/admin/listings-view';

const REV_ID = '9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11';
const SELLER_ID = '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11';
const UPDATED_AT = '2026-12-10T10:15:30.123456+00:00';

const live = {
  name: 'Daikin 1.5 Ton Split AC',
  category: 'residential',
  brand: 'Daikin',
  modelNumber: 'FTKM50',
  price: 45990,
  mrp: 58400,
  isCustomQuote: false,
  description: 'Quiet inverter split AC.',
  keyFeatures: ['Copper condenser'],
  warranty: '1 year',
  countryOfOrigin: 'India',
  manufacturerName: 'Daikin India',
  manufacturerAddress: 'Neemrana, Rajasthan',
  consumerCare: '1800 102 5200',
  stock: 4,
  isPublished: true,
};

function revision(over: Partial<RevisionView> = {}): RevisionView {
  return {
    id: REV_ID,
    productId: 'daikin-ftkm50-1a2b3c',
    sellerId: SELLER_ID,
    sellerName: 'Acme Traders',
    kind: 'CHANGE',
    status: 'SUBMITTED',
    payload: { price: 44990, description: 'Quiet inverter split AC, new model.', brand: 'Daikin' },
    before: { price: 45990, description: 'Quiet inverter split AC.', brand: 'Daikin' },
    live,
    createdBy: 'p1',
    createdByName: 'Test Staff',
    submittedAt: '2026-12-10T09:00:00Z',
    submittedBy: 'p1',
    reviewedAt: null,
    reviewedBy: null,
    reviewedByName: null,
    reviewReason: null,
    createdAt: '2026-12-10T08:00:00Z',
    updatedAt: UPDATED_AT,
    baseUpdatedAt: '2026-12-09T00:00:00Z',
    ...over,
  };
}

beforeEach(() => {
  adminRequest.mockReset();
  updateTag.mockClear();
  revalidatePath.mockClear();
  router.replace.mockClear();
  router.refresh.mockClear();
  me.current = { roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'test-admin@example.com' };
});
afterEach(() => cleanup());

describe('listingActions', () => {
  const actions = (status: RevisionStatus, roles: string[]) => listingActions({ status }, roles);

  it('a draft can be edited, sent or withdrawn by staff and admin', () => {
    expect(actions('DRAFT', ['ESS_STAFF'])).toEqual(['edit', 'submit', 'withdraw']);
    expect(actions('DRAFT', ['ESS_ADMIN'])).toEqual(['edit', 'submit', 'withdraw']);
  });

  it('a submitted listing: staff may only withdraw; only an admin approves or rejects', () => {
    expect(actions('SUBMITTED', ['ESS_STAFF'])).toEqual(['withdraw']);
    expect(actions('SUBMITTED', ['ESS_ADMIN'])).toEqual(['withdraw', 'approve', 'reject']);
  });

  it('finished listings and people without a role get nothing', () => {
    for (const s of ['APPROVED', 'REJECTED', 'WITHDRAWN'] as const) expect(actions(s, ['ESS_ADMIN'])).toEqual([]);
    expect(actions('DRAFT', [])).toEqual([]);
    expect(actions('SUBMITTED', ['PYS_ADMIN'])).toEqual([]);
  });
});

describe('changedFields', () => {
  it('lists only the fields whose value differs, in screen order', () => {
    const after = { price: 44990, name: 'Daikin 1.5 Ton Split AC', brand: 'Daikin', description: 'New text' };
    const before = { price: 45990, name: 'Daikin 1.5 Ton Split AC', brand: 'Daikin', description: 'Old text' };
    expect(changedFields(before, after)).toEqual(['price', 'description']);
  });

  it('treats null, empty text and an empty list as the same "not set", and compares lists by value', () => {
    expect(changedFields({ brand: null, keyFeatures: ['a', 'b'], noiseLevel: '' }, { brand: '', keyFeatures: ['a', 'b'], noiseLevel: null })).toEqual([]);
    expect(changedFields({ keyFeatures: ['a'] }, { keyFeatures: ['a', 'b'] })).toEqual(['keyFeatures']);
    expect(changedFields({ brand: 'Daikin' }, { brand: null })).toEqual(['brand']);
  });

  it('a new listing (no before) lists every field that has a value', () => {
    expect(changedFields(null, { name: 'Voltas', brand: null, price: 1000, keyFeatures: [] })).toEqual(['name', 'price']);
  });

  it('lists a changed legal detail with its label, and a payload from old PYS without the keys is fine', () => {
    expect(changedFields({ manufacturerName: 'A' }, { manufacturerName: 'B', consumerCare: 'x' })).toEqual(['manufacturerName', 'consumerCare']);
    expect(changedFields({ name: 'A' }, { name: 'A' })).toEqual([]);
  });

  it('keeps a key PYS adds later, so a reviewer never misses it', () => {
    expect(changedFields({}, { name: 'X', futureField: 'y' } as never)).toEqual(['name', 'futureField']);
  });
});

describe('status badges', () => {
  it('has a badge with plain words for each of the 5 statuses', () => {
    const all: RevisionStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
    render(
      <ul>
        {all.map((s) => (
          <li key={s}>
            <ListingStatusBadge status={s} />
          </li>
        ))}
      </ul>,
    );
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Draft', 'Waiting for review', 'Approved', 'Rejected', 'Withdrawn']);
    expect(Object.keys(STATUS_LABELS)).toHaveLength(5);
  });
});

describe('ListingReview (F3-18)', () => {
  it('shows only the changed fields, each with its old and new value', () => {
    render(<ListingReview revision={revision()} roles={['ESS_ADMIN']} />);
    const table = screen.getByRole('table', { name: 'What changes' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole('rowheader').textContent).toBe('Price (incl. GST)');
    expect(rows[0].textContent).toContain('₹45,990');
    expect(rows[0].textContent).toContain('₹44,990');
    expect(within(rows[1]).getByRole('rowheader').textContent).toBe('Description');
    expect(rows[1].textContent).toContain('Quiet inverter split AC.');
    expect(rows[1].textContent).toContain('Quiet inverter split AC, new model.');
    // The brand is in the payload but did not change: not listed.
    expect(within(table).queryByText('Brand')).toBeNull();
  });

  it('shows the legal details with their labels, old beside new', () => {
    render(<ListingReview revision={revision({ payload: { manufacturerName: 'Daikin Air India', consumerCare: null }, before: { manufacturerName: 'Daikin India', consumerCare: '1800 102 5200' } })} roles={['ESS_ADMIN']} />);
    const rows = within(screen.getByRole('table', { name: 'What changes' })).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['Manufacturer or importer', 'Consumer care (phone or email)']);
    expect(rows[0].textContent).toContain('Daikin Air India');
    expect(rows[1].textContent).toContain('Not set');
  });

  it('shows a changed photo as pictures, old beside new, each with its address as text beneath', () => {
    const photo = (n: string) => `https://abcdefghij0123456789.supabase.co/storage/v1/object/public/ess-product-photos/2026-12-10/0a1b2c3d-0000-4000-8000-00000000000${n}.jpg`;
    render(<ListingReview revision={revision({ payload: { imageUrl: photo('2') }, before: { imageUrl: photo('1') } })} roles={['ESS_ADMIN']} />);
    const row = within(screen.getByRole('table', { name: 'What changes' })).getAllByRole('row')[1];
    const images = within(row).getAllByRole('img') as HTMLImageElement[];
    expect(images.map((i) => i.getAttribute('src'))).toEqual([photo('1'), photo('2')]);
    for (const i of images) expect(i.getAttribute('alt')).toBeTruthy();
    expect(row.textContent).toContain(photo('1'));
    expect(row.textContent).toContain(photo('2'));
  });

  it('a photo address that is not one of ours is shown as text only (no picture is loaded from it)', () => {
    render(<ListingReview revision={revision({ payload: { imageUrl: 'https://example.com/x.jpg' }, before: { imageUrl: null } })} roles={['ESS_ADMIN']} />);
    const row = within(screen.getByRole('table', { name: 'What changes' })).getAllByRole('row')[1];
    expect(within(row).queryAllByRole('img')).toHaveLength(0);
    expect(row.textContent).toContain('https://example.com/x.jpg');
  });

  it('keeps Reject disabled until a reason is typed', () => {
    render(<ListingReview revision={revision()} roles={['ESS_ADMIN']} />);
    const reject = screen.getByRole('button', { name: 'Reject' }) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: '   ' } });
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Photo is not of this model' } });
    expect(reject.disabled).toBe(false);
  });

  it('Approve posts expectedUpdatedAt equal to the loaded updatedAt, character for character', async () => {
    adminRequest.mockResolvedValueOnce(revision({ status: 'APPROVED' }));
    render(<ListingReview revision={revision()} roles={['ESS_ADMIN']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    expect(adminRequest).toHaveBeenCalledWith('POST', `/listings/${REV_ID}/approve`, { expectedUpdatedAt: UPDATED_AT });
    expect(await screen.findByText('Approved. The change is live.')).toBeTruthy();
    expect(updateTag).toHaveBeenCalledWith('products');
    expect(router.refresh).toHaveBeenCalled();
  });

  it('Reject posts the reason and the loaded updatedAt', async () => {
    adminRequest.mockResolvedValueOnce(revision({ status: 'REJECTED', reviewReason: 'Photo is not of this model' }));
    render(<ListingReview revision={revision()} roles={['ESS_ADMIN']} />);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: '  Photo is not of this model ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    expect(adminRequest).toHaveBeenCalledWith('POST', `/listings/${REV_ID}/reject`, { reason: 'Photo is not of this model', expectedUpdatedAt: UPDATED_AT });
    expect(await screen.findByText('Rejected.')).toBeTruthy();
  });

  it('shows PYS\'s own sentence when the listing changed meanwhile (409), with a way to reload', async () => {
    adminRequest.mockRejectedValueOnce(new PysError(409, 'CONFLICT', 'This listing changed, review it again'));
    render(<ListingReview revision={revision()} roles={['ESS_ADMIN']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('This listing changed, review it again')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(router.refresh).toHaveBeenCalled();
  });

  it('staff see the changes and Withdraw, but no Approve or Reject', () => {
    render(<ListingReview revision={revision()} roles={['ESS_STAFF']} />);
    expect(screen.getByRole('table', { name: 'What changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByLabelText(/Reason/)).toBeNull();
  });

  it('a finished listing offers no buttons', () => {
    render(<ListingReview revision={revision({ status: 'APPROVED' })} roles={['ESS_ADMIN']} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows a new listing\'s values with no "current" value', () => {
    render(
      <ListingReview
        revision={revision({ kind: 'NEW', before: null, live: null, payload: { name: 'Voltas 1.5 Ton Window AC', price: 30990, keyFeatures: ['Turbo cool', 'Copper'] } })}
        roles={['ESS_ADMIN']}
      />,
    );
    const rows = within(screen.getByRole('table', { name: 'What changes' })).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['Name', 'Price (incl. GST)', 'Key features']);
    expect(rows[0].textContent).toContain('New listing');
    expect(rows[0].textContent).toContain('Voltas 1.5 Ton Window AC');
  });

  it('Review Focus 5: script and HTML in a description are shown as text, never as markup', () => {
    const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const { container } = render(
      <ListingReview revision={revision({ payload: { description: evil }, before: { description: 'Plain' } })} roles={['ESS_ADMIN']} />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(evil)).toBeTruthy();
  });
});

describe('ListingHistory (F3-23)', () => {
  const approved = revision({
    id: 'a1',
    status: 'APPROVED',
    createdByName: 'Test Staff',
    reviewedByName: 'Test Admin',
    reviewedAt: '2026-12-10T11:00:00Z',
    before: { price: 47990 },
    payload: { price: 45990 },
  });
  const rejected = revision({
    id: 'r1',
    status: 'REJECTED',
    reviewedByName: 'Test Admin',
    reviewedAt: '2026-12-09T11:00:00Z',
    reviewReason: 'Price is above the MRP',
    // The real API sends before = null for REJECTED and WITHDRAWN revisions (only APPROVED and open changes have one).
    before: null,
    payload: { price: 70000 },
  });

  it('shows each decision with who, when, the reason and the before and after', () => {
    render(<ListingHistory revisions={[approved, rejected]} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Approved');
    expect(items[0].textContent).toContain('Test Admin');
    expect(items[0].textContent).toContain('Test Staff');
    expect(items[0].textContent).toMatch(/10 Dec 2026/);
    expect(items[0].textContent).toContain('₹47,990');
    expect(items[0].textContent).toContain('₹45,990');
    expect(items[1].textContent).toContain('Rejected');
    expect(items[1].textContent).toContain('Price is above the MRP');
    expect(items[1].textContent).toContain('₹70,000');
    // A finished change with no recorded old value is not a new listing.
    expect(items[1].textContent).toContain('Not recorded');
    expect(items[1].textContent).not.toContain('New listing');
  });

  it('a withdrawn change (before null) says "Not recorded"; a new listing still says "New listing"', () => {
    const { rerender } = render(<ListingHistory revisions={[revision({ status: 'WITHDRAWN', before: null, payload: { price: 1000 } })]} />);
    expect(screen.getByRole('table', { name: 'Fields' }).textContent).toContain('Not recorded');
    rerender(<ListingHistory revisions={[revision({ kind: 'NEW', status: 'WITHDRAWN', before: null, live: null, payload: { price: 1000 } })]} />);
    expect(screen.getByRole('table', { name: 'Fields' }).textContent).toContain('New listing');
  });

  it('the review page of a rejected change says "Not recorded" too', () => {
    render(<ListingReview revision={revision({ status: 'REJECTED', before: null, reviewReason: 'No', payload: { price: 70000 } })} roles={['ESS_ADMIN']} />);
    const table = screen.getByRole('table', { name: 'What changes' });
    expect(table.textContent).toContain('Not recorded');
    expect(table.textContent).not.toContain('New listing');
  });

  it('says so when there is no history, and shows listing text as text', () => {
    const { container, rerender } = render(<ListingHistory revisions={[]} />);
    expect(screen.getByText('No changes have been made to this product yet.')).toBeTruthy();
    rerender(<ListingHistory revisions={[revision({ status: 'WITHDRAWN', payload: { description: '<b>x</b>' }, before: { description: 'y' } })]} />);
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText('<b>x</b>')).toBeTruthy();
  });
});

describe('screens', () => {
  const screenOf = async (el: Promise<unknown>) => render((await el) as ReactElement);

  it('Listings: tabs for waiting, drafts and rejected; the tab asks PYS for that status', async () => {
    adminRequest.mockResolvedValueOnce({ revisions: [revision(), revision({ id: 'x2', productId: 'p2', payload: { name: 'Second' } })] });
    await screenOf(ListingsScreen({ searchParams: Promise.resolve({}) }));
    expect(adminRequest).toHaveBeenCalledWith('GET', '/listings?status=SUBMITTED', undefined);
    const nav = screen.getByRole('navigation', { name: 'Listings' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Waiting for review', 'Drafts', 'Rejected']);
    expect(within(nav).getByRole('link', { name: 'Waiting for review' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Drafts' }).getAttribute('href')).toBe('/admin/listings?tab=drafts');
    const list = screen.getByRole('list', { name: 'Listings' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getAllByRole('link')[0].getAttribute('href')).toBe(`/admin/listings/${REV_ID}`);
  });

  it('Listings: ?tab=drafts and ?tab=rejected ask for DRAFT and REJECTED; an unknown tab is the review tab', async () => {
    adminRequest.mockResolvedValue({ revisions: [] });
    await screenOf(ListingsScreen({ searchParams: Promise.resolve({ tab: 'drafts' }) }));
    expect(adminRequest).toHaveBeenLastCalledWith('GET', '/listings?status=DRAFT', undefined);
    cleanup();
    await screenOf(ListingsScreen({ searchParams: Promise.resolve({ tab: 'rejected' }) }));
    expect(adminRequest).toHaveBeenLastCalledWith('GET', '/listings?status=REJECTED', undefined);
    expect(screen.getByText('Nothing here.')).toBeTruthy();
    cleanup();
    await screenOf(ListingsScreen({ searchParams: Promise.resolve({ tab: 'nope' }) }));
    expect(adminRequest).toHaveBeenLastCalledWith('GET', '/listings?status=SUBMITTED', undefined);
  });

  it('Listings: pages of 100 with Newer / Older links kept in the address (?page=), tab kept', async () => {
    adminRequest.mockResolvedValue({ revisions: [revision()], page: 1, hasMore: true });
    await screenOf(ListingsScreen({ searchParams: Promise.resolve({ tab: 'drafts', page: '1' }) }));
    expect(adminRequest).toHaveBeenLastCalledWith('GET', '/listings?status=DRAFT&page=1', undefined);
    const pager = screen.getByRole('navigation', { name: 'Listing pages' });
    expect(within(pager).getByRole('link', { name: 'Newer' }).getAttribute('href')).toBe('/admin/listings?tab=drafts');
    expect(within(pager).getByRole('link', { name: 'Older' }).getAttribute('href')).toBe('/admin/listings?tab=drafts&page=2');
    expect(within(pager).getByText('Page 2')).toBeTruthy();
    cleanup();
    // first page, nothing older (an older PYS that sends no hasMore counts as "no more"): no pager at all
    adminRequest.mockResolvedValue({ revisions: [revision()] });
    await screenOf(ListingsScreen({ searchParams: Promise.resolve({ page: 'x' }) }));
    expect(adminRequest).toHaveBeenLastCalledWith('GET', '/listings?status=SUBMITTED', undefined);
    expect(screen.queryByRole('navigation', { name: 'Listing pages' })).toBeNull();
  });

  it('Listing page: a submitted listing opens the review; an unknown listing is "not found"', async () => {
    adminRequest.mockResolvedValueOnce(revision());
    await screenOf(ListingDetailScreen({ params: Promise.resolve({ id: REV_ID }), searchParams: Promise.resolve({}) }));
    expect(screen.getByRole('table', { name: 'What changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    cleanup();
    adminRequest.mockRejectedValueOnce(new PysError(404, 'NOT_FOUND', 'Listing not found'));
    await expect(ListingDetailScreen({ params: Promise.resolve({ id: REV_ID }), searchParams: Promise.resolve({}) })).rejects.toBeInstanceOf(NotFound);
    await expect(ListingDetailScreen({ params: Promise.resolve({ id: 'not-a-uuid' }), searchParams: Promise.resolve({}) })).rejects.toBeInstanceOf(NotFound);
  });

  it('Listing page: staff see no Approve or Reject', async () => {
    me.current = { roles: ['ESS_STAFF'], isPysAdmin: false, name: 'Test Staff', email: 's@example.com' };
    adminRequest.mockResolvedValueOnce(revision());
    await screenOf(ListingDetailScreen({ params: Promise.resolve({ id: REV_ID }), searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
  });

  it('Listing page: a draft opens the form with its values, not the review', async () => {
    adminRequest.mockResolvedValueOnce(revision({ status: 'DRAFT' }));
    await screenOf(ListingDetailScreen({ params: Promise.resolve({ id: REV_ID }), searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole('table', { name: 'What changes' })).toBeNull();
    expect((screen.getByLabelText(/^Price/) as HTMLInputElement).value).toBe('44990');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save and send for review' })).toBeTruthy();
    expect(screen.queryByLabelText(/^Units in stock/)).toBeNull();
    // The form is the draft form, not the review: it has the photo picker's empty choice.
    expect(await screen.findByRole('radio', { name: 'No photo yet' })).toBeTruthy();
  });

  it('Product history page: asks PYS for the product\'s history', async () => {
    adminRequest.mockResolvedValueOnce({ revisions: [revision({ status: 'APPROVED', reviewedByName: 'Test Admin', reviewedAt: '2026-12-10T11:00:00Z' })] });
    await screenOf(ProductHistoryScreen({ params: Promise.resolve({ id: 'daikin-ftkm50-1a2b3c' }) }));
    expect(adminRequest).toHaveBeenCalledWith('GET', '/products/daikin-ftkm50-1a2b3c/history', undefined);
    expect(screen.getByRole('list', { name: 'History' })).toBeTruthy();
  });
});

describe('listing actions', () => {
  const fd = (values: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(values)) f.set(k, v);
    return f;
  };
  const FULL = { name: 'Voltas 1.5 Ton Window AC', category: 'residential', price: '30,990', mrp: '35,000', brand: 'Voltas', description: 'Hello' };

  it('a new listing is a draft for the chosen seller: the 21 approval fields only, never stock, shown or order', async () => {
    adminRequest.mockResolvedValueOnce(revision({ id: 'new-1' }));
    await expect(createListingAction(SELLER_ID, fd({ ...FULL, stock: '5', displayOrder: '3', shown: 'on' }))).rejects.toMatchObject({ url: '/admin/listings/new-1?added=1' });
    const [method, path, body] = adminRequest.mock.calls[0] as [string, string, { sellerId: string; payload: Record<string, unknown> }];
    expect([method, path]).toEqual(['POST', '/listings']);
    expect(body.sellerId).toBe(SELLER_ID);
    expect(body.payload).toMatchObject({ name: 'Voltas 1.5 Ton Window AC', price: 30990, mrp: 35000, isCustomQuote: false, brand: 'Voltas' });
    for (const k of ['stock', 'displayOrder', 'isPublished', 'id', 'sellerId']) expect(body.payload).not.toHaveProperty(k);
  });

  it('needs a seller and a valid form before asking PYS anything', async () => {
    expect(await createListingAction('', fd(FULL))).toMatchObject({ error: 'Choose the seller this product belongs to.' });
    expect(await createListingAction(SELLER_ID, fd({ ...FULL, price: '60,000', mrp: '50,000' }))).toMatchObject({ fields: { price: "Price can't be more than the MRP." } });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('a change draft holds only what differs from the details the form started with', async () => {
    adminRequest.mockResolvedValueOnce(revision({ id: 'chg-1' }));
    const start = draftFormValues({ kind: 'CHANGE', payload: {}, live });
    await expect(createChangeDraftAction('daikin-ftkm50-1a2b3c', fd({ ...formOf(start), price: '44,990' }), start)).rejects.toMatchObject({ url: '/admin/listings/chg-1?added=1' });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/products/daikin-ftkm50-1a2b3c/revisions', { payload: { price: 44990, mrp: 58400, isCustomQuote: false } });
  });

  it('sends nothing when a change draft would be empty', async () => {
    const start = draftFormValues({ kind: 'CHANGE', payload: {}, live });
    expect(await createChangeDraftAction('daikin-ftkm50-1a2b3c', fd(formOf(start)), start)).toMatchObject({ error: 'Nothing to save. Change something first.' });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('saves a draft with the loaded updatedAt verbatim, and can send it for review straight after', async () => {
    adminRequest.mockResolvedValueOnce(revision({ status: 'DRAFT', updatedAt: 'NEW-STAMP' })).mockResolvedValueOnce(revision({ status: 'SUBMITTED' }));
    const start = draftFormValues({ kind: 'CHANGE', payload: {}, live });
    const result = await saveDraftAction(REV_ID, UPDATED_AT, 'CHANGE', fd({ ...formOf(start), price: '44,990' }), start, true);
    expect(result).toMatchObject({ ok: true });
    expect(adminRequest.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['PATCH', `/listings/${REV_ID}`],
      ['POST', `/listings/${REV_ID}/submit`],
    ]);
    expect(adminRequest.mock.calls[0][2]).toEqual({ payload: { price: 44990, mrp: 58400, isCustomQuote: false }, expectedUpdatedAt: UPDATED_AT });
  });

  it('clearing the price of a live product sends price 0 with the price-on-request flag (the shop then shows no price)', async () => {
    adminRequest.mockResolvedValueOnce(revision({ status: 'DRAFT', updatedAt: 'NEW-STAMP' }));
    const start = draftFormValues({ kind: 'CHANGE', payload: {}, live });
    const result = await saveDraftAction(REV_ID, UPDATED_AT, 'CHANGE', fd({ ...formOf(start), price: '' }), start);
    expect(result).toMatchObject({ ok: true });
    expect(adminRequest.mock.calls[0][2]).toEqual({ payload: { price: 0, mrp: 58400, isCustomQuote: true }, expectedUpdatedAt: UPDATED_AT });
  });

  it('when sending fails (422 issues) the draft is still saved and each issue lands on its field', async () => {
    adminRequest
      .mockResolvedValueOnce(revision({ status: 'DRAFT', kind: 'NEW', before: null }))
      .mockRejectedValueOnce(new AdminValidationError({ brand: 'Enter the brand', imageUrl: 'Use a photo uploaded to the ESS product photos', payload: 'Change at least one field' }));
    const result = await saveDraftAction(REV_ID, UPDATED_AT, 'NEW', fd(FULL), null, true);
    expect(result.fields).toEqual({ brand: 'Enter the brand', photo: 'Use a photo uploaded to the ESS product photos' });
    expect(result.problems).toEqual(['Change at least one field']);
    expect(result.revision?.status).toBe('DRAFT');
  });

  it('shows a draft that changed meanwhile (409) as PYS says it, and treats a missing updatedAt as changed', async () => {
    adminRequest.mockRejectedValueOnce(new PysError(409, 'CONFLICT', 'This listing changed. Reload it and try again.'));
    expect(await saveDraftAction(REV_ID, UPDATED_AT, 'NEW', fd(FULL), null)).toMatchObject({ conflict: true, error: 'This listing changed. Reload it and try again.' });
    expect(await saveDraftAction(REV_ID, '', 'NEW', fd(FULL), null)).toMatchObject({ conflict: true });
  });

  it('a 422 with no field list shows PYS\'s own sentence on approve and reject, not the generic message', async () => {
    const sentence = 'price must be above 0, or mark the listing as price on request';
    const refuse = () => new AdminValidationError({}, { cause: new PysError(422, 'VALIDATION_ERROR', sentence) });
    adminRequest.mockRejectedValueOnce(refuse());
    expect(await approveListingAction(REV_ID, UPDATED_AT)).toMatchObject({ error: sentence });
    adminRequest.mockRejectedValueOnce(refuse());
    expect(await rejectListingAction(REV_ID, 'Not clear', UPDATED_AT)).toMatchObject({ error: sentence });
    adminRequest.mockRejectedValueOnce(new AdminValidationError({}));
    expect(await approveListingAction(REV_ID, UPDATED_AT)).toMatchObject({ error: expect.stringContaining('could not save') });
  });

  it('approve and reject refuse to run without the loaded updatedAt, and reject needs a reason', async () => {
    expect(await approveListingAction(REV_ID, '')).toMatchObject({ conflict: true });
    expect(await rejectListingAction(REV_ID, '  ', UPDATED_AT)).toMatchObject({ fields: { reason: 'A reason is needed to reject a listing.' } });
    expect(await rejectListingAction(REV_ID, 'x'.repeat(501), UPDATED_AT)).toMatchObject({ fields: { reason: expect.stringContaining('500') } });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('stock goes straight to PYS (PUT /products/:id/stock) and refreshes the shop', async () => {
    adminRequest.mockResolvedValueOnce({ productId: 'p', stock: 7 });
    expect(await setStockAction('p', 7)).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledWith('PUT', '/products/p/stock', { stock: 7 });
    expect(updateTag).toHaveBeenCalledWith('products');
    expect(await setStockAction('p', 1.5)).toMatchObject({ error: expect.any(String) });
    expect(await setStockAction('p', -1)).toMatchObject({ error: expect.any(String) });
  });

  it('passes on an ended session and no access', async () => {
    const { AdminAuthError, AdminForbiddenError } = await import('@/lib/admin/pys-admin');
    adminRequest.mockRejectedValueOnce(new AdminAuthError());
    expect(await approveListingAction(REV_ID, UPDATED_AT)).toMatchObject({ authError: true });
    adminRequest.mockRejectedValueOnce(new AdminForbiddenError());
    expect(await approveListingAction(REV_ID, UPDATED_AT)).toMatchObject({ forbidden: true });
  });
});

describe('draft helpers', () => {
  it('turns the form into the 21-field payload: no price means price 0 and "price on request"', () => {
    const f = new FormData();
    f.set('name', 'Voltas Window AC');
    f.set('category', 'residential');
    const r = toListingPayload(f);
    expect(r.ok && r.payload).toMatchObject({ name: 'Voltas Window AC', isCustomQuote: true, price: 0 });
  });

  it('diffPayload keeps price, MRP and the quote flag together', () => {
    expect(diffPayload({ price: 1, mrp: 5, isCustomQuote: false, brand: 'A' }, { price: 2, mrp: 5, isCustomQuote: false, brand: 'A' })).toEqual({ price: 1, mrp: 5, isCustomQuote: false });
  });

  it('has the 24 approval fields: the 3 legal ones with their labels, after the country of origin', () => {
    expect(LISTING_FIELDS).toHaveLength(24);
    expect(LISTING_FIELDS.slice(-3)).toEqual(['manufacturerName', 'manufacturerAddress', 'consumerCare']);
    expect([FIELD_LABELS.manufacturerName, FIELD_LABELS.manufacturerAddress, FIELD_LABELS.consumerCare]).toEqual([
      'Manufacturer or importer',
      'Manufacturer or importer address',
      'Consumer care (phone or email)',
    ]);
  });

  it('puts the legal details in the payload (trimmed, empty means null) and reads them back into the form', () => {
    const f = new FormData();
    f.set('name', 'Voltas Window AC');
    f.set('category', 'residential');
    f.set('manufacturerName', '  Voltas Ltd ');
    f.set('manufacturerAddress', '');
    f.set('consumerCare', 'care@voltas.example');
    const r = toListingPayload(f);
    expect(r.ok && r.payload).toMatchObject({ manufacturerName: 'Voltas Ltd', manufacturerAddress: null, consumerCare: 'care@voltas.example' });
    expect(listingFormValues({ manufacturerName: 'A', manufacturerAddress: 'B', consumerCare: 'C' })).toMatchObject({ manufacturerName: 'A', manufacturerAddress: 'B', consumerCare: 'C' });
    // Old PYS (no keys) or nulls: empty boxes, no crash.
    expect(listingFormValues({ manufacturerName: null })).toMatchObject({ manufacturerName: '', manufacturerAddress: '', consumerCare: '' });
  });

  it('refuses a legal detail over PYS\'s limit in the browser', () => {
    for (const [k, max] of [['manufacturerName', 200], ['manufacturerAddress', 500], ['consumerCare', 300]] as const) {
      const f = new FormData();
      f.set('name', 'Voltas Window AC');
      f.set(k, 'x'.repeat(max));
      expect(toListingPayload(f).ok).toBe(true);
      f.set(k, 'x'.repeat(max + 1));
      expect(toListingPayload(f)).toMatchObject({ ok: false, fields: { [k]: expect.stringContaining(String(max)) } });
    }
  });

  it('submitMissing: the five messages, nothing for a complete form, MRP 0 vs out of range', () => {
    const ok = { mrp: '58,400', starRating: '5 Star', manufacturerName: 'A', manufacturerAddress: 'B', consumerCare: 'C' };
    expect(submitMissing(ok)).toEqual({});
    expect(submitMissing({ mrp: '', starRating: ' ', manufacturerName: '', manufacturerAddress: ' ', consumerCare: '' })).toEqual({
      mrp: 'Enter the MRP',
      starRating: 'Enter the star rating',
      manufacturerName: 'Enter the manufacturer or importer',
      manufacturerAddress: 'Enter the manufacturer or importer address',
      consumerCare: 'Enter the consumer care phone or email',
    });
    expect(submitMissing({ ...ok, mrp: '0' }).mrp).toBe('Enter the MRP');
    for (const bad of ['-1', '10000001', '1,00,00,001', 'abc']) expect(submitMissing({ ...ok, mrp: bad }).mrp).toBe('MRP must be a number from 1 to 1,00,00,000');
    expect(submitMissing({ ...ok, mrp: '1,00,00,000' })).toEqual({});
  });

  it('maps PYS issue names (also "payload.x") to form boxes; unknown names stay as sentences', () => {
    expect(pysListingFields({ 'payload.name': 'Too short', isCustomQuote: 'Mark it', seller: 'Not active' })).toEqual({
      fields: { name: 'Too short', price: 'Mark it' },
      other: ['Not active'],
    });
    expect(pysListingFields({ manufacturerName: 'a', manufacturerAddress: 'b', consumerCare: 'c' })).toEqual({
      fields: { manufacturerName: 'a', manufacturerAddress: 'b', consumerCare: 'c' },
      other: [],
    });
  });
});

describe('navigation', () => {
  it('has a Listings entry for ESS Staff and ESS Admin', () => {
    expect(ADMIN_NAV.find((i) => i.href === '/admin/listings')).toMatchObject({ label: 'Listings', adminOnly: false });
    expect(visibleNav(['ESS_STAFF']).map((i) => i.label)).toContain('Listings');
  });
});

/** The values as the browser would post them. */
function formOf(values: object): Record<string, string> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
}
