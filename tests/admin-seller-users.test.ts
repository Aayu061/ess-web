// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Suspense, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';

// The real server actions run; only PYS (adminRequest), Next's cache/navigation calls are faked.
const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
}));
const revalidatePath = vi.fn();
const updateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => revalidatePath(p), updateTag: (t: string) => updateTag(t) }));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router, unstable_rethrow: () => undefined }));

import { PysError } from '@/lib/pys/client';
import { AdminAuthError } from '@/lib/admin/pys-admin';
import { canInviteSellerUser, sellerUserStateLabel, type SellerUserView } from '@/lib/admin/sellers';
import { inviteSellerUser, reissueSellerAccess, revokeSellerUser } from '@/app/admin/actions/seller-users';
import * as sellerUsersModule from '@/app/admin/(panel)/sellers/[id]/seller-users';
import AdminSellerPage from '@/app/admin/(panel)/sellers/[id]/page';

const { SellerUsers, SellerUserLinkProvider } = sellerUsersModule;

const SELLER = '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11';
const U1 = '11111111-1111-4111-8111-111111111111';
const LINK = 'https://shop.example/seller/welcome#token_hash=SECRET123&type=recovery';

function user(over: Partial<SellerUserView> = {}): SellerUserView {
  return {
    id: U1,
    profileId: '22222222-2222-4222-8222-222222222222',
    name: 'Meera Shah',
    email: 'meera@acme.example',
    role: 'OWNER',
    grantedAt: '2026-12-16T10:00:00Z',
    revokedAt: null,
    mustChangePassword: false,
    accessExpiresAt: null,
    state: 'ACTIVE',
    ...over,
  };
}
const ui = (users: SellerUserView[], canInvite = true) => render(createElement(SellerUsers, { sellerId: SELLER, users, canInvite }));
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  adminRequest.mockReset();
  revalidatePath.mockClear();
  updateTag.mockClear();
  router.refresh.mockClear();
  router.replace.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('user states', () => {
  it('labels every state with the exact words', () => {
    expect(sellerUserStateLabel('ACTIVE')).toBe('Active');
    expect(sellerUserStateLabel('INVITED')).toBe('Invited, waiting for first sign-in');
    expect(sellerUserStateLabel('NOT_DELIVERED')).toBe('Invitation not delivered: press Reissue access');
    expect(sellerUserStateLabel('EXPIRED')).toBe('Link expired: press Reissue access');
  });

  it('shows each state label and hides REVOKED users until asked', () => {
    ui([
      user({ id: 'a', name: 'A One', state: 'ACTIVE' }),
      user({ id: 'b', name: 'B Two', state: 'INVITED' }),
      user({ id: 'c', name: 'C Three', state: 'NOT_DELIVERED' }),
      user({ id: 'd', name: 'D Four', state: 'EXPIRED' }),
      user({ id: 'e', name: 'E Five', state: 'REVOKED' }),
    ]);
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Invited, waiting for first sign-in')).toBeTruthy();
    expect(screen.getByText('Invitation not delivered: press Reissue access')).toBeTruthy();
    expect(screen.getByText('Link expired: press Reissue access')).toBeTruthy();
    expect(screen.queryByText('E Five')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Show removed users/));
    expect(screen.getByText('E Five')).toBeTruthy();
  });
});

describe('who sees the invite form', () => {
  const active = { status: 'ACTIVE' as const };
  it('ESS Admin, ACTIVE seller, fewer than 3 active users', () => {
    expect(canInviteSellerUser(active, ['ESS_ADMIN'], [user(), user({ state: 'INVITED' })])).toBe(true);
    // removed users do not count
    expect(canInviteSellerUser(active, ['ESS_ADMIN'], [user(), user(), user({ state: 'REVOKED' }), user({ state: 'REVOKED' })])).toBe(true);
  });
  it('not for staff, not for a seller that is not ACTIVE, not at 3 users', () => {
    expect(canInviteSellerUser(active, ['ESS_STAFF'], [])).toBe(false);
    expect(canInviteSellerUser({ status: 'PENDING_REVIEW' }, ['ESS_ADMIN'], [])).toBe(false);
    expect(canInviteSellerUser({ status: 'SUSPENDED' }, ['ESS_ADMIN'], [])).toBe(false);
    expect(canInviteSellerUser(active, ['ESS_ADMIN'], [user(), user(), user()])).toBe(false);
  });
  it('the form is rendered only when canInvite', () => {
    ui([user()], false);
    expect(screen.queryByRole('form', { name: 'Invite a user' })).toBeNull();
    cleanup();
    ui([user()], true);
    expect(screen.getByRole('form', { name: 'Invite a user' })).toBeTruthy();
  });
});

