// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';

// ---- Fakes: the two server actions, the router, PYS answers by path, redirect() throwing like Next ----

type State = Record<string, unknown>;
const sendPrice = vi.fn<(lineId: string, prev: State, fd: FormData) => Promise<State>>(async () => ({ ok: true }));
const closeEnquiry = vi.fn<(lineId: string, result: string, extra?: { reason?: string; note?: string }) => Promise<State>>(async () => ({ ok: true }));
const handoverAction = vi.fn<(lineId: string) => Promise<State>>(async () => ({ ok: true }));
const getHandoverText = vi.fn<(lineId: string) => Promise<State>>(async () => ({ ok: true, text: 'x' }));
const saveNote = vi.fn<(lineId: string, note: string) => Promise<State>>(async () => ({ ok: true }));
const removeCustomerAction = vi.fn<(lineId: string) => Promise<State>>(async () => ({ ok: true }));
vi.mock('@/app/admin/actions/enquiries', () => ({
  removeCustomerAction: (id: string) => removeCustomerAction(id),
  sendPrice: (...args: [string, State, FormData]) => sendPrice(...args),
  closeEnquiry: (...args: [string, string, { reason?: string; note?: string }?]) => closeEnquiry(...args),
  handoverAction: (id: string) => handoverAction(id),
  getHandoverText: (id: string) => getHandoverText(id),
  saveNote: (id: string, note: string) => saveNote(id, note),
}));

const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/enquiries',
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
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
}));
let adminPath = '/admin/enquiries';
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': adminPath }) }));

