// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Suspense, use, useState, type ReactElement } from 'react';

// ---- Fakes: the two seller actions, the seller PYS client (real error classes), the router, redirect() ----

type State = Record<string, unknown>;
const sendSellerPrice = vi.fn<(lineId: string, at: string | null, prev: State, fd: FormData) => Promise<State>>();
const closeSellerEnquiry = vi.fn<(lineId: string, result: string, extra: { reason?: string; note?: string }) => Promise<State>>();
vi.mock('@/app/seller/actions/enquiries', () => ({
  sendSellerPrice: (...args: [string, string | null, State, FormData]) => sendSellerPrice(...args),
  closeSellerEnquiry: (...args: [string, string, { reason?: string; note?: string }]) => closeSellerEnquiry(...args),
}));
const calls: string[] = [];
let answer: (path: string) => unknown = () => undefined;
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (_method: string, path: string) => {
    calls.push(path);
    return answer(path);
  },
}));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
// next/link renders a plain <a> here too: the mark tells a client navigation from a full page load.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a data-soft="" href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The page is left with window.location, never the router, so the fake keeps what was asked for.
// href: next/image in the menu resolves against it
const page = { href: 'http://localhost/', replace: vi.fn(), reload: vi.fn() };
class Redirected extends Error {}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/seller/enquiries',
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));

import { PysError } from '@/lib/pys/client';
import { SellerForbiddenError } from '@/lib/seller/pys-seller';
import type { SellerEnquiryLine } from '@/lib/seller/enquiries';
import { SellerEnquiryList } from '@/components/seller/enquiry-card';
import SellerEnquiriesPage from '@/app/seller/(panel)/enquiries/page';
import SellerHomePage from '@/app/seller/(panel)/page';
import SellerPanelLayout from '@/app/seller/(panel)/layout';
import { StatusTabs } from '@/components/admin/status-tabs';
import { Pager } from '@/components/seller/listings-view';

const SUSPENDED = 'Your seller account is suspended. Customer details are not available.';
const AT = '2026-12-23T09:15:30.123456+00:00';
const customer = { name: 'Priya Shah', phone: '9876543210', area: 'Chembur', city: 'Mumbai', pincode: '400071', message: 'Please call after 5 pm.' };
const line = (extra: Partial<SellerEnquiryLine> = {}): SellerEnquiryLine => ({
  lineId: 'line-1',
  intakeNumber: 'WEB-2026-DEV001',
  receivedAt: '2026-12-20T09:45:00Z',
  sentAt: '2026-12-20T10:00:00Z',
  productId: 'p1',
  productName: 'Blue Star 1.5 TR Split AC',
  quantity: 2,
  notes: 'Installation needed',
  status: 'QUOTE_PENDING',
  listedPrice: 40000,
  quote: null,
  priceDueAt: '2026-12-21T13:00:00+05:30',
  late: false,
  closeReason: null,
  customer,
  ...extra,
});
const quoted = (extra: Partial<SellerEnquiryLine> = {}) =>
  line({ lineId: 'line-2', status: 'QUOTED', priceDueAt: null, quote: { total: 41500, note: 'Free installation.', at: AT, via: 'SELLER' }, ...extra });

const list = (lines: SellerEnquiryLine[], empty = 'No enquiries are waiting for your price.') => render(<SellerEnquiryList lines={lines} emptyText={empty} />);
const priceBox = () => screen.getByLabelText(/Price per AC/) as HTMLInputElement;
const noteBox = () => screen.getByLabelText(/Note for the customer/) as HTMLTextAreaElement;
const send = () => fireEvent.click(screen.getByRole('button', { name: /^Send (price|updated price)$/ }));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

const me = (status = 'ACTIVE') => ({ name: 'Owner', email: 'o@example.com', role: 'OWNER', seller: { id: 's', code: 'COOLCO', name: 'CoolCo', status }, mustChangePassword: false });
const pys = (opts: { status?: string; lines?: SellerEnquiryLine[]; page?: number; hasMore?: boolean; overview?: unknown }) => {
  answer = (path) => {
    if (path === '/me') return me(opts.status);
    if (path === '/overview') {
      if (opts.overview instanceof Error) throw opts.overview;
      return opts.overview;
    }
    if (opts.status && opts.status !== 'ACTIVE') throw new SellerForbiddenError('FORBIDDEN', opts.status === 'SUSPENDED' ? SUSPENDED : 'Your seller account is not active.');
    return { enquiries: opts.lines ?? [], page: opts.page ?? 1, hasMore: opts.hasMore ?? false };
  };
};
const showPage = async (search: Record<string, string> = {}) => render((await SellerEnquiriesPage({ searchParams: Promise.resolve(search) })) as ReactElement);
const showHome = async () => render((await SellerHomePage()) as ReactElement);