describe('invite', () => {
  it('sends the form, shows the link once with a Copy button and the exact note, shows the stored role', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    // The stored role (MEMBER) differs from the typed one (OWNER): a retried half-finished invite keeps it.
    adminRequest.mockResolvedValue({ user: user({ role: 'MEMBER', state: 'INVITED' }), setPasswordLink: LINK, expiresAt: '2026-12-18T10:00:00Z' });
    ui([]);
    type('Full name', ' Meera Shah ');
    type('Email', 'Meera@Acme.example');
    type('Role', 'OWNER');
    fireEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    const region = await screen.findByRole('region', { name: 'One-time link' });
    expect(adminRequest).toHaveBeenCalledWith('POST', `/sellers/${SELLER}/users`, { email: 'meera@acme.example', fullName: 'Meera Shah', role: 'OWNER' });
    expect(within(region).getByText('Send this link to the seller by WhatsApp. It works once and expires in 24 hours. It will not be shown again.')).toBeTruthy();
    expect(within(region).getByText(/\(Member\)/)).toBeTruthy();
    expect((within(region).getByLabelText('One-time link') as HTMLInputElement).value).toBe(LINK);
    fireEvent.click(within(region).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
    expect(await screen.findByText('Copied.')).toBeTruthy();
    // The link stays out of the URL, storage, revalidated paths and the router.
    expect(window.location.href).not.toContain('SECRET123');
    expect(JSON.stringify(localStorage)).not.toContain('SECRET123');
    expect(JSON.stringify(sessionStorage)).not.toContain('SECRET123');
    expect(document.cookie).not.toContain('SECRET123');
    expect(JSON.stringify([revalidatePath.mock.calls, updateTag.mock.calls, router.push.mock.calls, router.replace.mock.calls])).not.toContain('SECRET123');
    expect(router.refresh).toHaveBeenCalled();
    // Done clears it.
    fireEvent.click(within(region).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'One-time link' })).toBeNull();
  });

  it('checks the form before asking PYS', async () => {
    ui([]);
    type('Email', 'nope');
    fireEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.getByText('Enter the full name (2 to 120 characters).')).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('shows the PYS 409 sentence as given', async () => {
    adminRequest.mockRejectedValue(new PysError(409, 'CONFLICT', 'This email belongs to PYS or ESS staff and cannot be a seller user.'));
    ui([]);
    type('Full name', 'Meera Shah');
    type('Email', 'staff@ess.example');
    fireEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This email belongs to PYS or ESS staff and cannot be a seller user.');
    expect(screen.queryByRole('region', { name: 'One-time link' })).toBeNull();
  });
});

describe('reissue and revoke', () => {
  it('reissue asks first (the password and sessions stop working), then shows the new link with the focus on it', async () => {
    adminRequest.mockResolvedValue({ user: user({ state: 'INVITED' }), setPasswordLink: LINK, expiresAt: '2026-12-18T10:00:00Z' });
    ui([user({ state: 'NOT_DELIVERED' })]);
    fireEvent.click(screen.getByRole('button', { name: /Reissue access for Meera Shah/ }));
    const confirm = screen.getByRole('group', { name: 'Confirm: reissue access' });
    expect(within(confirm).getByText('Make a new link for this user? Their current password and sessions stop working.')).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: 'Confirm: reissue access' })).toBeNull();
    expect(adminRequest).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Reissue access for Meera Shah/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, make a new link' }));
    const region = await screen.findByRole('region', { name: 'One-time link' });
    expect(adminRequest).toHaveBeenCalledWith('POST', `/sellers/${SELLER}/users/${U1}/reissue`, undefined);
    await waitFor(() => expect(document.activeElement).toBe(within(region).getByLabelText('One-time link')));
    expect(screen.queryByRole('group', { name: 'Confirm: reissue access' })).toBeNull();
  });

  it('the Remove and Reissue buttons are plain buttons (no aria-pressed)', () => {
    ui([user()]);
    fireEvent.click(screen.getByRole('button', { name: /Remove access for Meera Shah/ }));
    for (const b of screen.getAllByRole('button')) expect(b.hasAttribute('aria-pressed')).toBe(false);
  });

  it('a list that fails to load on the refresh keeps the link on screen and says so (T5-1)', async () => {
    adminRequest.mockResolvedValue({ user: user({ state: 'INVITED' }), setPasswordLink: LINK, expiresAt: '2026-12-18T10:00:00Z' });
    const view = ui([user({ state: 'NOT_DELIVERED' })]);
    fireEvent.click(screen.getByRole('button', { name: /Reissue access for Meera Shah/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, make a new link' }));
    await screen.findByRole('region', { name: 'One-time link' });
    // The page re-renders after router.refresh(); this time the list could not be read.
    view.rerender(createElement(SellerUsers, { sellerId: SELLER, users: [], canInvite: false, loadFailed: true }));
    expect((within(screen.getByRole('region', { name: 'One-time link' })).getByLabelText('One-time link') as HTMLInputElement).value).toBe(LINK);
    expect(screen.getByText("We couldn't load this seller's users. Reload the page to try again.")).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Invite a user' })).toBeNull();
  });

  it('revoke asks first and sends nothing until confirmed', async () => {
    adminRequest.mockResolvedValue({ user: user({ state: 'REVOKED' }) });
    ui([user()]);
    fireEvent.click(screen.getByRole('button', { name: /Remove access for Meera Shah/ }));
    expect(screen.getByText("Remove this user's access? They are signed out at once.")).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText("Remove this user's access? They are signed out at once.")).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Remove access for Meera Shah/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove access' }));
    await screen.findByText('Meera Shah was removed.');
    expect(adminRequest).toHaveBeenCalledWith('DELETE', `/sellers/${SELLER}/users/${U1}`, undefined);
  });
});

