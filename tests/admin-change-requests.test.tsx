// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Suspense, isValidElement, type ReactElement, type ReactNode } from 'react';

// ---- Fakes: PYS (adminRequest + getMe), Next's cache calls, the router. The real server actions run. ----

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
const me = { current: {} as { roles: string[]; isPysAdmin: boolean; name: string; email: string } };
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
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/sellers/changes',
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/sellers/changes' }) }));

import { AdminAuthError, AdminForbiddenError, AdminValidationError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import { SELLER_MESSAGES } from '@/lib/admin/sellers';
import type { AdminChangeRequest } from '@/lib/admin/types';
import { applyChangeRequestAction, rejectChangeRequestAction } from '@/app/admin/actions/change-requests';
import { ChangeRequestsScreen } from '@/components/admin/change-requests-view';
import { DoFirst } from '@/components/admin/overview-view';
import { SellersChangeRequests, SellersScreen } from '@/components/admin/sellers-view';

const ADMIN = { roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'a@example.com' };
const STAFF = { roles: ['ESS_STAFF'], isPysAdmin: false, name: 'Test Staff', email: 's@example.com' };
const ID = 'c0000000-0000-4000-8000-000000000001';
const request = (over: Partial<AdminChangeRequest> = {}): AdminChangeRequest => ({
  id: ID,
  status: 'PENDING',
  changes: [
    { field: 'phone', from: '+91 98200 11122', to: '+91 90000 00000', current: '+91 98200 11199' },
    { field: 'tradeName', from: 'CoolCo', to: null, current: 'CoolCo' },
  ],
  at: '2026-12-20T09:45:00Z',
  decidedAt: null,
  reason: null,
  seller: { id: '22222222-2222-4222-8222-222222222222', code: 'COOLCO', name: 'CoolCo', status: 'ACTIVE' },
  clearsVerification: false,
  ...over,
});
const WARNING = 'Applying this clears the verification. Verify the vendor again.';

/** What PYS answers: the list for a GET, and `write` for a POST. */
let write: () => unknown;
const pys = (requests: AdminChangeRequest[] = [request()], extra: { hasMore?: boolean } = {}) =>
  adminRequest.mockImplementation(async (method, path) => {
    if (method === 'POST') return write();
    if (path === '/sellers') return { sellers: [] };
    if (path === '/enquiries') return { enquiries: [] };
    if (path === '/overview') return { requests: { pendingReview: 0, last24Hours: 0, sellerInterestPending: 0 }, products: { total: 0, published: 0 }, content: { blocksWithUnpublishedChanges: 0 }, changeRequests: 2 };
    return { requests, page: 1, hasMore: extra.hasMore ?? false };
  });
const posts = () => adminRequest.mock.calls.filter(([m]) => m === 'POST').map(([, path, body]) => ({ path, body }));
const show = async (search: Record<string, string> = {}) => render((await ChangeRequestsScreen({ searchParams: Promise.resolve(search) })) as ReactElement);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const card = () => screen.getByRole('article', { name: /CoolCo/ });

beforeEach(() => {
  adminRequest.mockReset();
  updateTag.mockClear();
  revalidatePath.mockClear();
  router.replace.mockClear();
  router.refresh.mockClear();
  me.current = ADMIN;
  write = () => ({ request: request({ status: 'APPLIED' }) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The Suspense boundaries of a server component's tree (jsdom cannot run the async component inside one). */
function boundaries(node: ReactNode): ReactElement<{ children: ReactElement; fallback: ReactNode }>[] {
  if (Array.isArray(node)) return node.flatMap(boundaries);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  const own = node.type === Suspense ? [node as ReactElement<{ children: ReactElement; fallback: ReactNode }>] : [];
  return [...own, ...boundaries(node.props.children)];
}

describe('the link to change requests', () => {
  it.each([
    ['Vendors', () => SellersChangeRequests()],
  ])('%s shows it with the number to an ESS Admin', async (_name, screenOf) => {
    pys();
    render((await screenOf()) as ReactElement);
    expect(screen.getByRole('link', { name: 'Change requests (2)' }).getAttribute('href')).toBe('/admin/sellers/changes');
  });

  it('Vendors does not show it to ESS Staff, and does not ask for the number', async () => {
    me.current = STAFF;
    pys();
    expect(await SellersChangeRequests()).toBeNull();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('Overview lists them under "Do these first" for an ESS Admin', async () => {
    pys();
    render((await DoFirst()) as ReactElement);
    expect(screen.getByText('Decide 2 vendor change requests')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/admin/sellers/changes');
  });

  it('Overview does not show them to ESS Staff', async () => {
    me.current = STAFF;
    pys();
    render((await DoFirst()) as ReactElement);
    expect(screen.queryByText(/change request/)).toBeNull();
  });

  it('the Vendors list does not wait for the number', async () => {
    adminRequest.mockImplementation((_m, path) => (path === '/sellers' ? Promise.resolve({ sellers: [] }) : new Promise(() => undefined)));
    const tree = await SellersScreen();
    expect(adminRequest.mock.calls.map(([, path]) => path)).toEqual(['/sellers']);
    const [boundary, ...others] = boundaries(tree);
    expect(others).toEqual([]);
    expect(boundary.props.fallback).toBeNull();
    expect(boundary.props.children.type).toBe(SellersChangeRequests);
  });

  it('an older PYS without the number shows no link', async () => {
    adminRequest.mockResolvedValue({ requests: {}, products: { total: 0, published: 0 } });
    render((await SellersChangeRequests()) as ReactElement);
    expect(screen.queryByRole('link', { name: /Change requests/ })).toBeNull();
  });

  it('a number that cannot be read shows no link', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    adminRequest.mockRejectedValue(new TypeError('fetch failed'));
    render((await SellersChangeRequests()) as ReactElement);
    expect(screen.queryByRole('link', { name: /Change requests/ })).toBeNull();
  });
});

describe('the change requests page', () => {
  it('refuses ESS Staff on the server, without reading any request', async () => {
    me.current = STAFF;
    pys();
    await show();
    expect(screen.getByRole('heading', { name: 'You don’t have access to this'.replace('’', "'") })).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('lists open requests with the vendor and old, asked and current values', async () => {
    pys();
    await show();
    expect(adminRequest).toHaveBeenCalledWith('GET', '/change-requests?status=PENDING&page=1', undefined);
    const c = within(card());
    expect(c.getByRole('link', { name: 'CoolCo' }).getAttribute('href')).toBe('/admin/sellers/22222222-2222-4222-8222-222222222222');
    for (const text of ['Phone', '+91 98200 11122', '+91 90000 00000', '+91 98200 11199', 'Trade name', 'Not set']) expect(card().textContent).toContain(text);
    expect(c.queryByText(WARNING)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Decided' }).getAttribute('href')).toBe('/admin/sellers/changes?show=decided');
  });

  it('warns that applying clears the verification', async () => {
    pys([request({ clearsVerification: true })]);
    await show();
    expect(within(card()).getByText(WARNING)).toBeTruthy();
  });

  it('shows the values as text only', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    pys([request({ changes: [{ field: 'returnPolicy', from: evil, to: evil, current: evil }] })]);
    const { container } = await show();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(evil);
  });

  it('decided requests show the decision and the reason, and no buttons', async () => {
    pys([request({ status: 'REJECTED', decidedAt: '2026-12-21T09:45:00Z', reason: 'Send the new certificate.' })], { hasMore: true });
    await show({ show: 'decided', page: '2' });
    expect(adminRequest).toHaveBeenCalledWith('GET', '/change-requests?status=DECIDED&page=2', undefined);
    expect(card().textContent).toContain('Rejected on');
    expect(card().textContent).toContain('Send the new certificate.');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Newer' }).getAttribute('href')).toBe('/admin/sellers/changes?show=decided');
    expect(screen.getByRole('link', { name: 'Older' }).getAttribute('href')).toBe('/admin/sellers/changes?show=decided&page=3');
  });

  it('says when nothing is waiting', async () => {
    pys([]);
    await show();
    expect(screen.getByText('No change requests are waiting.')).toBeTruthy();
  });

  it('an older PYS without this list says PYS could not be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    adminRequest.mockRejectedValue(new PysError(404, 'NOT_FOUND', 'Not found'));
    await show();
    expect(screen.getByRole('alert').textContent).toContain("We couldn't reach PYS.");
  });
});

describe('deciding a request', () => {
  it('Apply asks first, then applies and refreshes the shop and the vendors', async () => {
    pys([request({ clearsVerification: true })]);
    await show();
    click('Apply');
    const group = screen.getByRole('group', { name: 'Apply these changes to CoolCo?' });
    expect(posts()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(within(group).getByRole('button', { name: 'Yes, apply' })));
    click('Yes, apply');
    const done = await screen.findByText(/CoolCo: the changes are saved\./);
    expect(done.textContent).toContain('Verify the vendor again.');
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(posts()).toEqual([{ path: `/change-requests/${ID}/apply`, body: {} }]);
    expect(updateTag).toHaveBeenCalledWith('products');
    expect(revalidatePath).toHaveBeenCalledWith('/admin/sellers', 'layout');
  });

  it('"No, go back" sends nothing and returns to the button', async () => {
    pys();
    await show();
    click('Apply');
    click('No, go back');
    expect(screen.queryByRole('group')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply' })));
    expect(posts()).toEqual([]);
  });

  it('Reject asks first and needs a reason', async () => {
    write = () => ({ request: request({ status: 'REJECTED' }) });
    pys();
    await show();
    click('Reject');
    const box = screen.getByLabelText(/^Reason/) as HTMLTextAreaElement;
    expect(screen.getByText('The vendor will see this reason.')).toBeTruthy();
    expect(box.getAttribute('maxlength')).toBe('500');
    await waitFor(() => expect(document.activeElement).toBe(box));
    click('Yes, reject');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(posts()).toEqual([]);
    fireEvent.change(box, { target: { value: '  Send the certificate.  ' } });
    click('Yes, reject');
    expect(await screen.findByText(/CoolCo: request rejected\./)).toBeTruthy();
    expect(posts()).toEqual([{ path: `/change-requests/${ID}/reject`, body: { reason: 'Send the certificate.' } }]);
    expect(updateTag).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith('/admin/sellers', 'layout');
  });

  it('a GSTIN another vendor has asks before it is saved', async () => {
    let calls = 0;
    write = () => {
      if (calls++ === 0) throw new PysError(409, 'DUPLICATE_GSTIN', 'Another vendor already has this GSTIN. Confirm to save it anyway.', { sellerCodes: ['ACME'] });
      return { request: request({ status: 'APPLIED' }) };
    };
    pys();
    await show();
    click('Apply');
    click('Yes, apply');
    const group = await screen.findByRole('group', { name: 'Duplicate GSTIN' });
    expect(group.textContent).toContain('Another vendor already has this GSTIN (ACME). Save it anyway?');
    expect(updateTag).not.toHaveBeenCalled();
    const anyway = await within(group).findByRole('button', { name: 'Save anyway' });
    await waitFor(() => expect(document.activeElement).toBe(anyway));
    fireEvent.click(anyway);
    expect(await screen.findByText(/CoolCo: the changes are saved\./)).toBeTruthy();
    expect(posts().map((p) => p.body)).toEqual([{}, { confirmDuplicateGstin: true }]);
  });

  it.each([
    [new PysError(409, 'CONFLICT', 'These details changed after the request was sent. Reject it and ask the seller to send a new one.'), 'These details changed after the request was sent. Reject it and ask the seller to send a new one.'],
    [new PysError(409, 'CONFLICT', 'This request was already decided.'), 'This request was already decided.'],
    [new PysError(409, 'RETRYABLE_CONFLICT', 'The seller was changed by someone else. Reload and try again.'), 'The seller was changed by someone else. Reload and try again.'],
    [new PysError(409, 'CONFLICT', 'something PYS never says'), 'This request changed. Reload and try again.'],
    [new PysError(404, 'NOT_FOUND', 'Change request not found'), 'This request is no longer there. Reload the list.'],
  ])('a conflict (%o) keeps the request and offers Reload', async (refusal, sentence) => {
    write = () => {
      throw refusal;
    };
    pys();
    await show();
    click('Apply');
    click('Yes, apply');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(sentence);
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(card()).toBeTruthy();
    // "Already decided" may be our own lost answer: the shop and the sellers are refreshed.
    expect(revalidatePath.mock.calls.length > 0).toBe(sentence === 'This request was already decided.');
    expect(updateTag.mock.calls.length > 0).toBe(sentence === 'This request was already decided.');
    // act(): the reload is a transition; without it jsdom can leave it unflushed under load.
    await act(async () => click('Reload'));
    expect(router.refresh).toHaveBeenCalled();
    expect(await screen.findByText('The list was reloaded.')).toBeTruthy();
  });

  it('a second Reload takes the focus to the sentence again', async () => {
    write = () => {
      throw new PysError(409, 'CONFLICT', 'something PYS never says');
    };
    pys();
    await show();
    for (let turn = 0; turn < 2; turn++) {
      click('Apply');
      click('Yes, apply');
      await screen.findByRole('button', { name: 'Reload' });
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('alert')));
      await act(async () => click('Reload'));
      const said = await screen.findByText('The list was reloaded.');
      await waitFor(() => expect(document.activeElement).toBe(said));
    }
  });

  it('never shows PYS wording for a field it does not know', async () => {
    write = () => {
      throw new AdminValidationError({ internalThing: 'column internal_thing violates a rule', phone: 'raw phone text' });
    };
    pys();
    await show();
    click('Apply');
    click('Yes, apply');
    const alert = await within(card()).findByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Phone is required']);
    expect(alert.textContent).not.toMatch(/internal|raw phone/);
  });

  it('says it could not be saved when only unknown fields are named', async () => {
    write = () => {
      throw new AdminValidationError({ internalThing: 'column internal_thing violates a rule' });
    };
    pys();
    await show();
    click('Apply');
    click('Yes, apply');
    expect((await screen.findByRole('alert')).textContent).toBe(SELLER_MESSAGES.notSaved);
  });

  it.each([
    [new PysError(409, 'CONFLICT', 'This request was already decided.'), 'This request was already decided.'],
    [new TypeError('fetch failed'), SELLER_MESSAGES.unreachable],
  ])('still says what happened when the refreshed list no longer has the request (%o)', async (refusal, sentence) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    write = () => {
      throw refusal;
    };
    pys();
    const view = await show();
    click('Apply');
    click('Yes, apply');
    await screen.findByRole('alert');
    pys([]);
    view.rerender((await ChangeRequestsScreen({ searchParams: Promise.resolve({}) })) as ReactElement);
    const said = await screen.findByText(`CoolCo: ${sentence}`);
    await waitFor(() => expect(document.activeElement).toBe(said));
  });

  it('shows what is missing at the request, readably, when PYS names the bare field', async () => {
    write = () => {
      throw new AdminValidationError({ agreementAcceptedOn: 'Agreement date is required (and cannot be in the future)', grievanceContact: 'Grievance officer phone or email is required' });
    };
    pys();
    await show();
    click('Apply');
    click('Yes, apply');
    const alert = await within(card()).findByRole('alert');
    expect(alert.textContent).toContain('An active vendor must keep its required details');
    expect(alert.textContent).toContain('Agreement date is required (and cannot be in the future)');
    expect(alert.textContent).toContain('Grievance officer phone or email is required');
    expect(alert.textContent).not.toContain('agreementAcceptedOn');
    expect(screen.getByRole('link', { name: 'Open the vendor’s page' }).getAttribute('href')).toBe('/admin/sellers/22222222-2222-4222-8222-222222222222');
  });

  it.each([
    [new AdminAuthError(), '/admin/login?expired=1&next=%2Fadmin%2Fsellers%2Fchanges'],
    [new AdminForbiddenError(), '/admin/no-access'],
  ])('%o sends the person on', async (refusal, href) => {
    write = () => {
      throw refusal;
    };
    window.history.replaceState({}, '', '/admin/sellers/changes');
    pys();
    await show();
    click('Apply');
    click('Yes, apply');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(href));
  });
});

describe('the actions', () => {
  it('refuse an id that is not one, and an empty or long reason, without calling PYS', async () => {
    expect((await applyChangeRequestAction('../sellers')).conflict).toBe(true);
    expect((await rejectChangeRequestAction('x', 'why')).conflict).toBe(true);
    expect((await rejectChangeRequestAction(ID, '   ')).fields?.reason).toBeTruthy();
    expect((await rejectChangeRequestAction(ID, 'x'.repeat(501))).fields?.reason).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('refresh the shop and the vendors when an apply may have been saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const refusal of [new TypeError('fetch failed'), new PysError(500, 'INTERNAL_SERVER_ERROR', 'x'), new PysError(409, 'CONFLICT', 'This request was already decided.')]) {
      updateTag.mockClear();
      revalidatePath.mockClear();
      adminRequest.mockRejectedValue(refusal);
      await applyChangeRequestAction(ID);
      expect(updateTag).toHaveBeenCalledWith('products');
      expect(revalidatePath).toHaveBeenCalledWith('/admin/sellers', 'layout');
    }
  });

  it('refresh nothing on other refusals, or when a reject fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const refusal of [new PysError(404, 'NOT_FOUND', 'x'), new PysError(409, 'DUPLICATE_GSTIN', 'x'), new AdminValidationError({ phone: 'x' }), new AdminForbiddenError()]) {
      adminRequest.mockRejectedValue(refusal);
      await applyChangeRequestAction(ID);
    }
    adminRequest.mockRejectedValue(new TypeError('fetch failed'));
    await rejectChangeRequestAction(ID, 'why');
    expect(updateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('log status and code only', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    adminRequest.mockRejectedValue(new PysError(500, 'INTERNAL_SERVER_ERROR', 'phone +91 90000 00000 of CoolCo'));
    await rejectChangeRequestAction(ID, 'secret reason');
    expect(JSON.stringify(log.mock.calls)).toContain('500');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/90000|CoolCo|secret/);
  });
});