import { AdminAuthError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import type { AdminEnquiryLine } from '@/lib/admin/types';
import { EnquiryList, EnquiryRow } from '@/components/admin/enquiry-row';
import { EnquiriesScreen } from '@/components/admin/enquiries-view';
import { dueLabel } from '@/lib/admin/enquiries';

const SELLER_ESS = '11111111-1111-4111-8111-111111111111';
const SELLER_COOL = '22222222-2222-4222-8222-222222222222';
const customer = {
  name: 'Priya Shah',
  phone: '9876543210',
  email: 'priya.shah@example.com',
  area: 'Chembur',
  city: 'Mumbai',
  pincode: '400071',
  message: 'Please call after 5 pm.',
};
const line = (extra: Partial<AdminEnquiryLine> = {}): AdminEnquiryLine => ({
  lineId: 'line-1-1',
  intakeNumber: 'WEB-2026-DEV001',
  trackingCode: 'ESS-DEV1-JK',
  receivedAt: '2026-11-20T09:45:00Z',
  productId: 'TLRbwbHUxbXgBIJ9eCZM',
  productName: 'Blue Star 4.0 TR Cassette AC',
  quantity: 1,
  notes: 'Installation needed',
  status: 'QUOTE_PENDING',
  listedPrice: 98500,
  quote: null,
  quotedVia: null,
  seller: { id: SELLER_ESS, code: 'ESS', name: 'Extreme Sales Service', isFirstParty: true, status: 'ACTIVE' },
  sellerNotifiedAt: null,
  waitingSince: '2026-11-20T09:50:00Z',
  due: { handoverDueAt: null, priceDueAt: null, escalateAt: null, flag: null },
  closeReason: null,
  closeNote: null,
  customer,
  ...extra,
});
const outside = (extra: Partial<AdminEnquiryLine> = {}) =>
  line({
    lineId: 'line-3-1',
    seller: { id: SELLER_COOL, code: 'COOL', name: 'Cool Air Traders', isFirstParty: false, status: 'ACTIVE' },
    ...extra,
  });
const quoted = (extra: Partial<AdminEnquiryLine> = {}) =>
  line({
    lineId: 'line-2-1',
    intakeNumber: 'WEB-2026-DEV002',
    productName: 'Mitsubishi 1.5 TR Split AC',
    quantity: 2,
    notes: null,
    status: 'QUOTED',
    listedPrice: 50000,
    quote: { total: 40500, note: 'Includes standard installation.', at: '2026-11-20T10:00:00Z' },
    customer: { ...customer, name: 'Rahul Mehta', phone: '9820012345', email: null },
    ...extra,
  });

const priceBox = () => screen.getByLabelText(/Price per AC/);
const sendButton = () => screen.getByRole('button', { name: /Send price|Sending/ });

/** A promise the test resolves when it wants the action to finish. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  sendPrice.mockReset();
  sendPrice.mockImplementation(async () => ({ ok: true }));
  closeEnquiry.mockReset();
  closeEnquiry.mockImplementation(async () => ({ ok: true }));
  handoverAction.mockReset();
  handoverAction.mockImplementation(async () => ({ ok: true }));
  getHandoverText.mockReset();
  getHandoverText.mockImplementation(async () => ({ ok: true, text: 'x' }));
  saveNote.mockReset();
  saveNote.mockImplementation(async () => ({ ok: true }));
  removeCustomerAction.mockReset();
  removeCustomerAction.mockImplementation(async () => ({ ok: true }));
  router.replace.mockClear();
  router.refresh.mockClear();
  router.push.mockClear();
  answers.clear();
  adminRequest.mockClear();
  adminPath = '/admin/enquiries';
  window.history.replaceState({}, '', '/admin/enquiries?tab=waiting');
});
afterEach(() => {
  cleanup();
});

describe('an AC enquiry waiting for a price', () => {
  it('shows the AC, quantity, note, listed price and the customer to call', () => {
    render(<EnquiryRow line={line()} />);
    const row = screen.getByRole('article', { name: /Blue Star 4\.0 TR Cassette AC/ });
    const r = within(row);
    expect(r.getByRole('heading', { name: 'Blue Star 4.0 TR Cassette AC' })).toBeTruthy();
    expect(r.getByText('Quantity: 1')).toBeTruthy();
    expect(r.getByText('Installation needed')).toBeTruthy();
    expect(r.getByText('Listed at ₹98,500 per AC')).toBeTruthy();
    expect(r.getByText('WEB-2026-DEV001')).toBeTruthy();
    expect(r.getByText('Priya Shah')).toBeTruthy();
    expect(r.getByText('Please call after 5 pm.')).toBeTruthy();

    const call = r.getByRole('link', { name: /Call Priya Shah/ });
    expect(call.getAttribute('href')).toBe('tel:+919876543210');
    const wa = r.getByRole('link', { name: /WhatsApp Priya Shah/ });
    expect(wa.getAttribute('href')).toBe('https://wa.me/919876543210');
    expect(wa.getAttribute('target')).toBe('_blank');
    expect(wa.getAttribute('rel')).toBe('noopener noreferrer');
    expect(r.getByRole('link', { name: /priya\.shah@example\.com/ }).getAttribute('href')).toBe('mailto:priya.shah@example.com');
  });

  it('never puts the phone or email in an address of this site', () => {
    const { container } = render(<EnquiryRow line={line()} />);
    for (const el of container.querySelectorAll('a[href], form[action]')) {
      const a = el.getAttribute('href') ?? el.getAttribute('action') ?? '';
      if (/^(tel:|mailto:|https:\/\/wa\.me\/)/.test(a)) continue;
      expect(a).not.toMatch(/9876543210|priya/i);
    }
  });

  it('says when the AC has no listed price, and shows no WhatsApp link for a number that is not a mobile', () => {
    render(<EnquiryRow line={line({ listedPrice: null, customer: { ...customer, phone: '022 2525 1234' } })} />);
    expect(screen.getByText('No listed price (price on request)')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Call Priya Shah/ }).getAttribute('href')).toBe('tel:02225251234');
  });

  it('labels the note "Shown to the customer"', () => {
    render(<EnquiryRow line={line()} />);
    const note = screen.getByLabelText(/Note for the customer/);
    expect(note.getAttribute('name')).toBe('note');
    expect(note.getAttribute('maxlength')).toBe('500');
    const hintId = note.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(hintId.split(' ')[0])?.textContent).toBe('Shown to the customer');
    expect(priceBox().getAttribute('name')).toBe('total');
    expect(priceBox().getAttribute('inputmode')).toBe('decimal');
  });

  it('with "abc" says how to write the price and does not call PYS', async () => {
    render(<EnquiryRow line={line()} />);
    fireEvent.change(priceBox(), { target: { value: 'abc' } });
    fireEvent.click(sendButton());
    expect(await screen.findByText('Enter the price per AC, e.g. 40,500.')).toBeTruthy();
    expect(priceBox().getAttribute('aria-invalid')).toBe('true');
    expect(sendPrice).not.toHaveBeenCalled();
  });

  it('with an empty box, or more than 1 crore, does not call PYS either', async () => {
    render(<EnquiryRow line={line()} />);
    fireEvent.click(sendButton());
    expect(await screen.findByText('Enter the price per AC, e.g. 40,500.')).toBeTruthy();
    fireEvent.change(priceBox(), { target: { value: '2,00,00,000' } });
    fireEvent.click(sendButton());
    expect(await screen.findByText('The price can be at most ₹1,00,00,000 per AC.')).toBeTruthy();
    expect(sendPrice).not.toHaveBeenCalled();
  });

  it('sends a valid price once, even on a double click', async () => {
    const answer = deferred<State>();
    sendPrice.mockImplementation(() => answer.promise);
    render(<EnquiryRow line={line()} />);
    fireEvent.change(priceBox(), { target: { value: '₹40,500' } });
    fireEvent.change(screen.getByLabelText(/Note for the customer/), { target: { value: 'Includes installation.' } });
    const button = sendButton();
    const form = button.closest('form')!;
    // Both clicks land before React re-renders (and disables) the button; then one more submit.
    act(() => {
      button.click();
      button.click();
    });
    fireEvent.submit(form);
    await waitFor(() => expect(sendPrice).toHaveBeenCalled());
    expect(sendPrice).toHaveBeenCalledTimes(1);
    expect(sendButton().hasAttribute('disabled')).toBe(true);
    expect(sendButton().textContent).toMatch(/Sending/);

    const [lineId, , fd] = sendPrice.mock.calls[0];
    expect(lineId).toBe('line-1-1');
    expect(fd.get('total')).toBe('₹40,500');
    expect(fd.get('note')).toBe('Includes installation.');

    await act(async () => answer.resolve({ ok: true }));
    fireEvent.submit(form);
    expect(sendPrice).toHaveBeenCalledTimes(1); // the box was cleared once sent, so nothing to send
  });

  it('shows the field messages PYS gives back next to the fields', async () => {
    sendPrice.mockImplementation(async () => ({ fields: { total: 'Enter the price per AC, e.g. 40,500.', note: 'Keep the note to 500 characters or fewer.' } }));
    render(<EnquiryRow line={line()} />);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.click(sendButton());
    expect(await screen.findByText('Keep the note to 500 characters or fewer.')).toBeTruthy();
    expect(screen.getByText('Enter the price per AC, e.g. 40,500.')).toBeTruthy();
  });

  it('sends the person to sign in again when the session has ended, coming back to this page', async () => {
    sendPrice.mockImplementation(async () => ({ authError: true }));
    render(<EnquiryRow line={line()} />);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.click(sendButton());
    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(router.replace).toHaveBeenCalledWith('/admin/login?expired=1&next=%2Fadmin%2Fenquiries%3Ftab%3Dwaiting');
  });

  it('sends a person without access to the no-access page', async () => {
    sendPrice.mockImplementation(async () => ({ forbidden: true }));
    render(<EnquiryRow line={line()} />);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.click(sendButton());
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    expect(router.replace).toHaveBeenCalledWith('/admin/no-access');
  });
});

describe('an AC enquiry with a price sent', () => {
  it('shows "Price sent ₹40,500", the note, and Sold / Not taken', () => {
    render(<EnquiryRow line={quoted()} />);
    expect(screen.getByText('Price sent ₹40,500')).toBeTruthy();
    expect(screen.getByText('Per AC, GST included. For 2 ACs: ₹81,000')).toBeTruthy();
    expect(screen.getByText('Includes standard installation.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sold' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not taken' })).toBeTruthy();
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
    // Rahul has no email: no email link
    expect(screen.queryByRole('link', { name: /@/ })).toBeNull();
  });

  it('asks "Mark as sold?" first; going back calls nothing', () => {
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    expect(screen.getByText('Mark as sold?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'No, go back' }));
    expect(screen.queryByText('Mark as sold?')).toBeNull();
    expect(closeEnquiry).not.toHaveBeenCalled();
  });

  it('marks it sold once, even on a double click', async () => {
    const answer = deferred<State>();
    closeEnquiry.mockImplementation(() => answer.promise);
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    const yes = screen.getByRole('button', { name: 'Yes, mark as sold' });
    // Both clicks land before React re-renders (and disables) the button.
    act(() => {
      yes.click();
      yes.click();
    });
    await waitFor(() => expect(closeEnquiry).toHaveBeenCalled());
    expect(closeEnquiry).toHaveBeenCalledTimes(1);
    expect(closeEnquiry).toHaveBeenCalledWith('line-2-1', 'SOLD', { note: '' });
    expect(screen.getByRole('button', { name: /Saving/ }).hasAttribute('disabled')).toBe(true);
    await act(async () => answer.resolve({ ok: true }));
  });

  it('asks "Mark as not taken?" and then marks it not taken', async () => {
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not taken' }));
    expect(screen.getByText('Mark as not taken?')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Why was it not taken/), { target: { value: 'CUSTOMER_NOT_INTERESTED' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as not taken' }));
    await waitFor(() => expect(closeEnquiry).toHaveBeenCalledWith('line-2-1', 'NOT_TAKEN', { reason: 'CUSTOMER_NOT_INTERESTED', note: '' }));
  });

  it('sends the person to sign in again when the session ended while closing', async () => {
    closeEnquiry.mockImplementation(async () => ({ authError: true }));
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as sold' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/admin/login?expired=1&next=%2Fadmin%2Fenquiries%3Ftab%3Dwaiting'));
  });
});

describe('S08: changing a price already sent, and closing a waiting line', () => {
  it('"Change price" opens the form with the price and note sent, and sends the updated price', async () => {
    const notices: string[] = [];
    render(<EnquiryRow line={quoted()} onNotice={(n) => notices.push(n.text)} />);
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change price' }));
    expect((priceBox() as HTMLInputElement).value).toBe('40500');
    expect((screen.getByLabelText(/Note for the customer/) as HTMLTextAreaElement).value).toBe('Includes standard installation.');
    fireEvent.change(priceBox(), { target: { value: '39,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send updated price' }));
    await waitFor(() => expect(sendPrice).toHaveBeenCalledTimes(1));
    expect(sendPrice.mock.calls[0][0]).toBe('line-2-1');
    expect(sendPrice.mock.calls[0][2].get('total')).toBe('39,000');
    await waitFor(() => expect(notices).toContain('Price updated. The customer gets an email with the new price.'));
    // the form closes again after it was sent
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Send updated price' })).toBeNull());
  });

  it('Cancel closes the form and sends nothing', () => {
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change price' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
    expect(sendPrice).not.toHaveBeenCalled();
  });

  it('says so when nothing changed (same price and note: no email)', async () => {
    sendPrice.mockImplementation(async () => ({ ok: true, unchanged: true }));
    const notices: string[] = [];
    render(<EnquiryRow line={quoted()} onNotice={(n) => notices.push(n.text)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change price' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send updated price' }));
    await waitFor(() => expect(notices).toContain('Nothing changed: that is already the price and note sent. No email was sent.'));
  });

  it('a line still waiting for a price can be closed (Sold / Not taken) as well as priced', async () => {
    render(<EnquiryRow line={line()} />);
    expect(screen.getByLabelText(/Price per AC/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not taken' }));
    fireEvent.change(screen.getByLabelText(/Why was it not taken/), { target: { value: 'OTHER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as not taken' }));
    await waitFor(() => expect(closeEnquiry).toHaveBeenCalledWith('line-1-1', 'NOT_TAKEN', { reason: 'OTHER', note: '' }));
  });
});

describe('a closed AC enquiry', () => {
  it('shows Sold or Not taken, with no buttons', () => {
    render(
      <>
        <EnquiryRow line={quoted({ lineId: 'a', status: 'FULFILLED' })} />
        <EnquiryRow line={line({ lineId: 'b', status: 'CANCELLED' })} />
      </>,
    );
    expect(screen.getByText('Sold')).toBeTruthy();
    expect(screen.getByText('Not taken')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('the list of AC enquiries', () => {
  it('says the enquiry was already updated (409) and refreshes the list', async () => {
    closeEnquiry.mockImplementation(async () => ({ conflict: true, error: 'This enquiry was already updated. Refresh to see the latest.' }));
    render(<EnquiryList lines={[quoted()]} emptyText="Nothing here." />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as sold' }));
    expect(await screen.findByText('This enquiry was already updated. Refresh to see the latest.')).toBeTruthy();
    expect(router.refresh).toHaveBeenCalled();
  });

  it('keeps a note of what was done after the row has moved to another tab', async () => {
    const { rerender } = render(<EnquiryList lines={[line()]} emptyText="No AC enquiries are waiting for your price." />);
    fireEvent.change(priceBox(), { target: { value: '40,500' } });
    fireEvent.click(sendButton());
    expect(await screen.findByText(/Price sent\. The customer gets an email/)).toBeTruthy();
    // Focus moves to the note, so keyboard users are not left on a row that is about to go.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText(/Price sent\. The customer gets an email/)));
    rerender(<EnquiryList lines={[]} emptyText="No AC enquiries are waiting for your price." />);
    expect(screen.getByText(/Price sent\. The customer gets an email/)).toBeTruthy();
    expect(screen.getByText('No AC enquiries are waiting for your price.')).toBeTruthy();
  });
});

const SELLERS = {
  sellers: [
    { id: SELLER_ESS, code: 'ESS', name: 'Extreme Sales Service', isFirstParty: true, status: 'ACTIVE' },
    { id: SELLER_COOL, code: 'COOL', name: 'Cool Air Traders', isFirstParty: false, status: 'ACTIVE' },
  ],
};

describe('the AC enquiries screen', () => {
  const ENQUIRIES = {
    enquiries: [
      line(),
      quoted(),
      line({ lineId: 'line-2-2', productName: 'Blue Star AHU', listedPrice: null }),
      quoted({ lineId: 'line-9-1', status: 'FULFILLED', productName: 'Daikin 1 TR Split AC' }),
    ],
  };
  const screenFor = async (searchParams: Record<string, string>) =>
    render((await EnquiriesScreen({ searchParams: Promise.resolve(searchParams) })) as ReactElement);

  it('has tabs with counts as links, the current one marked, and shows only that tab', async () => {
    answers.set('/enquiries', ENQUIRIES);
    answers.set('/sellers', SELLERS);
    await screenFor({});
    const tabs = screen.getByRole('navigation', { name: 'AC enquiry status' });
    const links = within(tabs).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Waiting for your price (2)', '/admin/enquiries?tab=waiting'],
      ['Price sent (1)', '/admin/enquiries?tab=sent'],
      ['Closed (1)', '/admin/enquiries?tab=closed'],
    ]);
    expect(links[0].getAttribute('aria-current')).toBe('page');
    expect(links[1].getAttribute('aria-current')).toBeNull();
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Blue Star 4.0 TR Cassette AC', 'Blue Star AHU']);
    expect(adminRequest).toHaveBeenCalledWith('GET', '/enquiries');
    expect(adminRequest).not.toHaveBeenCalledWith('GET', expect.stringContaining('sellerId'));
  });

  it('shows the "Price sent" tab, and treats an unknown tab as "waiting"', async () => {
    answers.set('/enquiries', ENQUIRIES);
    answers.set('/sellers', SELLERS);
    await screenFor({ tab: 'sent' });
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Mitsubishi 1.5 TR Split AC']);
    cleanup();
    await screenFor({ tab: 'nonsense' });
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('says so in plain words when a tab is empty', async () => {
    answers.set('/enquiries', { enquiries: [] });
    answers.set('/sellers', SELLERS);
    await screenFor({ tab: 'closed' });
    expect(screen.getByText('No closed AC enquiries yet.')).toBeTruthy();
  });

  it('says when PYS cannot be reached, with Try again for the same tab', async () => {
    answers.set('/enquiries', new PysError(503, 'PYS_UNREACHABLE', 'down'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await screenFor({ tab: 'sent' });
    expect(screen.getByRole('alert').textContent).toMatch(/We couldn.t reach PYS/);
    expect(screen.getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/admin/enquiries?tab=sent');
    err.mockRestore();
  });

  it('sends the person to sign in again when the session has ended', async () => {
    answers.set('/enquiries', new AdminAuthError());
    adminPath = '/admin/enquiries?tab=sent';
    await expect(EnquiriesScreen({ searchParams: Promise.resolve({ tab: 'sent' }) })).rejects.toMatchObject({
      url: '/admin/login?expired=1&next=%2Fadmin%2Fenquiries%3Ftab%3Dsent',
    });
  });
});

describe('F6-11: vendor filter on the screen', () => {
  const screenFor = async (searchParams: Record<string, string>) =>
    render((await EnquiriesScreen({ searchParams: Promise.resolve(searchParams) })) as ReactElement);

  it('offers every vendor and asks PYS for one vendor only when chosen', async () => {
    answers.set('/enquiries', { enquiries: [line()] });
    answers.set(`/enquiries?sellerId=${SELLER_COOL}`, { enquiries: [outside()] });
    answers.set('/sellers', SELLERS);
    await screenFor({ seller: SELLER_COOL });
    expect(adminRequest).toHaveBeenCalledWith('GET', `/enquiries?sellerId=${SELLER_COOL}`);
    const select = screen.getByLabelText('Vendor') as HTMLSelectElement;
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ['', 'All vendors'],
      [SELLER_ESS, 'Extreme Sales Service'],
      [SELLER_COOL, 'Cool Air Traders'],
    ]);
    expect(select.value).toBe(SELLER_COOL);
    // The tabs keep the seller; the form keeps the tab.
    const links = within(screen.getByRole('navigation', { name: 'AC enquiry status' })).getAllByRole('link');
    expect(links[1].getAttribute('href')).toBe(`/admin/enquiries?tab=sent&seller=${SELLER_COOL}`);
    const form = select.closest('form')!;
    expect(form.getAttribute('method')).toBe('get');
    expect((form.querySelector('input[name="tab"]') as HTMLInputElement).value).toBe('waiting');
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('ignores a vendor that is not a valid id and never sends it on', async () => {
    answers.set('/enquiries', { enquiries: [line()] });
    answers.set('/sellers', SELLERS);
    await screenFor({ seller: '../../x?y=1' });
    expect(adminRequest).toHaveBeenCalledWith('GET', '/enquiries');
    expect(adminRequest).not.toHaveBeenCalledWith('GET', expect.stringContaining('x?y'));
  });

  it('still shows the lines when the vendor list cannot be read (no filter then)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.set('/enquiries', { enquiries: [line()] });
    answers.set('/sellers', new PysError(503, 'PYS_UNREACHABLE', 'down'));
    await screenFor({});
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByLabelText('Vendor')).toBeNull();
    log.mockRestore();
  });
});

describe('F6-11: the vendor, waiting since, and hand-over', () => {
  it('shows the vendor as text and "Waiting since" for an open line', () => {
    render(<EnquiryRow line={outside({ seller: { id: SELLER_COOL, code: 'COOL', name: '<b>Cool</b> Traders', isFirstParty: false, status: 'SUSPENDED' } })} />);
    expect(screen.getByText('Vendor: <b>Cool</b> Traders')).toBeTruthy();
    expect(screen.getByText('Vendor status: Suspended')).toBeTruthy();
    expect(screen.getByText('Waiting since 20 Nov 2026, 3:20 pm')).toBeTruthy();
    expect(document.querySelector('article b')).toBeNull();
  });

  it('shows no "Waiting since" on a closed line', () => {
    render(<EnquiryRow line={quoted({ status: 'FULFILLED', waitingSince: null })} />);
    expect(screen.queryByText(/Waiting since/)).toBeNull();
  });

  it('disables Send price on an outside line until the details were sent, and says why', () => {
    render(<EnquiryRow line={outside()} />);
    const send = sendButton();
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Send details to the vendor first')).toBeTruthy();
    expect(send.getAttribute('aria-describedby')).toBe(screen.getByText('Send details to the vendor first').id);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.click(send);
    expect(sendPrice).not.toHaveBeenCalled();
  });

  it('allows Send price once the vendor was told', async () => {
    render(<EnquiryRow line={outside({ sellerNotifiedAt: '2026-11-21T10:00:00Z' })} />);
    expect(sendButton().getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('Send details to the vendor first')).toBeNull();
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.click(sendButton());
    await waitFor(() => expect(sendPrice).toHaveBeenCalledTimes(1));
  });

  it('needs no hand-over for ESS (first-party) lines', () => {
    render(<EnquiryRow line={line()} />);
    expect(sendButton().getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('Send details to the vendor first')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy details' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mark as sent to the vendor/ })).toBeNull();
  });

  it('"Copy details" copies exactly the text PYS gives, as typed', async () => {
    const text = 'Enquiry WEB-2026-DEV001\n  Priya <b>Shah</b>  \n9876543210';
    getHandoverText.mockImplementation(async () => ({ ok: true, text }));
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<EnquiryRow line={outside()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(text));
    expect(getHandoverText).toHaveBeenCalledWith('line-3-1');
    expect(await screen.findByText('Details copied. Paste them to the vendor, then mark them as sent.')).toBeTruthy();
    expect((screen.getByLabelText('Details to send to the vendor') as HTMLTextAreaElement).value).toBe(text);
    expect(handoverAction).not.toHaveBeenCalled();
  });

  it('when the browser refuses the copy, shows the exact text in a read-only box to copy by hand', async () => {
    const text = 'Enquiry WEB-1\n  <script>x</script> Priya';
    getHandoverText.mockImplementation(async () => ({ ok: true, text }));
    const writeText = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<EnquiryRow line={outside()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
    expect(await screen.findByText(/Select and copy them yourself/)).toBeTruthy();
    const box = screen.getByLabelText('Details to send to the vendor') as HTMLTextAreaElement;
    expect(box.value).toBe(text);
    expect(box.readOnly).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(document.querySelector('article script')).toBeNull();
  });

  it('says so when the details cannot be copied, and shows what PYS said', async () => {
    getHandoverText.mockImplementation(async () => ({ conflict: true, error: 'This enquiry changed, reload it.' }));
    render(<EnquiryRow line={outside()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
    expect(await screen.findByText('This enquiry changed, reload it.')).toBeTruthy();
    expect(router.refresh).toHaveBeenCalled();
  });

  it('"Mark as sent to the vendor" tells PYS and says it is done', async () => {
    const notices: string[] = [];
    render(<EnquiryRow line={outside()} onNotice={(n) => notices.push(n.text)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as sent to the vendor' }));
    await waitFor(() => expect(handoverAction).toHaveBeenCalledWith('line-3-1'));
    await waitFor(() => expect(notices).toContain('Marked as sent to the vendor. You can now send a price.'));
  });

  it('after the hand-over shows when the vendor was told instead of the button', () => {
    render(<EnquiryRow line={outside({ sellerNotifiedAt: '2026-11-21T10:00:00Z' })} />);
    expect(screen.getByText('Details sent to the vendor on 21 Nov 2026, 3:30 pm')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark as sent to the vendor' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy details' })).toBeTruthy();
  });

  it('shows the PYS message when the hand-over is refused (a 409)', async () => {
    handoverAction.mockImplementation(async () => ({ conflict: true, error: 'This vendor is suspended.' }));
    render(<EnquiryRow line={outside()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as sent to the vendor' }));
    expect(await screen.findByText('This vendor is suspended.')).toBeTruthy();
  });
});

describe('F6-17: deadlines, badges and the chase note', () => {
  const due = (flag: 'ON_TIME' | 'OVERDUE' | 'ESCALATE' | null) => ({
    handoverDueAt: '2026-11-21T13:00:00+05:30',
    priceDueAt: '2026-11-23T13:00:00+05:30',
    escalateAt: '2026-11-28T13:00:00+05:30',
    flag,
  });

  it('dueLabel: Overdue, Escalate, nothing when on time or unknown', () => {
    expect(dueLabel(due('OVERDUE'))).toEqual({ text: 'Overdue', tone: 'overdue' });
    expect(dueLabel(due('ESCALATE'))).toEqual({ text: 'Escalate', tone: 'escalate' });
    expect(dueLabel(due('ON_TIME'))).toBeNull();
    expect(dueLabel(due(null))).toBeNull();
    expect(dueLabel(undefined)).toBeNull();
  });

  it('shows an Overdue or Escalate badge and the due times', () => {
    render(
      <>
        <EnquiryRow line={outside({ lineId: 'a', due: due('OVERDUE') })} />
        <EnquiryRow line={outside({ lineId: 'b', due: due('ESCALATE'), productName: 'Other AC' })} />
        <EnquiryRow line={outside({ lineId: 'c', due: due('ON_TIME'), productName: 'Third AC' })} />
      </>,
    );
    expect(screen.getAllByText('Overdue')).toHaveLength(1);
    expect(screen.getAllByText('Escalate')).toHaveLength(1);
    expect(within(screen.getByRole('article', { name: 'Third AC' })).queryByText(/^(Overdue|Escalate)$/)).toBeNull();
    expect(screen.getAllByText('Details due to the vendor by 21 Nov 2026, 1:00 pm').length).toBe(3);
    expect(screen.getAllByText('Price due by 23 Nov 2026, 1:00 pm').length).toBe(3);
    expect(screen.getAllByText('Escalate from 28 Nov 2026, 1:00 pm').length).toBe(3);
  });

  it('shows no badge or due times on a closed line', () => {
    render(<EnquiryRow line={quoted({ status: 'FULFILLED', due: due('OVERDUE') })} />);
    expect(screen.queryByText('Overdue')).toBeNull();
    expect(screen.queryByText(/Price due by/)).toBeNull();
  });

  it('saves the chase note through the note route, starting with the note already saved', async () => {
    const notices: string[] = [];
    render(<EnquiryRow line={outside({ closeNote: 'Rang vendor Monday' })} onNotice={(n) => notices.push(n.text)} />);
    const box = screen.getByLabelText('Chase note') as HTMLTextAreaElement;
    expect(box.value).toBe('Rang vendor Monday');
    expect(box.getAttribute('maxlength')).toBe('500');
    fireEvent.change(box, { target: { value: 'Vendor will answer Tuesday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(saveNote).toHaveBeenCalledWith('line-3-1', 'Vendor will answer Tuesday'));
    await waitFor(() => expect(notices).toContain('Note saved.'));
  });

  it('shows the note error next to the box', async () => {
    saveNote.mockImplementation(async () => ({ fields: { note: 'Write a note first.' } }));
    render(<EnquiryRow line={outside()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Write a note first.')).toBeTruthy();
  });

  it('shows no chase note box on a closed line, but shows the reason and note', () => {
    render(<EnquiryRow line={quoted({ status: 'CANCELLED', closeReason: 'SELLER_NO_RESPONSE', closeNote: 'Gave up <i>today</i>' })} />);
    expect(screen.queryByLabelText('Chase note')).toBeNull();
    expect(screen.getByText('Reason: Vendor did not answer')).toBeTruthy();
    expect(screen.getByText('Gave up <i>today</i>')).toBeTruthy();
  });
});

describe('the close dialog', () => {
  it('offers exactly three reasons for "Not taken" and needs one', async () => {
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not taken' }));
    const select = screen.getByLabelText(/Why was it not taken/) as HTMLSelectElement;
    expect([...select.options].filter((o) => o.value).map((o) => [o.value, o.textContent])).toEqual([
      ['SELLER_NO_RESPONSE', 'Vendor did not answer'],
      ['CUSTOMER_NOT_INTERESTED', 'Customer not interested'],
      ['OTHER', 'Other'],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as not taken' }));
    expect(await screen.findByText('Choose why it was not taken.')).toBeTruthy();
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(closeEnquiry).not.toHaveBeenCalled();
  });

  it('sends the reason and the note with "Not taken"', async () => {
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not taken' }));
    fireEvent.change(screen.getByLabelText(/Why was it not taken/), { target: { value: 'SELLER_NO_RESPONSE' } });
    fireEvent.change(screen.getByLabelText(/Note \(optional\)/), { target: { value: 'Tried three times' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as not taken' }));
    await waitFor(() => expect(closeEnquiry).toHaveBeenCalledWith('line-2-1', 'NOT_TAKEN', { reason: 'SELLER_NO_RESPONSE', note: 'Tried three times' }));
  });

  it('asks for no reason on "Sold" and sends none', async () => {
    render(<EnquiryRow line={quoted()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    expect(screen.queryByLabelText(/Why was it not taken/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark as sold' }));
    await waitFor(() => expect(closeEnquiry).toHaveBeenCalledWith('line-2-1', 'SOLD', { note: '' }));
  });
});

describe('R10-5 amended: Sold for a suspended vendor', () => {
  const suspended = { id: SELLER_COOL, code: 'COOL', name: 'Cool Air Traders', isFirstParty: false, status: 'SUSPENDED' as const };

  it('offers Sold and Not taken on a QUOTED line of a suspended vendor', () => {
    render(<EnquiryRow line={quoted({ seller: suspended })} />);
    expect(screen.getByRole('button', { name: 'Sold' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not taken' })).toBeTruthy();
  });

  it('offers only Not taken on a QUOTE_PENDING line of a suspended vendor', () => {
    render(<EnquiryRow line={outside({ seller: suspended })} />);
    expect(screen.queryByRole('button', { name: 'Sold' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Not taken' })).toBeTruthy();
  });

  it('offers no Sold on a QUOTED line of a PENDING_REVIEW vendor', () => {
    render(<EnquiryRow line={quoted({ seller: { ...suspended, status: 'PENDING_REVIEW' as never } })} />);
    expect(screen.queryByRole('button', { name: 'Sold' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Not taken' })).toBeTruthy();
  });

  it('still offers Sold on a QUOTE_PENDING line of an active vendor', () => {
    render(<EnquiryRow line={outside()} />);
    expect(screen.getByRole('button', { name: 'Sold' })).toBeTruthy();
  });
});

describe('R10-8: the close note replaces the chase note', () => {
  const SENTENCE = 'This note replaces the chase note.';

  it('says so in the close dialog when the line has a chase note', () => {
    render(<EnquiryRow line={quoted({ closeNote: 'Chased on Monday' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    expect(screen.getByText(SENTENCE)).toBeTruthy();
  });

  it('says nothing when there is no chase note', () => {
    render(<EnquiryRow line={quoted({ closeNote: null })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });
});

describe('PR 7 final fixes', () => {
  const dueAll = { handoverDueAt: '2026-11-21T13:00:00+05:30', priceDueAt: '2026-11-23T13:00:00+05:30', escalateAt: '2026-11-28T13:00:00+05:30', flag: null };

  it('shows the price-due and escalate times only while waiting for a price', () => {
    render(
      <>
        <EnquiryRow line={outside({ lineId: 'w', due: dueAll })} />
        <EnquiryRow line={outside({ lineId: 'q', status: 'QUOTED', productName: 'Priced AC', sellerNotifiedAt: '2026-11-21T10:00:00Z', quote: { total: 1, note: null, at: null }, due: dueAll })} />
      </>,
    );
    expect(screen.getAllByText(/Price due by/)).toHaveLength(1);
    expect(screen.getAllByText(/Escalate from/)).toHaveLength(1);
    expect(within(screen.getByRole('article', { name: 'Priced AC' })).queryByText(/Price due by|Escalate from/)).toBeNull();
  });

  it('removes the shown text when a later Copy is refused', async () => {
    getHandoverText.mockImplementationOnce(async () => ({ ok: true, text: 'first text' }));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true });
    render(<EnquiryRow line={outside()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy details' }));
    expect(await screen.findByLabelText('Details to send to the vendor')).toBeTruthy();
    getHandoverText.mockImplementationOnce(async () => ({ conflict: true, error: 'This vendor is suspended.' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy details' }));
    expect(await screen.findByText('This vendor is suspended.')).toBeTruthy();
    expect(screen.queryByLabelText('Details to send to the vendor')).toBeNull();
  });

  it('renders a line that arrives without a vendor (older PYS), with no hand-over and Quote not held', () => {
    const l = outside({ lineId: 'old' }) as Partial<AdminEnquiryLine>;
    delete l.seller;
    render(<EnquiryRow line={l as AdminEnquiryLine} />);
    expect(screen.queryByRole('button', { name: 'Copy details' })).toBeNull();
    expect(screen.queryByText('Send details to the vendor first')).toBeNull();
    expect(sendButton().getAttribute('aria-disabled')).toBeNull();
  });
});

describe('lines from an older PYS (before the marketplace fields)', () => {
  it('the screen renders them next to normal lines: no throw, no badge, no due text, no hand-over', async () => {
    const old = {
      lineId: 'old-1',
      intakeNumber: 'WEB-2026-OLD001',
      trackingCode: 'ESS-OLD1-JK',
      receivedAt: '2026-11-20T09:45:00Z',
      productId: null,
      productName: 'Old Style AC',
      quantity: 1,
      notes: null,
      status: 'QUOTE_PENDING',
      listedPrice: null,
      quote: null,
      customer,
    };
    answers.set('/enquiries', { enquiries: [old, line()] });
    answers.set('/sellers', SELLERS);
    render((await EnquiriesScreen({ searchParams: Promise.resolve({}) })) as ReactElement);
    const row = screen.getByRole('article', { name: 'Old Style AC' });
    expect(within(row).queryByText(/Overdue|Escalate|Price due by|Waiting since|Details due/)).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Copy details' })).toBeNull();
    expect(within(row).getByRole('button', { name: /Send price/ }).getAttribute('aria-disabled')).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });
});

describe('S14 R2.3: the staff row with a vendor who has their own login', () => {
  const sent = (via: 'AUTO' | 'STAFF', extra: Partial<AdminEnquiryLine> = {}) =>
    outside({ sellerNotifiedAt: '2026-11-20T10:00:00Z', sellerNotifiedVia: via, ...extra });

  it('says "Shown in the vendor\'s account since" for AUTO, and keeps the old words otherwise', () => {
    render(<EnquiryRow line={sent('AUTO')} />);
    expect(screen.getByText(/^Shown in the vendor's account since 20 Nov 2026/)).toBeTruthy();
    expect(screen.queryByText(/Details sent to the vendor on/)).toBeNull();
    cleanup();
    render(<EnquiryRow line={sent('STAFF')} />);
    expect(screen.getByText(/^Details sent to the vendor on 20 Nov 2026/)).toBeTruthy();
    cleanup();
    // an older PYS answer has no sellerNotifiedVia at all
    render(<EnquiryRow line={outside({ sellerNotifiedAt: '2026-11-20T10:00:00Z' })} />);
    expect(screen.getByText(/^Details sent to the vendor on 20 Nov 2026/)).toBeTruthy();
  });

  it('says "Price from the vendor" for quotedVia SELLER only', () => {
    render(<EnquiryRow line={quoted({ quotedVia: 'SELLER' })} />);
    expect(screen.getByText('Price from the vendor')).toBeTruthy();
    cleanup();
    render(<EnquiryRow line={quoted({ quotedVia: 'STAFF' })} />);
    expect(screen.queryByText('Price from the vendor')).toBeNull();
  });

  const submit = async (row: AdminEnquiryLine, button: string) => {
    render(<EnquiryRow line={row} />);
    if (button === 'Send updated price') fireEvent.click(screen.getByRole('button', { name: 'Change price' }));
    else fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.click(screen.getByRole('button', { name: button }));
    await waitFor(() => expect(sendPrice).toHaveBeenCalled());
    return (sendPrice.mock.calls[0] as unknown[])[3];
  };

  it('sends null as the price time of an unpriced row', async () => {
    expect(await submit(line({ sellerNotifiedVia: null }), 'Send price')).toBeNull();
  });
  it('sends the price time of the priced row it shows', async () => {
    expect(await submit(quoted({ sellerNotifiedVia: null }), 'Send updated price')).toBe('2026-11-20T10:00:00Z');
  });
  it('leaves the price time out for an older PYS (no sellerNotifiedVia in its answer)', async () => {
    expect(await submit(line(), 'Send price')).toBeUndefined();
    sendPrice.mockClear();
    cleanup();
    expect(await submit(quoted(), 'Send updated price')).toBeUndefined();
  });

  it('closes the change form when a newer price arrives, so an old form cannot replace it', () => {
    const { rerender } = render(<EnquiryRow line={quoted({ sellerNotifiedVia: null })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change price' }));
    rerender(<EnquiryRow line={quoted({ sellerNotifiedVia: null, quotedVia: 'SELLER', quote: { total: 30000, note: null, at: '2026-11-21T10:00:00Z' } })} />);
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
    expect(screen.getByText('Price sent ₹30,000')).toBeTruthy();
  });
});

describe('removing the customer from the vendor’s view (S14 R2.4)', () => {
  const REMOVE = 'Remove customer details from the vendor';
  const closed = (extra: Partial<AdminEnquiryLine> = {}) =>
    outside({ status: 'FULFILLED', sellerNotifiedAt: '2026-11-21T09:00:00Z', customerRemovedAt: null, ...extra });
  const remove = () => screen.queryByRole('button', { name: REMOVE });

  it.each(['FULFILLED', 'CANCELLED'] as const)('a %s row of an outside vendor has the button', (status) => {
    render(<EnquiryRow line={closed({ status })} />);
    expect(remove()).toBeTruthy();
  });

  it.each([
    ['ESS’s own row', line({ status: 'FULFILLED', sellerNotifiedAt: '2026-11-21T09:00:00Z', customerRemovedAt: null })],
    ['an open row', closed({ status: 'QUOTED', quote: { total: 1, note: null, at: null } })],
    ['a waiting row', closed({ status: 'QUOTE_PENDING' })],
    ['a row never sent to the vendor', closed({ sellerNotifiedAt: null })],
    ['a row from an older PYS', closed({ customerRemovedAt: undefined })],
    ['a row without a vendor (older PYS)', line({ status: 'FULFILLED', seller: undefined })],
  ])('%s does not', (_name, row) => {
    render(<EnquiryRow line={row} />);
    expect(remove()).toBeNull();
    expect(screen.queryByText(/Removed from the vendor/)).toBeNull();
  });

  it('asks first, then removes, and says so above the list', async () => {
    render(<EnquiryList lines={[closed()]} emptyText="None" />);
    fireEvent.click(remove()!);
    const group = screen.getByRole('group', { name: 'The vendor will no longer see this customer. This cannot be undone.' });
    expect(group.textContent).toContain('Details the vendor has already seen or received cannot be taken back.');
    expect(removeCustomerAction).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(within(group).getByRole('button', { name: 'No, go back' })));
    fireEvent.click(within(group).getByRole('button', { name: 'Yes, remove' }));
    const done = await screen.findByText('Removed from the vendor’s view.'.replace('’', "'"));
    expect(removeCustomerAction).toHaveBeenCalledWith('line-3-1');
    await waitFor(() => expect(document.activeElement).toBe(done));
  });

  it('"No, go back" removes nothing', async () => {
    render(<EnquiryRow line={closed()} />);
    fireEvent.click(remove()!);
    fireEvent.click(screen.getByRole('button', { name: 'No, go back' }));
    await waitFor(() => expect(document.activeElement).toBe(remove()));
    expect(removeCustomerAction).not.toHaveBeenCalled();
  });

  it('after removal says when, and staff still see the customer', () => {
    render(<EnquiryRow line={closed({ customerRemovedAt: '2026-11-25T09:45:00Z' })} />);
    expect(screen.getByText(/^Removed from the vendor's view on .*2026/)).toBeTruthy();
    expect(screen.getByText('Priya Shah')).toBeTruthy();
    expect(remove()).toBeNull();
  });

  it('a failed try keeps the question, with the focus back on it', async () => {
    removeCustomerAction.mockImplementation(async () => ({ error: 'We could not reach PYS.' }));
    render(<EnquiryRow line={closed()} />);
    fireEvent.click(remove()!);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect((await screen.findByRole('alert')).textContent).toBe('We could not reach PYS.');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'No, go back' })));
  });

  it('shows PYS’s refusal', async () => {
    removeCustomerAction.mockImplementation(async () => ({ conflict: true, error: 'Close this vendor\'s other lines of this enquiry first.' }));
    render(<EnquiryList lines={[closed()]} emptyText="None" />);
    fireEvent.click(remove()!);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect((await screen.findByRole('alert')).textContent).toBe("Close this vendor's other lines of this enquiry first.");
  });
});