describe('F-1: the one-time link stays on screen until Done', () => {
  // The page re-renders the Seller users section after router.refresh(). On the first invite the list goes from
  // "No users yet" to one row, and the section can be swapped out and mounted again (a new key here). The link holder
  // sits above it, outside the page's <Suspense>, as on the page (checked by the next test).
  const section = (key: string, users: SellerUserView[]) =>
    createElement(SellerUserLinkProvider, null, createElement(SellerUsers, { key, sellerId: SELLER, users, canInvite: true }));

  it('first invite: the section is mounted again by the refresh, the link stays, and goes only after Done', async () => {
    adminRequest.mockResolvedValue({ user: user({ state: 'INVITED' }), setPasswordLink: LINK, expiresAt: '2026-12-18T10:00:00Z' });
    const view = render(section('empty', []));
    expect(screen.getByText('No users yet.')).toBeTruthy();
    type('Full name', 'Meera Shah');
    type('Email', 'meera@acme.example');
    fireEvent.click(screen.getByRole('button', { name: 'Invite user' }));
    await screen.findByRole('region', { name: 'One-time link' });
    expect(router.refresh).toHaveBeenCalled();

    // The refresh answer: one row now, and the section is a new instance.
    view.rerender(section('one-row', [user({ state: 'INVITED' })]));
    expect(screen.getByText('Meera Shah')).toBeTruthy();
    const region = screen.getByRole('region', { name: 'One-time link' });
    expect((within(region).getByLabelText('One-time link') as HTMLInputElement).value).toBe(LINK);
    // The link took the focus once, when it was made; a section shown again does not pull the focus back.
    expect(document.activeElement).not.toBe(within(region).getByLabelText('One-time link'));

    // Another refresh (for example a second one) still keeps it.
    view.rerender(section('one-row-again', [user({ state: 'INVITED' })]));
    expect(screen.getByRole('region', { name: 'One-time link' })).toBeTruthy();

    fireEvent.click(within(screen.getByRole('region', { name: 'One-time link' })).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'One-time link' })).toBeNull();
    view.rerender(section('after-done', [user({ state: 'INVITED' })]));
    expect(screen.queryByRole('region', { name: 'One-time link' })).toBeNull();
  });

  it('the seller page holds the link above the part that loads and refreshes (outside its <Suspense>)', () => {
    const tree = AdminSellerPage({ params: Promise.resolve({ id: SELLER }), searchParams: Promise.resolve({}) }) as ReactElement;
    // Walk the page's element tree and record the element types above the <Suspense> boundary.
    const above: unknown[][] = [];
    const walk = (node: ReactNode, path: unknown[]) => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n, path));
      if (!isValidElement(node)) return;
      if (node.type === Suspense) above.push(path);
      walk((node.props as { children?: ReactNode }).children, [...path, node.type]);
    };
    walk(tree, []);
    expect(above).toHaveLength(1);
    expect(above[0]).toContain(SellerUserLinkProvider);
  });
});

describe('server actions', () => {
  it('refuse bad ids before calling PYS', async () => {
    expect((await inviteSellerUser('x', { email: 'a@b.co', fullName: 'Ab', role: 'OWNER' })).notFound).toBe(true);
    expect((await reissueSellerAccess(SELLER, 'x')).notFound).toBe(true);
    expect((await revokeSellerUser('x', U1)).notFound).toBe(true);
    expect(adminRequest).not.toHaveBeenCalled();
  });
  it('turn an ended session into a flag', async () => {
    adminRequest.mockRejectedValue(new AdminAuthError());
    expect((await revokeSellerUser(SELLER, U1)).authError).toBe(true);
  });
  it('never revalidate or cache anything', async () => {
    adminRequest.mockResolvedValue({ user: user(), setPasswordLink: LINK, expiresAt: 'x' });
    await inviteSellerUser(SELLER, { email: 'a@b.co', fullName: 'Ab', role: 'OWNER' });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(updateTag).not.toHaveBeenCalled();
  });
  it('the action file has no console call and no revalidate', () => {
    const src = readFileSync('src/app/admin/actions/seller-users.ts', 'utf8');
    expect(src).not.toMatch(/console\./);
    expect(src).not.toMatch(/revalidate|updateTag|cookies\(|redirect\(/);
  });
});
