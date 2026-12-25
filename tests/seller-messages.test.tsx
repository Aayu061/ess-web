// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';

// ---- Fakes: the seller PYS client (real error classes), the two message actions, the router ----

let answer: (path: string) => unknown = () => undefined;
const calls: string[] = [];
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (_method: string, path: string) => {
    calls.push(path);
    const out = answer(path);
    if (out instanceof Error) throw out;
    return out;
  },
}));
type State = Record<string, unknown>;
const markMessagesRead = vi.fn<(ids: string[]) => Promise<State>>();
const markMessageRead = vi.fn<(id: string) => Promise<State>>();
vi.mock('@/app/seller/actions/messages', () => ({
  markMessagesRead: (ids: string[]) => markMessagesRead(ids),
  markMessageRead: (id: string) => markMessageRead(id),
}));
class Redirected extends Error {}
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));

import { PysError } from '@/lib/pys/client';
import MessagesPage from '@/app/seller/(panel)/messages/page';
import SellerHomePage from '@/app/seller/(panel)/page';
import { UnreadBadge } from '@/components/seller/unread-badge';

const page = { replace: vi.fn(), reload: vi.fn() };
const me = (status = 'ACTIVE') => ({ name: 'Owner', email: 'o@example.com', role: 'OWNER', seller: { id: 's', code: 'COOLCO', name: 'CoolCo', status }, mustChangePassword: false });
const REV = 'a1c2e3f4-0b1d-4e2f-8a3b-4c5d6e7f8091';
const msg = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  kind: 'ENQUIRY_ASSIGNED',
  subject: `WEB-2026-${n}`,
  note: null,
  revisionId: null,
  at: '2026-12-20T09:45:00Z',
  read: false,
  ...extra,
});
const pys = (opts: { status?: string; messages?: unknown[]; hasMore?: boolean; overview?: unknown } = {}) => {
  answer = (path) => {
    if (path === '/me') return me(opts.status);
    if (path === '/overview') return opts.overview;
    return { messages: opts.messages ?? [], page: 1, hasMore: opts.hasMore ?? false };
  };
};
const show = async (search: Record<string, string> = {}) => render((await MessagesPage({ searchParams: Promise.resolve(search) })) as ReactElement);
const showHome = async () => render((await SellerHomePage()) as ReactElement);

