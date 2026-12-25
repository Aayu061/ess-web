// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';

// The page and the real action run against a fake PYS client.
let answer: (method: string, path: string, body?: unknown) => unknown = () => undefined;
const sent: Array<{ path: string; body: unknown }> = [];
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (method: string, path: string, body?: unknown) => {
    if (method === 'POST') sent.push({ path, body });
    const out = answer(method, path, body);
    if (out instanceof Error) throw out;
    return out;
  },
}));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));

import { sendChangeRequest } from '@/app/seller/actions/company';
import CompanyPage from '@/app/seller/(panel)/company/page';
import { PysError } from '@/lib/pys/client';
import { conflictText } from '@/lib/seller/messages';
import { SellerAuthError, SellerForbiddenError, SellerValidationError } from '@/lib/seller/pys-seller';

const company = {
  legalName: 'CoolCo Appliances Private Limited',
  tradeName: 'CoolCo',
  gstin: '27AAPFU0939F3ZT',
  address: '4 Industrial Estate\nThane',
  phone: '+91 98200 11122',
  email: 'orders@coolco.example',
  grievanceOfficerName: 'CoolCo Support',
  grievanceOfficerEmail: 'grievance@coolco.example',
  grievanceOfficerPhone: null,
  returnPolicy: '7 days.',
};
const me = (role: string, status: string) => ({ name: 'Owner', email: 'o@example.com', role, seller: { id: 's', code: 'COOLCO', name: 'CoolCo', status }, mustChangePassword: false });
const pending = { id: 'r1', status: 'PENDING', changes: [{ field: 'phone', from: '+91 98200 11122', to: '+91 90000 00000' }], at: '2026-12-20T09:45:00Z', decidedAt: null, reason: null };
let post: unknown;
const pys = (opts: { role?: string; status?: string; pending?: unknown; canRequest?: boolean } = {}) => {
  const role = opts.role ?? 'OWNER';
  const status = opts.status ?? 'ACTIVE';
  answer = (method, path) => {
    if (method === 'POST') return post;
    if (path === '/me') return me(role, status);
    return { company, canRequest: opts.canRequest ?? (role === 'OWNER' && status === 'ACTIVE' && !opts.pending), pending: opts.pending ?? null };
  };
};
const show = async () => render((await CompanyPage()) as ReactElement);
const box = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: RegExp, value: string) => fireEvent.change(box(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const page = { replace: vi.fn(), reload: vi.fn() };

beforeEach(() => {
  sent.length = 0;
  post = { request: pending };
  router.refresh.mockReset();
  page.replace.mockClear();
  vi.stubGlobal('location', page);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the company page', () => {
  it('a member sees the details and who may ask for changes', async () => {
    pys({ role: 'MEMBER' });
    await show();
    expect(screen.getByText('CoolCo Appliances Private Limited')).toBeTruthy();
    expect(screen.getByText('Not set')).toBeTruthy();
    expect(screen.getByText('Only the owner login can ask for changes.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each(['SUSPENDED', 'REJECTED'])('a %s owner sees the details and no form', async (status) => {
    pys({ status, canRequest: true });
    await show();
    expect(screen.getByText('CoolCo Appliances Private Limited')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toContain('You can read this page, but you cannot change anything.');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('an open request replaces the form and shows old and new', async () => {
    pys({ pending });
    await show();
    expect(screen.getByRole('heading', { name: 'Waiting for ESS' })).toBeTruthy();
    expect(screen.getByText('+91 90000 00000')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('the owner edits, sees old and new, confirms, and only the changed fields are sent', async () => {
    pys();
    await show();
    type(/^Phone/, '+91 90000 00000');
    type(/Return policy/, '10 days.\r\nUnused.');
    click('Review changes');
    const group = screen.getByRole('group', { name: 'Send these changes to ESS?' });
    expect(group.textContent).toContain('+91 98200 11122');
    expect(group.textContent).toContain('+91 90000 00000');
    expect(group.textContent).toContain('→');
    expect(sent).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Yes, send to ESS' })));
    click('Yes, send to ESS');
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(sent).toEqual([{ path: '/change-requests', body: { changes: { phone: '+91 90000 00000', returnPolicy: '10 days.\nUnused.' } } }]);
    expect(screen.getByRole('status').textContent).toBe('Your request is sent to ESS.');
  });

  it('keeps what was typed after "No, go back"', async () => {
    pys();
    await show();
    type(/^Phone/, '1');
    click('Review changes');
    click('No, go back');
    expect(box(/^Phone/).value).toBe('1');
  });

  it('does not send when nothing is different', async () => {
    pys();
    await show();
    type(/^GSTIN/, '27aapfu0939f3zt');
    click('Review changes');
    expect(screen.getByRole('alert').textContent).toBe('Change at least one detail.');
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('clearing a detail sends it empty', async () => {
    pys();
    await show();
    type(/Trade name/, '');
    click('Review changes');
    click('Yes, send to ESS');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ changes: { tradeName: '' } });
  });

  it.each([/Legal name/, /^GSTIN/, /^Address/])('changing %s says ESS will check again', async (label) => {
    pys();
    await show();
    expect(screen.queryByText('ESS will check these details again.')).toBeNull();
    type(label, 'Something else');
    expect(screen.getByText('ESS will check these details again.')).toBeTruthy();
    click('Review changes');
    expect(screen.getByText('ESS will check these details again.')).toBeTruthy();
  });

  it('another change does not say it', async () => {
    pys();
    await show();
    type(/^Phone/, '1');
    expect(screen.queryByText('ESS will check these details again.')).toBeNull();
  });

  it('puts each 422 on its field', async () => {
    post = new SellerValidationError({ 'changes.grievanceOfficerPhone': 'Grievance officer phone or email is required', 'changes.gstin': 'Enter a valid 15-character GSTIN with a real state code' });
    pys();
    await show();
    type(/^GSTIN/, '99XXXXX0000X0XX');
    type(/Grievance email/, '');
    click('Review changes');
    click('Yes, send to ESS');
    await waitFor(() => expect(box(/Grievance phone/).getAttribute('aria-invalid')).toBe('true'));
    const describedBy = (el: HTMLElement) => (el.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' ');
    expect(describedBy(box(/Grievance phone/))).toContain('Grievance officer phone or email is required');
    expect(describedBy(box(/^GSTIN/))).toContain('Enter a valid 15-character GSTIN.');
    expect(box(/^Phone/).getAttribute('aria-invalid')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(box(/^GSTIN/)));
  });

  it('a request already waiting is said, with Reload', async () => {
    post = new PysError(409, 'CONFLICT', conflictText('CONFLICT', 'You already have a request waiting for ESS.'));
    pys();
    await show();
    type(/^Phone/, '1');
    click('Review changes');
    click('Yes, send to ESS');
    expect((await screen.findByRole('alert')).textContent).toBe('You already have a request waiting for ESS.');
    click('Reload');
    expect(router.refresh).toHaveBeenCalled();
  });

  it('after a 409 and Reload, the fresh details are the starting point and only later edits are sent', async () => {
    post = new PysError(409, 'CONFLICT', conflictText('CONFLICT', 'You already have a request waiting for ESS.'));
    pys();
    const view = await show();
    type(/^Phone/, '+91 90000 00000');
    click('Review changes');
    click('Yes, send to ESS');
    await screen.findByRole('alert');
    click('Reload');
    // ESS changed the details meanwhile: the page is loaded again with them.
    pys();
    const fresh = { ...company, tradeName: 'CoolCo India', phone: '+91 98200 33344' };
    const before = answer;
    answer = (method, path, body) => (path === '/company' ? { company: fresh, canRequest: true, pending: null } : before(method, path, body));
    view.rerender((await CompanyPage()) as ReactElement);
    expect(box(/Trade name/).value).toBe('CoolCo India');
    expect(box(/^Phone/).value).toBe('+91 98200 33344');
    expect(screen.queryByRole('alert')).toBeNull();
    sent.length = 0;
    post = { request: pending };
    type(/Return policy/, '10 days.');
    click('Review changes');
    click('Yes, send to ESS');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ changes: { returnPolicy: '10 days.' } });
  });

  it('after Reload, a waiting request takes the focus', async () => {
    post = new PysError(409, 'CONFLICT', conflictText('CONFLICT', 'You already have a request waiting for ESS.'));
    pys();
    const view = await show();
    type(/^Phone/, '1');
    click('Review changes');
    click('Yes, send to ESS');
    await screen.findByRole('alert');
    click('Reload');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Ask ESS for a change' }));
    pys({ pending });
    view.rerender((await CompanyPage()) as ReactElement);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Waiting for ESS' })));
  });

  it('after a Reload that brought no waiting request, a later send keeps the focus on its sentence', async () => {
    post = new PysError(409, 'CONFLICT', conflictText('CONFLICT', 'You already have a request waiting for ESS.'));
    pys();
    const view = await show();
    type(/^Phone/, '1');
    click('Review changes');
    click('Yes, send to ESS');
    await screen.findByRole('alert');
    click('Reload');
    post = { request: pending };
    type(/^Phone/, '2');
    click('Review changes');
    click('Yes, send to ESS');
    const said = await screen.findByText('Your request is sent to ESS.');
    await waitFor(() => expect(document.activeElement).toBe(said));
    pys({ pending });
    view.rerender((await CompanyPage()) as ReactElement);
    await screen.findByRole('heading', { name: 'Waiting for ESS' });
    expect(document.activeElement).toBe(screen.getByText('Your request is sent to ESS.'));
  });

  it('after a read-only refusal the sentence stays, with the focus on it', async () => {
    post = new SellerForbiddenError('FORBIDDEN', 'Your seller account is suspended.');
    pys();
    const view = await show();
    type(/^Phone/, '1');
    click('Review changes');
    click('Yes, send to ESS');
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    pys({ status: 'SUSPENDED' });
    view.rerender((await CompanyPage()) as ReactElement);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('Your seller account is suspended.');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('alert')));
  });

  it('an ended session goes to sign in with a full load', async () => {
    post = new SellerAuthError();
    pys();
    await show();
    type(/^Phone/, '1');
    click('Review changes');
    click('Yes, send to ESS');
    await waitFor(() => expect(page.replace).toHaveBeenCalledWith('/seller/login?expired=1'));
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('the send action', () => {
  it('sends only known text fields, and nothing when there is none', async () => {
    pys();
    expect(await sendChangeRequest({ status: 'ACTIVE', phone: 5 } as never)).toEqual({ error: 'Change at least one detail.' });
    expect(sent).toEqual([]);
  });

  it.each([
    [new SellerValidationError({}, undefined, 'Change at least one detail.'), { error: 'Change at least one detail.' }],
    [new SellerValidationError({ changes: 'Change at least one detail.' }), { error: 'Change at least one detail.' }],
    [new SellerValidationError({}, undefined, 'echo of what was typed'), { error: 'Please check the details and try again.' }],
    [new SellerForbiddenError('OWNER_ONLY'), { error: 'Only the owner login can ask for changes.' }],
    [new SellerForbiddenError('FORBIDDEN', 'Your seller account is suspended.'), { readOnly: true, error: 'Your seller account is suspended.' }],
    [new SellerForbiddenError('PASSWORD_CHANGE_REQUIRED'), { passwordStep: true, error: 'Please set your password first.' }],
  ])('turns %o into %o', async (refusal, expected) => {
    post = refusal;
    pys();
    expect(await sendChangeRequest({ phone: '1' })).toEqual(expected);
  });
});