beforeEach(() => {
  calls.length = 0;
  sendSellerPrice.mockReset();
  sendSellerPrice.mockImplementation(async () => ({ ok: true }));
  closeSellerEnquiry.mockReset();
  closeSellerEnquiry.mockImplementation(async () => ({ ok: true }));
  router.replace.mockClear();
  router.refresh.mockReset();
  page.replace.mockClear();
  page.reload.mockClear();
  vi.stubGlobal('location', page);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the enquiries page', () => {
  it('has the three tabs as links, the current one marked, and asks PYS for that tab', async () => {
    pys({ lines: [line()] });
    await showPage();
    const tabs = within(screen.getByRole('navigation', { name: 'Enquiry status' })).getAllByRole('link');
    expect(tabs.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Waiting for your price', '/seller/enquiries?tab=waiting'],
      ['Price sent', '/seller/enquiries?tab=sent'],
      ['Closed', '/seller/enquiries?tab=closed'],
    ]);
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    expect(calls).toContain('/enquiries?tab=waiting&page=1');
  });

  it.each([
    ['waiting', 'No enquiries are waiting for your price.'],
    ['sent', 'No prices sent yet.'],
    ['closed', 'No closed enquiries yet.'],
  ])('the %s tab has its own empty text', async (tab, text) => {
    pys({});
    await showPage({ tab });
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('keeps the tab on the other pages', async () => {
    pys({ lines: [quoted()], page: 2, hasMore: true });
    await showPage({ tab: 'sent', page: '2' });
    expect(calls).toContain('/enquiries?tab=sent&page=2');
    const pager = within(screen.getByRole('navigation', { name: 'Enquiry pages' }));
    expect(pager.getByRole('link', { name: 'Previous' }).getAttribute('href')).toBe('/seller/enquiries?tab=sent');
    expect(pager.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/seller/enquiries?tab=sent&page=3');
    expect(pager.getByText('Page 2')).toBeTruthy();
  });

  it('treats an unknown tab or page as the first', async () => {
    pys({});
    await showPage({ tab: 'x', page: '0' });
    expect(calls).toContain('/enquiries?tab=waiting&page=1');
  });

  it.each([
    ['SUSPENDED', SUSPENDED],
    ['PENDING_REVIEW', 'Your seller account is not active.'],
    ['REJECTED', 'Your seller account is not active.'],
  ])('a %s seller sees only the sentence, with no customer data', async (status, text) => {
    pys({ status, lines: [line()] });
    const { container } = await showPage();
    expect(screen.getByText(text)).toBeTruthy();
    expect(container.textContent).not.toMatch(/Priya|98765|Chembur/);
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
  });

  it('shows no customer data to a suspended seller even if PYS were to send some', async () => {
    answer = (path) => (path === '/me' ? me('SUSPENDED') : { enquiries: [line()], page: 1, hasMore: false });
    const { container } = await showPage();
    expect(screen.getByText(SUSPENDED)).toBeTruthy();
    expect(container.textContent).not.toMatch(/Priya|98765/);
  });

  it('keeps customer details out of every address of this site', async () => {
    pys({ lines: [line()] });
    const { container } = await showPage();
    for (const el of container.querySelectorAll('a[href], form[action]')) {
      const a = el.getAttribute('href') ?? el.getAttribute('action') ?? '';
      if (/^(tel:|https:\/\/wa\.me\/)/.test(a)) continue;
      expect(a).not.toMatch(/9876543210|priya/i);
    }
  });

  it('the seller menu has Enquiries', () => {
    render(<SellerPanelLayout>x</SellerPanelLayout>);
    const menu = within(screen.getByRole('navigation', { name: 'Seller area' }));
    expect(menu.getByRole('link', { name: 'Enquiries' }).getAttribute('href')).toBe('/seller/enquiries');
  });
});

describe('an enquiry card', () => {
  it('shows the product, quantity, customer, Call, WhatsApp and when the price is due', () => {
    list([line()]);
    const card = within(screen.getByRole('article', { name: /Blue Star 1\.5 TR Split AC/ }));
    expect(card.getByText('Quantity: 2')).toBeTruthy();
    expect(card.getByText('Priya Shah')).toBeTruthy();
    expect(card.getByText('Chembur, Mumbai, 400071')).toBeTruthy();
    expect(card.getByText('Please call after 5 pm.')).toBeTruthy();
    expect(card.getByText('Installation needed')).toBeTruthy();
    expect(card.getByRole('link', { name: 'Call Priya Shah' }).getAttribute('href')).toBe('tel:+919876543210');
    expect(card.getByRole('link', { name: /WhatsApp Priya Shah/ }).getAttribute('href')).toBe('https://wa.me/919876543210');
    expect(card.getByText('Price due by 21 Dec 2026, 1:00 pm')).toBeTruthy();
    expect(card.queryByText('Late')).toBeNull();
    expect(card.getByText('The customer gets this price and note by email.')).toBeTruthy();
  });

  it('says when ESS removed the customer details, and shows none', () => {
    const { container } = list([line({ status: 'FULFILLED', priceDueAt: null, customerRemoved: true, notes: null })]);
    expect(screen.getByText('Customer details were removed by ESS.')).toBeTruthy();
    expect(container.textContent).not.toMatch(/Priya|98765|Chembur/);
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
  });

  it('says nothing of it when an older PYS leaves the field out', () => {
    list([line({ status: 'FULFILLED', priceDueAt: null })]);
    expect(screen.queryByText('Customer details were removed by ESS.')).toBeNull();
    expect(screen.getByText('Priya Shah')).toBeTruthy();
  });

  it('says Late when late', () => {
    list([line({ late: true })]);
    expect(screen.getByText('Late')).toBeTruthy();
  });

  it('lets a whole street line in the area wrap', () => {
    const street = 'Flat 1204 Building Number 7 VeryLongSocietyNameWithNoSpacesAtAllAnywhere Road';
    list([line({ customer: { ...customer, area: street, city: null, pincode: null } })]);
    expect(screen.getByText(street).className).toContain('wrap-anywhere');
  });

  it('says when ESS saved the price, and not otherwise', () => {
    list([quoted()]);
    expect(screen.getByText('Price sent ₹41,500')).toBeTruthy();
    expect(screen.getByText('Free installation.')).toBeTruthy();
    expect(screen.queryByText('Price saved by ESS')).toBeNull();
    cleanup();
    list([quoted({ quote: { total: 41500, note: null, at: AT, via: 'STAFF' } })]);
    expect(screen.getByText('Price saved by ESS')).toBeTruthy();
  });

  it('a not-taken card says the customer details are removed, and has no buttons', () => {
    list([quoted({ status: 'CANCELLED', customer: null, notes: null, quote: { total: 41500, note: null, at: AT, via: 'SELLER' }, closeReason: 'CUSTOMER_NOT_INTERESTED' })]);
    expect(screen.getByText('Customer details are removed when an enquiry is not taken.')).toBeTruthy();
    expect(screen.getByText('Not taken')).toBeTruthy();
    expect(screen.getByText('Reason: Customer not interested')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Call|WhatsApp/ })).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a sold card keeps the customer and has no buttons', () => {
    list([quoted({ status: 'FULFILLED' })]);
    expect(screen.getByText('Sold')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Call Priya Shah' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('sending a price', () => {
  it('sends null as the price time of a first price, reloads, and keeps the message when the card leaves', async () => {
    const { rerender } = list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40,500' } });
    send();
    const done = await screen.findByText('Price sent. The customer gets an email and can see it on the tracking page.');
    expect(sendSellerPrice.mock.calls[0].slice(0, 2)).toEqual(['line-1', null]);
    expect(sendSellerPrice.mock.calls[0][3].get('total')).toBe('40,500');
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(done));
    rerender(<SellerEnquiryList lines={[]} emptyText="No enquiries are waiting for your price." />);
    expect(screen.getByText(/Price sent\. The customer gets an email/)).toBeTruthy();
    click('Dismiss');
    expect(screen.queryByText(/Price sent\. The customer gets an email/)).toBeNull();
  });

  it('changes a price with the price time exactly as loaded', async () => {
    list([quoted()]);
    click('Change price');
    expect(priceBox().value).toBe('41500');
    expect(document.activeElement).toBe(priceBox());
    expect(screen.getByText('The customer gets this price and note by email.')).toBeTruthy();
    fireEvent.change(priceBox(), { target: { value: '39000' } });
    send();
    expect(await screen.findByText('Price updated. The customer gets an email with the new price.')).toBeTruthy();
    expect(sendSellerPrice.mock.calls[0].slice(0, 2)).toEqual(['line-2', AT]);
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
  });

  it('says when nothing changed', async () => {
    sendSellerPrice.mockImplementation(async () => ({ ok: true, unchanged: true }));
    list([quoted()]);
    click('Change price');
    send();
    expect(await screen.findByText('Nothing changed: that is already the price and note sent. No email was sent.')).toBeTruthy();
  });

  it('Cancel and Escape close the change form and give the focus back', async () => {
    list([quoted()]);
    click('Change price');
    fireEvent.keyDown(priceBox(), { key: 'Escape' });
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change price' })));
    click('Change price');
    click('Cancel');
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
    expect(sendSellerPrice).not.toHaveBeenCalled();
  });

  it('checks the price and note first, linking the errors to the fields and focusing the first', () => {
    list([line()]);
    fireEvent.change(noteBox(), { target: { value: 'see www.example.com' } });
    send();
    expect(sendSellerPrice).not.toHaveBeenCalled();
    expect(priceBox().getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(priceBox().getAttribute('aria-describedby')!.split(' ').pop()!)?.textContent).toBe('Enter the price per AC, e.g. 40,500.');
    expect(screen.getByText('Links, email addresses and payment IDs are not allowed in this note.')).toBeTruthy();
    expect(document.activeElement).toBe(priceBox());
  });

  it('shows the field messages from the action', async () => {
    sendSellerPrice.mockImplementation(async () => ({ fields: { note: 'Keep the note to 500 characters or fewer.' } }));
    list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    send();
    expect(await screen.findByText('Keep the note to 500 characters or fewer.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(noteBox()));
    expect(priceBox().value).toBe('40500');
  });

  it('on a changed enquiry says so, offers Reload, and does not reload by itself', async () => {
    sendSellerPrice.mockImplementation(async () => ({ conflict: true, error: 'This enquiry changed, reload it.' }));
    list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    send();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('This enquiry changed, reload it.');
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(router.refresh).not.toHaveBeenCalled();
    click('Reload');
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('The list was reloaded.')));
  });

  it('says the list is loading until the new data is there, then that it was reloaded', async () => {
    sendSellerPrice.mockImplementation(async () => ({ conflict: true, error: 'This enquiry changed, reload it.' }));
    let arrive!: () => void;
    const data = new Promise<void>((r) => (arrive = r));
    function Data({ wait }: { wait: boolean }) {
      if (wait) use(data);
      return null;
    }
    function Screen() {
      // router.refresh() here does what the real one does: it suspends inside the caller's transition until data arrives.
      const [wait, setWait] = useState(false);
      router.refresh.mockImplementation(() => setWait(true));
      return (
        <Suspense>
          <Data wait={wait} />
          <SellerEnquiryList lines={[line()]} emptyText="" />
        </Suspense>
      );
    }
    render(<Screen />);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    send();
    await screen.findByRole('alert');
    await act(async () => {
      click('Reload');
    });
    const notice = screen.getByRole('status');
    expect(notice.textContent).toBe('Loading the latest list.');
    expect(screen.queryByText('The list was reloaded.')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(notice));
    await act(async () => arrive());
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('The list was reloaded.'));
  });

  it('Dismiss removes the message and puts the focus on the page heading', async () => {
    pys({ lines: [line()] });
    await showPage();
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    send();
    await screen.findByRole('status');
    click('Dismiss');
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Your enquiries' }));
  });

  it('closes the change form when a newer price arrives', () => {
    const { rerender } = list([quoted()]);
    click('Change price');
    rerender(<SellerEnquiryList lines={[quoted({ quote: { total: 30000, note: null, at: '2026-12-23T10:00:00+00:00', via: 'STAFF' } })]} emptyText="" />);
    expect(screen.queryByLabelText(/Price per AC/)).toBeNull();
  });

  it.each([
    [{ authError: true }, '/seller/login?expired=1'],
    [{ passwordStep: true }, '/seller/welcome?step=password'],
  ])('%o goes to %s with a full page load', async (state, url) => {
    sendSellerPrice.mockImplementation(async () => state);
    list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    send();
    await waitFor(() => expect(page.replace).toHaveBeenCalledWith(url));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each(['bit.ly/abc', 'goo.gl/x', 'forms.gle/x', 'coolco.shop/pay', 'shop.xyz', 'hxxp://a.app', 'name\uFF20okbank', 'mysite\uFF0Ecom', 'mysite.c\u200Bom', 'mysite\u00AD.in'])(
    'refuses the note %j before sending',
    (note) => {
      list([line()]);
      fireEvent.change(priceBox(), { target: { value: '40500' } });
      fireEvent.change(noteBox(), { target: { value: note } });
      send();
      expect(screen.getByText('Links, email addresses and payment IDs are not allowed in this note.')).toBeTruthy();
      expect(sendSellerPrice).not.toHaveBeenCalled();
    },
  );

  it.each(['1\u00BD ton', 'Rs.500/unit', 'sq.ft/unit', '9 a.m. to 6 p.m.', '\uFF22lue\u200B one'])('sends the note %j as typed', async (note) => {
    list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    fireEvent.change(noteBox(), { target: { value: note } });
    send();
    await waitFor(() => expect(sendSellerPrice).toHaveBeenCalledTimes(1));
    expect(sendSellerPrice.mock.calls[0][3].get('note')).toBe(note);
  });

  it('reloads at once when the account is no longer active, so the details go', async () => {
    sendSellerPrice.mockImplementation(async () => ({ readOnly: true, error: SUSPENDED }));
    list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    send();
    expect((await screen.findByRole('alert')).textContent).toBe(SUSPENDED);
    expect(router.refresh).toHaveBeenCalled();
  });

  it('sends once on a double click', async () => {
    let resolve!: (s: State) => void;
    sendSellerPrice.mockImplementation(() => new Promise<State>((r) => (resolve = r)));
    list([line()]);
    fireEvent.change(priceBox(), { target: { value: '40500' } });
    const button = screen.getByRole('button', { name: 'Send price' });
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(sendSellerPrice).toHaveBeenCalledTimes(1));
    await act(async () => resolve({ ok: true }));
    expect(sendSellerPrice).toHaveBeenCalledTimes(1);
  });
});

describe('sold and not taken', () => {
  it('Sold asks first; No and Escape go back with the focus on Sold', async () => {
    list([quoted()]);
    click('Sold');
    expect(screen.getByText('Mark as sold?')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Yes, mark as sold' })));
    click('No, go back');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sold' })));
    click('Sold');
    fireEvent.keyDown(screen.getByText('Mark as sold?'), { key: 'Escape' });
    expect(screen.queryByText('Mark as sold?')).toBeNull();
    expect(closeSellerEnquiry).not.toHaveBeenCalled();
    // The focus comes back a frame later: wait for it, or it lands in the middle of the next steps.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sold' })));
    click('Sold');
    click('Yes, mark as sold');
    const done = await screen.findByText('Marked as sold.');
    expect(closeSellerEnquiry).toHaveBeenCalledWith('line-2', 'SOLD', {});
    expect(router.refresh).toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(done));
  });

  it('Not taken asks first and offers two reasons, with a note required for Other', async () => {
    list([line()]);
    click('Not taken');
    expect(screen.getByText('Mark as not taken?')).toBeTruthy();
    const reason = screen.getByLabelText(/Why was it not taken/) as HTMLSelectElement;
    expect([...reason.options].map((o) => o.textContent)).toEqual(['Choose a reason', 'Customer not interested', 'Other']);
    click('Yes, mark as not taken');
    expect(screen.getByText('Choose why it was not taken.')).toBeTruthy();
    fireEvent.change(reason, { target: { value: 'OTHER' } });
    click('Yes, mark as not taken');
    expect(screen.getByText('Write a short note for ESS')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText(/Note for ESS/));
    expect(closeSellerEnquiry).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Note for ESS/), { target: { value: 'No stock' } });
    click('Yes, mark as not taken');
    expect(await screen.findByText('Marked as not taken.')).toBeTruthy();
    expect(closeSellerEnquiry).toHaveBeenCalledWith('line-1', 'NOT_TAKEN', { reason: 'OTHER', note: 'No stock' });
  });
  it('a save that fails in passing keeps the confirmation and what was typed', async () => {
    closeSellerEnquiry.mockImplementation(async () => ({ error: "We couldn't reach PYS. It may be waking up — try again in a minute." }));
    list([line()]);
    click('Not taken');
    fireEvent.change(screen.getByLabelText(/Why was it not taken/), { target: { value: 'OTHER' } });
    fireEvent.change(screen.getByLabelText(/Note for ESS/), { target: { value: 'No stock' } });
    click('Yes, mark as not taken');
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect((screen.getByLabelText(/Note for ESS/) as HTMLTextAreaElement).value).toBe('No stock');
  });
});