beforeEach(() => {
  calls.length = 0;
  markMessagesRead.mockReset().mockResolvedValue({ ok: true });
  markMessageRead.mockReset().mockResolvedValue({ ok: true });
  router.refresh.mockReset();
  page.replace.mockClear();
  vi.stubGlobal('location', page);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the messages page', () => {
  it.each([
    [msg(1, { kind: 'LISTING_APPROVED', subject: 'Blue AC', revisionId: REV }), 'ESS approved your listing "Blue AC".', `/seller/listings/${REV}`],
    [msg(1, { kind: 'LISTING_REJECTED', subject: 'Blue AC', note: 'Photo is blurred', revisionId: REV }), 'Your listing "Blue AC" was not approved. Reason: Photo is blurred', `/seller/listings/${REV}`],
    [msg(1, { kind: 'ENQUIRY_ASSIGNED', subject: 'WEB-1' }), 'New enquiry WEB-1. Open it and send your price.', '/seller/enquiries'],
    [msg(1, { kind: 'ENQUIRY_OVERDUE', subject: 'WEB-1' }), 'Enquiry WEB-1 is still waiting for your price.', '/seller/enquiries'],
    [msg(1, { kind: 'SELLER_SUSPENDED', subject: null }), 'ESS suspended your seller account. Call ESS.', null],
    [msg(1, { kind: 'SELLER_REACTIVATED', subject: null }), 'Your seller account is active again.', null],
    [msg(1, { kind: 'CHANGE_REQUEST_DECIDED', subject: 'APPLIED' }), 'ESS changed your company details as you asked.', '/seller/company'],
    [msg(1, { kind: 'CHANGE_REQUEST_DECIDED', subject: 'REJECTED', note: 'Send the GST papers' }), 'ESS did not change your company details. Reason: Send the GST papers', '/seller/company'],
    [msg(1, { kind: 'SOMETHING_NEW' }), 'You have a new message from ESS.', null],
  ])('says %o as "%s"', async (message, sentence, href) => {
    pys({ messages: [message] });
    await show();
    const item = within(within(screen.getByRole('list', { name: 'Messages' })).getByRole('listitem'));
    expect(item.getByText(sentence)).toBeTruthy();
    const link = item.queryByRole('link');
    expect(link?.getAttribute('href') ?? null).toBe(href);
  });

  it('shows markup and web addresses in a subject or note as plain text', async () => {
    pys({ messages: [msg(1, { kind: 'LISTING_REJECTED', subject: '<b>Bold</b>', note: 'see https://evil.example/x', revisionId: REV })] });
    const { container } = await show();
    expect(screen.getByText('Your listing "<b>Bold</b>" was not approved. Reason: see https://evil.example/x')).toBeTruthy();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('a[href*="evil"]')).toBeNull();
  });

  it('says "New" on unread messages only', async () => {
    pys({ messages: [msg(1), msg(2, { read: true })] });
    await show();
    const items = within(screen.getByRole('list', { name: 'Messages' })).getAllByRole('listitem');
    expect(within(items[0]).getByText('New')).toBeTruthy();
    expect(within(items[1]).queryByText('New')).toBeNull();
    expect(within(items[1]).queryByRole('button')).toBeNull();
  });

  it('marks exactly the unread messages shown', async () => {
    pys({ messages: [msg(1), msg(2, { read: true }), msg(3)] });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Mark this page as read' }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(markMessagesRead).toHaveBeenCalledWith([msg(1).id, msg(3).id]);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Marked as read.');
    await waitFor(() => expect(document.activeElement).toBe(status));
  });

  it('marks one message as read', async () => {
    pys({ messages: [msg(1), msg(3)] });
    await show();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as read' })[1]);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(markMessageRead).toHaveBeenCalledWith(msg(3).id);
    expect(markMessagesRead).not.toHaveBeenCalled();
  });

  it('has no mark button when everything is read', async () => {
    pys({ messages: [msg(1, { read: true })] });
    await show();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says a refusal, and sends an ended session to sign in with a full load', async () => {
    markMessagesRead.mockResolvedValueOnce({ error: 'Something went wrong.' }).mockResolvedValueOnce({ authError: true, error: 'Please sign in again.' });
    pys({ messages: [msg(1)] });
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Mark this page as read' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Mark this page as read' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Mark this page as read' }));
    await waitFor(() => expect(page.replace).toHaveBeenCalledWith('/seller/login?expired=1'));
  });

  it('has its own empty text', async () => {
    pys();
    await show();
    expect(screen.getByText('You have no messages yet.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each(['SUSPENDED', 'PENDING_REVIEW'])('a %s seller reads the messages but has no button', async (status) => {
    pys({ status, messages: [msg(1)] });
    await show();
    expect(screen.getByText('New enquiry WEB-2026-1. Open it and send your price.')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toContain('You can read this page, but you cannot change anything.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('pages with full loads', async () => {
    pys({ messages: [msg(1)], hasMore: true });
    await show({ page: '2' });
    expect(calls).toContain('/notifications?page=2');
    const pager = within(screen.getByRole('navigation', { name: 'Message pages' }));
    expect(pager.getByRole('link', { name: 'Previous' }).getAttribute('href')).toBe('/seller/messages');
    expect(pager.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/seller/messages?page=3');
  });
});

describe('the unread badge', () => {
  const badge = async () => render(<a href="/seller/messages">Messages{await UnreadBadge()}</a>);

  it.each([
    [1, '1', '1 unread message'],
    [3, '3', '3 unread messages'],
    [100, '99+', '99+ unread messages'],
  ])('%i unread shows %s and says "%s"', async (unread, shown, said) => {
    pys({ overview: { unread } });
    await badge();
    expect(screen.getByText(shown).getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText(said).className).toContain('sr-only');
  });

  it.each([[{ unread: 0 }], [{ enquiries: { waiting: 1, overdue: 0, escalated: 0 } }], [null], [new PysError(500, 'X', 'x')]])('shows nothing for %o', async (overview) => {
    pys({ overview });
    const { container } = await badge();
    expect(container.textContent).toBe('Messages');
  });

  it('lets a redirect pass through', async () => {
    pys({ overview: new Redirected('/seller/login') });
    await expect(UnreadBadge()).rejects.toBeInstanceOf(Redirected);
  });
});

describe('the home page', () => {
  const overview = { enquiries: { waiting: 2, overdue: 0, escalated: 0 }, listings: { live: 1, waiting: 2, drafts: 1 }, unread: 3 };

  it('shows the listing counts, the waiting enquiries and the unread messages', async () => {
    pys({ overview });
    await showHome();
    expect(screen.getByText('Your listings: 1 live, 2 waiting for review, 1 draft')).toBeTruthy();
    expect(screen.getByRole('link', { name: '2 enquiries are waiting for your price' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '3 unread messages' }).getAttribute('href')).toBe('/seller/messages');
  });

  it.each([
    [{ listings: overview.listings }, /Your listings/],
    [{ enquiries: overview.enquiries }, /waiting for your price/],
    [{ unread: 0 }, /No unread messages/],
  ])('shows only what PYS sends: %o', async (only, text) => {
    pys({ overview: only });
    const { container } = await showHome();
    expect(screen.getByText(text)).toBeTruthy();
    const lines = [/Your listings/, /waiting for your price/, /unread message/].filter((r) => r.test(container.textContent ?? ''));
    expect(lines).toHaveLength(1);
  });

  it('for a suspended seller: the notice, the counts and links to what can still be read', async () => {
    pys({ status: 'SUSPENDED', overview });
    const { container } = await showHome();
    expect(screen.getByRole('alert').textContent).toBe('Your seller account is suspended.');
    expect(container.textContent).toContain('Your listings: 1 live, 2 waiting for review, 1 draft');
    expect(container.textContent).toContain('2 enquiries are waiting for your price');
    expect(container.textContent).toContain('3 unread messages');
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/seller/messages', '/seller/activity', '/seller/company']);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
