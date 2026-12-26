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
const redirect = vi.fn((url: string) => {
  throw new Redirected(url);
});
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/sellers',
  redirect: (url: string) => redirect(url),
  notFound: () => {
    throw new Error('not found');
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/sellers' }) }));

import { ADMIN_NAV, visibleNav } from '@/lib/admin/nav';
import { AdminValidationError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import { isStatusAction, sellerActions, sellerStatusLabel, type AdminSeller } from '@/lib/admin/sellers';
import { changeSellerStatusAction, createSellerAction } from '@/app/admin/actions/sellers';
import { SellerForm } from '@/components/admin/seller-form';
import { SellerStatusActions, SellerVerificationForm } from '@/components/admin/seller-verification-form';
import { SellerDetailScreen, SellersScreen } from '@/components/admin/sellers-view';

const SELLER_ID = '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11';

function seller(over: Partial<AdminSeller> = {}): AdminSeller {
  return {
    id: SELLER_ID,
    code: 'ACME',
    name: 'Acme Traders',
    tradeName: 'Acme Traders',
    legalName: 'Acme Traders Private Limited',
    gstin: '27AAPFU0939F1ZV',
    address: '12 Market Road, Pune',
    phone: '+91 98765 43210',
    email: 'hello@acme.example',
    grievanceOfficer: { name: 'Meera', email: 'meera@acme.example', phone: null },
    returnPolicy: '7 days, unused',
    isFirstParty: false,
    status: 'PENDING_REVIEW',
    statusReason: null,
    verifiedAt: null,
    verifiedBy: null,
    verification: null,
    reverifyDueOn: null,
    reverifyOverdue: false,
    agreementAcceptedOn: '2026-12-01',
    missingForActivation: [],
    createdFromIntakeId: null,
    productCounts: { live: 0, pending: 0 },
    ...over,
  };
}

const ESS = seller({ id: 'e5500000-0000-4000-8000-000000000001', code: 'ESS', name: 'Extreme Sales Service', status: 'ACTIVE', isFirstParty: true });
const STAFF = ['ESS_STAFF'];
const ADMIN = ['ESS_ADMIN'];

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  adminRequest.mockReset();
  updateTag.mockClear();
  revalidatePath.mockClear();
  redirect.mockClear();
  router.replace.mockClear();
  router.refresh.mockClear();
  me.current = { roles: ADMIN, isPysAdmin: false, name: 'Test Admin', email: 'test-admin@example.com' };
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('sellerActions (F2-14)', () => {
  it('staff on a seller pending review can only edit', () => {
    expect(sellerActions(seller(), STAFF)).toEqual(['edit']);
  });
  it('admin on a seller pending review can edit, verify, activate and reject', () => {
    expect(sellerActions(seller(), ADMIN)).toEqual(['edit', 'verify', 'activate', 'reject']);
  });
  it('admin on an active seller can edit and suspend', () => {
    expect(sellerActions(seller({ status: 'ACTIVE', verification: { checkedOn: '2026-12-01' } }), ADMIN)).toEqual(['edit', 'suspend']);
  });
  it('the first-party ESS seller never gets suspend or reject, for anyone', () => {
    for (const roles of [STAFF, ADMIN]) {
      const got = sellerActions(ESS, roles);
      expect(got).not.toContain('suspend');
      expect(got).not.toContain('reject');
    }
    expect(sellerActions(ESS, ADMIN)).toEqual(['edit']);
    expect(sellerActions({ ...ESS, status: 'PENDING_REVIEW' }, ADMIN)).not.toContain('activate');
    expect(sellerActions({ ...ESS, status: 'SUSPENDED' }, ADMIN)).not.toContain('reactivate');
  });
  it('staff get nothing once the seller is past review (the API would refuse)', () => {
    for (const status of ['ACTIVE', 'SUSPENDED', 'REJECTED'] as const) expect(sellerActions(seller({ status }), STAFF)).toEqual([]);
  });
  it('admin can reactivate a suspended seller and retry a rejected one', () => {
    expect(sellerActions(seller({ status: 'SUSPENDED', verification: { checkedOn: '2026-12-01' } }), ADMIN)).toEqual(['edit', 'reactivate']);
    expect(sellerActions(seller({ status: 'REJECTED' }), ADMIN)).toEqual(['edit', 'retry']);
  });
  it('an overdue re-check lets admin record a verification on an active seller', () => {
    expect(sellerActions(seller({ status: 'ACTIVE', reverifyOverdue: true }), ADMIN)).toEqual(['edit', 'verify', 'suspend']);
  });
  it('a cleared verification (identity edit) lets admin verify at once, so a suspended seller can be reactivated', () => {
    expect(sellerActions(seller({ status: 'SUSPENDED', verification: null }), ADMIN)).toEqual(['edit', 'verify', 'reactivate']);
    expect(sellerActions(seller({ status: 'ACTIVE', verification: null }), ADMIN)).toEqual(['edit', 'verify', 'suspend']);
  });
  it('staff never get verify, and the first-party seller gets only edit', () => {
    for (const status of ['PENDING_REVIEW', 'ACTIVE', 'SUSPENDED'] as const) {
      expect(sellerActions(seller({ status, verification: null, reverifyOverdue: true }), STAFF)).not.toContain('verify');
    }
    expect(sellerActions({ ...ESS, verification: null, reverifyOverdue: true }, ADMIN)).toEqual(['edit']);
  });
  it('a person with neither role gets nothing', () => {
    expect(sellerActions(seller(), [])).toEqual([]);
  });
});

describe('sellerStatusLabel', () => {
  it('uses plain words', () => {
    expect(sellerStatusLabel('PENDING_REVIEW')).toBe('Pending review');
    expect(sellerStatusLabel('ACTIVE')).toBe('Active');
    expect(sellerStatusLabel('SUSPENDED')).toBe('Suspended');
    expect(sellerStatusLabel('REJECTED')).toBe('Rejected');
  });
});

describe('nav', () => {
  it('has Sellers after Products, for staff too', () => {
    const hrefs = ADMIN_NAV.map((n) => n.href);
    expect(hrefs.indexOf('/admin/sellers')).toBe(hrefs.indexOf('/admin/products') + 2); // "AC models" sits between
    expect(visibleNav(['ESS_STAFF']).map((n) => n.href)).toContain('/admin/sellers');
  });
});

describe('Sellers list', () => {
  it('F2-13: a seller name with HTML renders as text', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    adminRequest.mockResolvedValueOnce({ sellers: [ESS, seller({ name: evil, legalName: evil })] });
    const { container } = render((await SellersScreen()) as ReactElement);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(evil);
  });

  it('F2-17: an overdue re-check shows "Re-check overdue" and the seller is still Active', async () => {
    adminRequest.mockResolvedValueOnce({ sellers: [seller({ status: 'ACTIVE', reverifyOverdue: true, reverifyDueOn: '2026-11-01' })] });
    render((await SellersScreen()) as ReactElement);
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Re-check overdue')).toBeTruthy();
    expect(within(row).getByText('Active')).toBeTruthy();
  });

  it('links each seller to its page and offers "Add a seller"', async () => {
    adminRequest.mockResolvedValueOnce({ sellers: [seller()] });
    render((await SellersScreen()) as ReactElement);
    expect(screen.getByRole('link', { name: /Acme Traders/ }).getAttribute('href')).toBe(`/admin/sellers/${SELLER_ID}`);
    expect(screen.getByRole('link', { name: 'Add a seller' }).getAttribute('href')).toBe('/admin/sellers/new');
    expect(adminRequest).toHaveBeenCalledWith('GET', '/sellers', undefined);
  });
});

describe('Seller page', () => {
  const params = Promise.resolve({ id: SELLER_ID });

  it('admin sees the missing activation fields next to Activate', async () => {
    adminRequest.mockResolvedValueOnce(seller({ missingForActivation: ['verification', 'grievanceContact'] }));
    render((await SellerDetailScreen({ params })) as ReactElement);
    const missing = screen.getByRole('region', { name: /Before this seller can be activated/ });
    expect(within(missing).getByText('Record the verification before activating')).toBeTruthy();
    expect(within(missing).getByText('Grievance officer phone or email is required')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activate' })).toBeTruthy();
  });

  it('staff see no verification form and no status buttons', async () => {
    me.current = { roles: STAFF, isPysAdmin: false, name: 'S', email: 's@example.com' };
    adminRequest.mockResolvedValueOnce(seller());
    render((await SellerDetailScreen({ params })) as ReactElement);
    expect(screen.queryByRole('button', { name: 'Activate' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Record verification/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('F2-13: text fields on the page are text, never HTML', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    adminRequest.mockResolvedValueOnce(seller({ name: evil, legalName: evil, address: evil, returnPolicy: evil }));
    const { container } = render((await SellerDetailScreen({ params })) as ReactElement);
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('SellerStatusActions', () => {
  it('the confirm text names the seller, and a reason is needed to suspend', async () => {
    render(<SellerStatusActions seller={seller({ status: 'ACTIVE' })} roles={ADMIN} />);
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    expect(screen.getByText(/Suspend Acme Traders\?/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Yes, suspend' }));
    expect(adminRequest).not.toHaveBeenCalled();
    expect(await screen.findByText(/reason/i, { selector: '[role="alert"]' })).toBeTruthy();

    type('Reason', 'Customer complaints');
    adminRequest.mockResolvedValueOnce(seller({ status: 'SUSPENDED' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, suspend' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith('POST', `/sellers/${SELLER_ID}/status`, { to: 'SUSPENDED', reason: 'Customer complaints' }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(updateTag).toHaveBeenCalledWith('products');
  });

  it('a 422 field map from Activate is shown as messages', async () => {
    render(<SellerStatusActions seller={seller({ missingForActivation: ['verification'] })} roles={ADMIN} />);
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));
    expect(screen.getByText(/Activate Acme Traders\?/)).toBeTruthy();
    adminRequest.mockRejectedValueOnce(new AdminValidationError({ verification: 'Record the verification before activating', grievanceContact: 'Grievance officer phone or email is required' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, activate' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Record the verification before activating');
    expect(alert.textContent).toContain('Grievance officer phone or email is required');
    expect(adminRequest).toHaveBeenCalledWith('POST', `/sellers/${SELLER_ID}/status`, { to: 'ACTIVE' });
  });

  it('shows no buttons the API would refuse for the first-party seller', () => {
    render(<SellerStatusActions seller={ESS} roles={ADMIN} />);
    expect(screen.queryByRole('button', { name: /Suspend|Reject/ })).toBeNull();
  });

  it('a conflict says the seller changed and asks to reload', async () => {
    render(<SellerStatusActions seller={seller()} roles={ADMIN} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    type('Reason', 'Fake GSTIN');
    adminRequest.mockRejectedValueOnce(new PysError(409, 'RETRYABLE_CONFLICT', 'x'));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, reject' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/This seller changed, reload and try again/);
  });
});

describe('SellerVerificationForm', () => {
  it('sends what the admin checked to POST /verification', async () => {
    render(<SellerVerificationForm seller={seller()} />);
    fireEvent.click(screen.getByLabelText(/shows this GSTIN as Active/));
    type(/Legal name seen/, 'Acme Traders Private Limited');
    type(/phone number on record was confirmed/i, 'Called the number on record');
    adminRequest.mockResolvedValueOnce(seller({ verifiedAt: '2026-12-10T00:00:00Z' }));
    fireEvent.click(screen.getByRole('button', { name: 'Record verification' }));
    await waitFor(() =>
      expect(adminRequest).toHaveBeenCalledWith('POST', `/sellers/${SELLER_ID}/verification`, {
        portalStatus: 'ACTIVE',
        legalNameSeen: 'Acme Traders Private Limited',
        phoneConfirmedVia: 'Called the number on record',
      }),
    );
  });

  it('does not send when the GST portal box is not ticked', async () => {
    render(<SellerVerificationForm seller={seller()} />);
    type(/Legal name seen/, 'Acme');
    type(/phone number on record was confirmed/i, 'Called');
    fireEvent.click(screen.getByRole('button', { name: 'Record verification' }));
    expect(await screen.findByText(/must show Active on the GST portal/)).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });
});

describe('SellerForm', () => {
  function fillCreate() {
    type(/^Seller code/, 'acme');
    type(/^Legal name/, 'Acme Traders Private Limited');
    type('GSTIN', '27AAPFU0939F1ZV');
  }

  it('a 422 field map lands on the matching field', async () => {
    render(<SellerForm mode="create" />);
    fillCreate();
    adminRequest.mockRejectedValueOnce(new AdminValidationError({ gstin: 'Enter a valid 15-character GSTIN with a real state code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    const field = await screen.findByLabelText('GSTIN');
    await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('Enter a valid 15-character GSTIN with a real state code')).toBeTruthy();
  });

  it('a duplicate GSTIN asks first, then resends with confirmDuplicateGstin', async () => {
    render(<SellerForm mode="create" />);
    fillCreate();
    adminRequest.mockRejectedValueOnce(new PysError(409, 'DUPLICATE_GSTIN', 'dup', { sellerCodes: ['OTHER'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    expect(await screen.findByText(/Another seller already has this GSTIN/)).toBeTruthy();
    expect(screen.getByText(/OTHER/)).toBeTruthy();
    expect(adminRequest).toHaveBeenCalledTimes(1);
    expect((adminRequest.mock.calls[0]![2] as Record<string, unknown>).confirmDuplicateGstin).toBeUndefined();

    adminRequest.mockReset();
    adminRequest.mockResolvedValueOnce(seller());
    // The panel appears while the first save's transition is still pending: the button then reads "Saving…" and is
    // disabled, so wait for its "Save anyway" name, and for it to be enabled, before clicking.
    const saveAnyway = await screen.findByRole('button', { name: 'Save anyway' });
    await waitFor(() => expect((saveAnyway as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(saveAnyway);
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    expect(adminRequest.mock.calls[0]![2]).toMatchObject({ sellerCode: 'ACME', gstin: '27AAPFU0939F1ZV', confirmDuplicateGstin: true });
  });

  it('checks the seller code and legal name before sending', async () => {
    render(<SellerForm mode="create" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    await waitFor(() => expect(screen.getByLabelText(/^Seller code/).getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText(/^Legal name/).getAttribute('aria-invalid')).toBe('true');
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('edit mode starts from the seller and saves with PATCH', async () => {
    render(<SellerForm mode="edit" seller={seller()} />);
    expect((screen.getByLabelText(/^Legal name/) as HTMLInputElement).value).toBe('Acme Traders Private Limited');
    type('Phone', '+91 90000 00000');
    adminRequest.mockResolvedValueOnce(seller({ phone: '+91 90000 00000' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalled());
    const [method, path, body] = adminRequest.mock.calls[0]!;
    expect([method, path]).toEqual(['PATCH', `/sellers/${SELLER_ID}`]);
    expect(body).toEqual({ phone: '+91 90000 00000' });
    expect(body).not.toHaveProperty('sellerCode');
    expect(body).not.toHaveProperty('status');
  });
});

describe('SellerForm edit sends only what changed (FM1, F-DUP)', () => {
  it('an unchanged form sends nothing and says so', async () => {
    render(<SellerForm mode="edit" seller={seller()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Nothing to save.')).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('changing one field sends only that field', async () => {
    render(<SellerForm mode="edit" seller={seller()} />);
    type('Address', '99 New Road, Pune');
    adminRequest.mockResolvedValueOnce(seller({ address: '99 New Road, Pune' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    expect(adminRequest.mock.calls[0]![2]).toEqual({ address: '99 New Road, Pune' });
  });

  it('editing the GSTIN while the duplicate question is open closes it, so no stale confirmation is sent', async () => {
    render(<SellerForm mode="edit" seller={seller()} />);
    type('GSTIN', '27AAPFU0939F1ZW');
    adminRequest.mockRejectedValueOnce(new PysError(409, 'DUPLICATE_GSTIN', 'dup', { sellerCodes: ['OTHER'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('button', { name: 'Save anyway' })).toBeTruthy();
    type('GSTIN', '27AAPFU0939F1ZX');
    expect(screen.queryByRole('button', { name: 'Save anyway' })).toBeNull();
    expect(adminRequest).toHaveBeenCalledTimes(1);
  });
});

describe('changeSellerStatusAction (FM2)', () => {
  it('refuses prototype keys such as toString without calling PYS', async () => {
    for (const action of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(await changeSellerStatusAction(SELLER_ID, action)).toMatchObject({ error: expect.any(String) });
    }
    expect(adminRequest).not.toHaveBeenCalled();
    expect(isStatusAction('toString' as never)).toBe(false);
    expect(isStatusAction('suspend')).toBe(true);
  });
});

describe('verification summary (FM3)', () => {
  const params = Promise.resolve({ id: SELLER_ID });
  it('names who recorded the verification when PYS gives a name, and shows nothing otherwise', async () => {
    adminRequest.mockResolvedValueOnce(seller({ status: 'ACTIVE', verification: { checkedOn: '2026-12-01', recordedBy: 'profile-id-123', recordedByName: 'Asha Admin' } }));
    const { unmount } = render((await SellerDetailScreen({ params })) as ReactElement);
    expect(screen.getByText(/by Asha Admin/)).toBeTruthy();
    unmount();
    adminRequest.mockResolvedValueOnce(seller({ status: 'ACTIVE', verification: { checkedOn: '2026-12-01', recordedBy: 'profile-id-123', recordedByName: 42 } }));
    render((await SellerDetailScreen({ params })) as ReactElement);
    expect(screen.queryByText(/profile-id-123/)).toBeNull();
    expect(screen.queryByText(/ by /)).toBeNull();
  });
});

describe('createSellerAction', () => {
  it('sends the body to POST /sellers and opens the new seller', async () => {
    adminRequest.mockResolvedValueOnce(seller());
    await expect(createSellerAction({ sellerCode: 'acme', legalName: ' Acme Traders ', phone: '' })).rejects.toMatchObject({ url: `/admin/sellers/${SELLER_ID}?added=1` });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/sellers', { sellerCode: 'ACME', legalName: 'Acme Traders' });
    expect(updateTag).toHaveBeenCalledWith('products');
  });

  it('refuses a missing legal name without calling PYS', async () => {
    const answer = await createSellerAction({ sellerCode: 'ACME', legalName: '' });
    expect(answer.fields?.legalName).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('returns a flag for an ended session and for missing access', async () => {
    adminRequest.mockRejectedValueOnce(new (await import('@/lib/admin/pys-admin')).AdminAuthError());
    expect(await createSellerAction({ sellerCode: 'ACME', legalName: 'Acme Traders' })).toMatchObject({ authError: true });
    adminRequest.mockRejectedValueOnce(new (await import('@/lib/admin/pys-admin')).AdminForbiddenError());
    expect(await createSellerAction({ sellerCode: 'ACME', legalName: 'Acme Traders' })).toMatchObject({ forbidden: true });
    expect(consoleError).not.toHaveBeenCalled();
  });
});