describe('the not-taken form', () => {
  const reason = () => screen.getByLabelText(/Why was it not taken/) as HTMLSelectElement;
  const essNote = () => screen.getByLabelText(/Note for ESS/) as HTMLTextAreaElement;

  it('takes the reason error away once a reason is chosen', () => {
    list([line()]);
    click('Not taken');
    click('Yes, mark as not taken');
    fireEvent.change(reason(), { target: { value: 'CUSTOMER_NOT_INTERESTED' } });
    expect(screen.queryByText('Choose why it was not taken.')).toBeNull();
    expect(reason().getAttribute('aria-invalid')).toBeNull();
  });

  it('takes the note error away once a note is written, or the reason no longer needs one', () => {
    list([line()]);
    click('Not taken');
    fireEvent.change(reason(), { target: { value: 'OTHER' } });
    click('Yes, mark as not taken');
    fireEvent.change(essNote(), { target: { value: ' ' } });
    expect(screen.getByText('Write a short note for ESS')).toBeTruthy();
    fireEvent.change(essNote(), { target: { value: 'No stock' } });
    expect(screen.queryByText('Write a short note for ESS')).toBeNull();
    fireEvent.change(essNote(), { target: { value: '' } });
    click('Yes, mark as not taken');
    fireEvent.change(reason(), { target: { value: 'CUSTOMER_NOT_INTERESTED' } });
    expect(screen.queryByText('Write a short note for ESS')).toBeNull();
  });
});

describe('the ways into and out of the enquiries page are full page loads', () => {
  const soft = () => [...document.querySelectorAll('a[data-soft]')].map((a) => a.textContent);

  it('the seller menu', () => {
    render(
      <SellerPanelLayout>
        <p />
      </SellerPanelLayout>,
    );
    // six in the menu, four in the bottom bar
    expect(screen.getAllByRole('link')).toHaveLength(10);
    expect(soft()).toEqual([]);
  });

  it("Home's enquiry links", async () => {
    pys({ overview: { enquiries: { waiting: 1, overdue: 0, escalated: 0 } }, lines: [line()] });
    await showHome();
    expect(screen.getByRole('link', { name: 'Give price' })).toBeTruthy();
    expect(soft()).toEqual([]);
  });

  it('the tabs and the pages', async () => {
    pys({ lines: [line()], page: 2, hasMore: true });
    await showPage({ page: '2' });
    expect(screen.getAllByRole('link', { name: /Previous|Next|Waiting|Price sent|Closed/ })).toHaveLength(5);
    expect(soft()).toEqual([]);
  });

  it('other screens using the same tabs and pager still navigate in the client', () => {
    render(
      <>
        <StatusTabs label="x" current="a" tabs={[{ key: 'a', label: 'A', href: '/a' }]} />
        <Pager label="y" page={1} hasMore href={(n) => `/p/${n}`} />
      </>,
    );
    expect(soft()).toEqual(['A', 'Previous', 'Next']);
  });
});

describe('the home page', () => {
  const card = () => screen.getByText('Waiting for your price', { selector: '.p-stat-label' }).closest('a')!;

  it.each([
    [{ waiting: 2, overdue: 1, escalated: 0 }, '2', '1 is late'],
    [{ waiting: 3, overdue: 1, escalated: 2 }, '3', '3 are late'],
    [{ waiting: 1, overdue: 0, escalated: 0 }, '1', 'Send your price'],
    [{ waiting: 0, overdue: 0, escalated: 0 }, '0', 'Nobody is waiting'],
  ])('says %o as %s and "%s", with a link', async (enquiries, value, note) => {
    pys({ overview: { enquiries } });
    await showHome();
    expect(within(card()).getByText(value)).toBeTruthy();
    expect(within(card()).getByText(note)).toBeTruthy();
    expect(card().getAttribute('href')).toBe('/seller/enquiries');
  });

  it('leaves the rest working when /overview fails', async () => {
    pys({ overview: new PysError(500, 'X', 'x'), lines: [line()] });
    await showHome();
    expect(screen.getByRole('heading', { name: 'Hello, CoolCo' })).toBeTruthy();
    expect(screen.getByText('Could not load your ACs')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Give price' })).toBeTruthy();
  });
});
