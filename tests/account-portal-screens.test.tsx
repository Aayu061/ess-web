// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';

// ---- Fakes: the sign-in cookie, notFound, the signed PYS client and the server actions ----
const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined),
    set: (n: string, v: string) => jar.set(n, v),
    delete: (n: string) => jar.delete(n),
  }),
}));
class NotFound extends Error {}
const at = { path: '/account' };
vi.mock('next/navigation', () => ({
  usePathname: () => at.path,
  notFound: () => {
    throw new NotFound('not found');
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
const pysRequest = vi.fn();
vi.mock('@/lib/pys/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pys/client')>()),
  pysRequest: (...a: unknown[]) => pysRequest(...a),
}));
vi.mock('@/app/account/actions', () => ({
  requestCode: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  forgetEndedSession: vi.fn(async () => undefined),
  renewAmc: vi.fn(),
  requestProfileChange: vi.fn(),
  signOutAll: vi.fn(),
}));

import { PysError } from '@/lib/pys/client';
import { ACCOUNT_COOKIE } from '@/lib/account';
import { OverviewScreen } from '@/components/account/screens/overview-screen';
import { AcDetailScreen, AcsScreen } from '@/components/account/screens/ac-screens';
import { AmcDetailScreen, AmcListScreen } from '@/components/account/screens/amc-screens';
import { RequestDetailScreen, RequestsScreen, requestFilter } from '@/components/account/screens/request-screens';
import { ReportScreen, photoAlt } from '@/components/account/screens/report-screen';
import { BillScreen, BillingScreen, UPI_ID, safeUpiLink } from '@/components/account/screens/billing-screens';
import { upiQrPath } from '@/lib/upi-qr';
import { ProfileScreen } from '@/components/account/screens/profile-screen';
import { readFileSync } from 'node:fs';
import { AccountShell } from '@/components/account/portal-ui';
import AccountErrorPage from '@/app/account/error';
import AccountNotFound from '@/app/account/not-found';
import * as fx from './helpers/portal-fixtures';

const TOKEN = 'a'.repeat(43);
const SESSION = { headers: { 'X-PYS-Customer-Session': TOKEN } };

/** Answers per PYS path; an Error value is thrown. Anything else is a 404 like PYS. */
function pys(routes: Record<string, unknown>) {
  pysRequest.mockImplementation(async (_m: string, path: string) => {
    if (!(path in routes)) throw new PysError(404, 'NOT_FOUND', 'Not found');
    const v = routes[path];
    if (v instanceof Error) throw v;
    return v;
  });
}
const show = async (el: Promise<ReactElement>) => render(await el);
const off = () => new PysError(503, 'PORTAL_OFF', 'off');
const ended = () => new PysError(401, 'SESSION_ENDED', 'ended');

beforeEach(() => {
  jar.clear();
  jar.set(ACCOUNT_COOKIE, TOKEN);
  pysRequest.mockReset();
});
afterEach(cleanup);

/** Every screen, with the one PYS path it reads. */
const SCREENS: Array<[string, string, () => Promise<ReactElement>]> = [
  ['overview', '/portal/overview', () => OverviewScreen()],
  ['acs', '/portal/acs', () => AcsScreen()],
  ['ac detail', '/portal/acs/ac1', () => AcDetailScreen({ id: 'ac1' })],
  ['amc', '/portal/amc', () => AmcListScreen()],
  ['amc detail', '/portal/amc/amc1', () => AmcDetailScreen({ id: 'amc1' })],
  ['requests', '/portal/requests?filter=all', () => RequestsScreen({ filter: 'all' })],
  ['request detail', '/portal/requests/SR-2026-0040', () => RequestDetailScreen({ number: 'SR-2026-0040' })],
  ['report', '/portal/reports/RPT-7', () => ReportScreen({ number: 'RPT-7' })],
  ['billing', '/portal/billing', () => BillingScreen()],
  ['bill', '/portal/billing/INV%2F2026%2F9', () => BillScreen({ number: 'INV/2026/9' })],
  ['profile', '/portal/overview', () => ProfileScreen()],
];

describe.each(SCREENS)('%s screen: shared states', (_name, path, screenFn) => {
  it('sends the session cookie to PYS (never a customer id)', async () => {
    pys({ [path]: new PysError(500, 'INTERNAL', 'x') });
    await show(screenFn());
    expect(pysRequest).toHaveBeenCalledWith('GET', path, SESSION);
  });

  it('switched off in PYS → "coming soon"', async () => {
    pys({ [path]: off() });
    await show(screenFn());
    expect(screen.getByRole('heading', { name: 'Customer login is coming soon' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Your account' })).toBeNull();
  });

  it('ended session → the sign-in form with a note, and the old cookie is cleared', async () => {
    pys({ [path]: ended() });
    await show(screenFn());
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/signed out/);
    const { forgetEndedSession } = await import('@/app/account/actions');
    expect(forgetEndedSession).toHaveBeenCalled();
  });

  it('other PYS failures → the friendly error box (mentions waking up)', async () => {
    pys({ [path]: new PysError(503, 'PYS_UNREACHABLE', 'x') });
    await show(screenFn());
    expect(screen.getByRole('alert').textContent).toMatch(/could not load your account[\s\S]*waking up/);
  });

  it('no cookie → sign-in form (after checking accounts are on), without asking for customer data', async () => {
    jar.clear();
    pys({ '/portal/status': { enabled: true } });
    await show(screenFn());
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeTruthy();
    expect(pysRequest).toHaveBeenCalledTimes(1);
    expect(pysRequest).toHaveBeenCalledWith('GET', '/portal/status');
  });
});

describe.each([
  ['ac detail', () => AcDetailScreen({ id: 'other-customers-ac' })],
  ['amc detail', () => AmcDetailScreen({ id: 'x9' })],
  ['request detail', () => RequestDetailScreen({ number: 'SR-9999' })],
  ['report', () => ReportScreen({ number: 'RPT-999' })],
  ['bill', () => BillScreen({ number: 'INV-999' })],
] as const)('%s: not found', (_name, screenFn) => {
  it("PYS 404 (missing or another customer's) → Next notFound()", async () => {
    pys({});
    await expect(screenFn()).rejects.toBeInstanceOf(NotFound);
  });

  it('a malformed id never reaches PYS', async () => {
    pys({});
    const bad = { 'ac detail': () => AcDetailScreen({ id: '../me' }), 'amc detail': () => AmcDetailScreen({ id: 'a b' }) } as Record<string, () => Promise<ReactElement>>;
    if (!bad[_name]) return;
    await expect(bad[_name]()).rejects.toBeInstanceOf(NotFound);
    expect(pysRequest).not.toHaveBeenCalled();
  });
});

describe('Overview', () => {
  it('PYS without the v2 overview (404) falls back to the v1 page from /portal/me', async () => {
    pys({ '/portal/me': { customer: { name: 'Asha', companyName: null, email: null, phone: null, city: null }, acs: [], amc: [], requests: [] } });
    await show(OverviewScreen());
    expect(screen.getByRole('heading', { name: 'Hello, Asha' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your service requests' })).toBeTruthy();
  });
});

describe('My ACs', () => {
  it('lists each AC with words, cover badge and only the last 4 of the serial', async () => {
    pys({ '/portal/acs': fx.acs() });
    await show(AcsScreen());
    expect(screen.getByRole('heading', { name: 'Daikin 1.5 ton Split AC' })).toBeTruthy();
    expect(screen.getByText('AMC covered')).toBeTruthy();
    expect(screen.getByText('••••1234')).toBeTruthy();
    expect(screen.getByText('Last service Sun, 4 Oct 2026')).toBeTruthy();
    expect(screen.getByText(/1 open recommendation$/)).toBeTruthy();
  });

  it('empty: says we add ACs at the first visit, with "Book a service"', async () => {
    pys({ '/portal/acs': fx.acs([]) });
    await show(AcsScreen());
    expect(screen.getByText('No ACs on record yet')).toBeTruthy();
    expect(screen.getByText('We add them at your first visit.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Book a service' }).getAttribute('href')).toBe('/book');
  });
});

describe('AC detail', () => {
  it('shows specs with the full serials, warranty, AMC cover, history and advice', async () => {
    pys({ '/portal/acs/ac1': fx.acDetail() });
    await show(AcDetailScreen({ id: 'ac1' }));
    expect(screen.getByText('IDU-99887761234')).toBeTruthy();
    expect(screen.getByText('Inverter')).toBeTruthy();
    expect(screen.getByText('5 star')).toBeTruthy();
    expect(screen.getByText('Split AC')).toBeTruthy();
    expect(screen.getByText('Under warranty', { selector: 'dd' })).toBeTruthy();
    expect(screen.getByText('1 used, 1 left of 2')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Comprehensive · AMC-0001' }).getAttribute('href')).toBe('/account/amc/amc1');
    const history = screen.getByRole('region', { name: 'Service history' });
    expect(within(history).getByRole('heading', { name: 'Sun, 4 Oct 2026 · Jet service' })).toBeTruthy();
    expect(within(history).getByText('0.5 kg')).toBeTruthy();
    expect(within(history).getByText('Capacitor')).toBeTruthy();
    expect(within(history).getByText('Resolved')).toBeTruthy();
    expect(within(history).getByRole('link', { name: 'View report RPT-7 (2 photos)' }).getAttribute('href')).toBe('/account/reports/RPT-7');
    expect(screen.getByText('Replace the remote batteries')).toBeTruthy();
  });

  it('"Book a service" and "Raise a complaint" for this AC go to /book with the AC in the note', async () => {
    pys({ '/portal/acs/ac1': fx.acDetail() });
    await show(AcDetailScreen({ id: 'ac1' }));
    const book = new URL(screen.getByRole('link', { name: 'Book a service for this AC' }).getAttribute('href')!, 'https://x.test');
    expect(book.pathname).toBe('/book');
    expect(book.searchParams.get('note')).toBe('Service for my Daikin 1.5 ton · Living room. This AC is under my AMC.');
    const complaint = new URL(screen.getByRole('link', { name: 'Raise a complaint for this AC' }).getAttribute('href')!, 'https://x.test');
    expect(complaint.searchParams.get('service')).toBe('SVC-DIAG');
    expect(complaint.searchParams.get('note')).toMatch(/^Complaint about my Daikin 1\.5 ton · Living room\./);
  });

  it('empty history and no AMC read helpfully', async () => {
    pys({ '/portal/acs/ac1': fx.acDetail({ amc: [], history: [], recommendations: [] }) });
    await show(AcDetailScreen({ id: 'ac1' }));
    expect(screen.getByText('No visits on record for this AC yet.')).toBeTruthy();
    expect(screen.getByText(/This AC is not on an AMC/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Open recommendations' })).toBeNull();
  });
});

describe('AMC', () => {
  it('lists current contracts, then previous ones', async () => {
    pys({ '/portal/amc': fx.amcList() });
    await show(AmcListScreen());
    expect(screen.getByRole('link', { name: 'Comprehensive' }).getAttribute('href')).toBe('/account/amc/amc1');
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Visits: 2 of 4 left')).toBeTruthy();
    const old = screen.getByRole('region', { name: 'Previous contracts' });
    expect(within(old).getByText('Expired')).toBeTruthy();
  });

  it('empty: links to AMC plans', async () => {
    pys({ '/portal/amc': fx.amcList([]) });
    await show(AmcListScreen());
    expect(screen.getByRole('link', { name: 'See AMC plans' }).getAttribute('href')).toBe('/amc');
  });

  it('detail: includes with ✓ (and words), visits by type, timeline, Renew form', async () => {
    pys({ '/portal/amc/amc1': fx.amcDetail() });
    await show(AmcDetailScreen({ id: 'amc1' }));
    const inc = screen.getByRole('region', { name: 'What is included' });
    expect(inc.textContent).toContain('Gas charging: included');
    expect(inc.textContent).toContain('Spare parts: not included');
    expect(screen.getByText('2 used, 2 left of 4')).toBeTruthy();
    expect(screen.getByText('Dry service 1 of 2 · Jet service 1 of 2')).toBeTruthy();
    const tl = screen.getByRole('list', { name: 'Visit timeline' });
    expect(within(tl).getByText('Done')).toBeTruthy();
    expect(within(tl).getByText('Upcoming')).toBeTruthy();
    expect(within(tl).getByText('Planned')).toBeTruthy();
    expect(within(tl).getByText('Feb 2027')).toBeTruthy();
    expect(within(tl).getByText('Tue, 1 Dec 2026, 11:00 am · Technician: Ravi')).toBeTruthy();
    expect(within(tl).getByRole('link', { name: 'View report RPT-5' })).toBeTruthy();
    expect(screen.getByText('₹7,998.00')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask to renew this AMC' })).toBeTruthy();
  });

  it('detail: renewal already asked for, or not yet open', async () => {
    pys({ '/portal/amc/amc1': fx.amcDetail({ canRenew: false, renewalRequestedAt: '2026-11-25T10:00:00Z' }) });
    await show(AmcDetailScreen({ id: 'amc1' }));
    expect(screen.getByText(/You asked to renew on Wed, 25 Nov 2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask to renew this AMC' })).toBeNull();
    cleanup();
    pys({ '/portal/amc/amc1': fx.amcDetail({ canRenew: false }) });
    await show(AmcDetailScreen({ id: 'amc1' }));
    expect(screen.getByText(/from 30 days before the end date/)).toBeTruthy();
  });
});

describe('Service history', () => {
  it('filter chips mark the current filter; a bad ?filter= means all', async () => {
    expect(requestFilter('open')).toBe('open');
    expect(requestFilter(['completed'])).toBe('completed');
    expect(requestFilter('drop table')).toBe('all');
    pys({ '/portal/requests?filter=open': fx.requests() });
    await show(RequestsScreen({ filter: 'open' }));
    const chips = screen.getByRole('navigation', { name: 'Show requests' });
    expect(within(chips).getByRole('link', { name: 'Open' }).getAttribute('aria-current')).toBe('page');
    expect(within(chips).getByRole('link', { name: 'Completed' }).getAttribute('href')).toBe('/account/requests?filter=completed');
    expect(screen.getByRole('link', { name: 'Breakdown · SR-2026-0042' }).getAttribute('href')).toBe('/account/requests/SR-2026-0042');
    expect(screen.getByText('Visit booked')).toBeTruthy();
  });

  it('empty open list', async () => {
    pys({ '/portal/requests?filter=open': fx.requests([]) });
    await show(RequestsScreen({ filter: 'open' }));
    expect(screen.getByText('No open requests')).toBeTruthy();
  });

  it('request detail: timeline, visits, reports and the bill', async () => {
    pys({ '/portal/requests/SR-2026-0040': fx.requestDetail() });
    await show(RequestDetailScreen({ number: 'SR-2026-0040' }));
    expect(screen.getByRole('heading', { name: 'General service · SR-2026-0040' })).toBeTruthy();
    const steps = screen.getByRole('region', { name: 'Progress' });
    expect(within(steps).getByText('Technician assigned')).toBeTruthy();
    expect(within(steps).getByText('Sun, 4 Oct 2026, 2:00 pm')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Report RPT-7' }).getAttribute('href')).toBe('/account/reports/RPT-7');
    expect(screen.getByRole('link', { name: 'Invoice INV/2026/7' }).getAttribute('href')).toBe('/account/billing/INV%2F2026%2F7');
    expect(screen.getByText('Paid')).toBeTruthy();
  });

  it('request detail with no visit, report or bill yet', async () => {
    pys({ '/portal/requests/SR-2026-0040': fx.requestDetail({ visits: [], reports: [], bill: null, timeline: [] }) });
    await show(RequestDetailScreen({ number: 'SR-2026-0040' }));
    expect(screen.getByText(/No visit booked yet/)).toBeTruthy();
    expect(screen.getByText(/report shows here after the visit/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Bill' })).toBeNull();
  });
});

describe('Service report', () => {
  it('shows the customer copy with photos (alt text with date), parts table and a Print button', async () => {
    pys({ '/portal/reports/RPT-7': fx.report() });
    await show(ReportScreen({ number: 'RPT-7' }));
    expect(screen.getByRole('heading', { name: 'Service report RPT-7' })).toBeTruthy();
    expect(screen.getByText('11:00 am to 12:15 pm')).toBeTruthy();
    expect(screen.getByText('Jet service')).toBeTruthy();
    const before = screen.getByRole('img', { name: 'Before service photo, 4 Oct 2026' });
    expect(before.getAttribute('loading')).toBe('eager'); // loaded at once, so Print / Save as PDF includes the photos
    expect(before.closest('a')!.getAttribute('href')).toMatch(/^https:\/\/abc\.supabase\.co\//);
    expect(before.closest('a')!.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('img', { name: 'After service photo, 4 Oct 2026' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Part' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print / Save as PDF' })).toBeTruthy();
  });

  it('numbers photos of one kind; drops anything that is not an https link', async () => {
    expect(photoAlt('BEFORE', '2026-10-04', 2, 3)).toBe('Before service photo 2, 4 Oct 2026');
    pys({ '/portal/reports/RPT-7': fx.report({ photos: [{ kind: 'BEFORE', url: 'javascript:alert(1)', expiresAt: '' }] }) });
    await show(ReportScreen({ number: 'RPT-7' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Photos' })).toBeNull();
  });

  it('Print button calls the browser print', async () => {
    pys({ '/portal/reports/RPT-7': fx.report() });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await show(ReportScreen({ number: 'RPT-7' }));
    screen.getByRole('button', { name: 'Print / Save as PDF' }).click();
    expect(print).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('Billing', () => {
  it('totals at the top and every bill with its status in words', async () => {
    pys({ '/portal/billing': fx.billing() });
    await show(BillingScreen());
    expect(screen.getByText('Total due').nextSibling?.textContent).toBe('₹7,998.00');
    expect(screen.getByText('₹1,180.00')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Invoice INV/2026/9' }).getAttribute('href')).toBe('/account/billing/INV%2F2026%2F9');
    expect(screen.getByText('Due')).toBeTruthy();
    expect(screen.getByText('Paid')).toBeTruthy();
  });

  it('empty', async () => {
    pys({ '/portal/billing': fx.billing([]) });
    await show(BillingScreen());
    expect(screen.getByText('No bills yet')).toBeTruthy();
  });

  it('invoice (S11c): another state shows IGST only', async () => {
    pys({
      '/portal/billing/INV%2F2026%2F9': fx.bill({
        total: 1280,
        tax: { treatment: 'EXCLUSIVE', ratePercent: 28, supplyType: 'INTER', taxable: 1000, cgst: 0, sgst: 0, igst: 280, legacy: false },
      }),
    });
    await show(BillScreen({ number: 'INV/2026/9' }));
    const amounts = screen.getByRole('table', { name: 'Invoice amounts' });
    expect(within(amounts).getByRole('rowheader', { name: 'IGST (28%)' })).toBeTruthy();
    expect(within(amounts).getByText('₹280.00')).toBeTruthy();
    expect(within(amounts).queryByRole('rowheader', { name: /CGST|SGST/ })).toBeNull();
    expect(within(amounts).getByRole('rowheader', { name: 'Total (incl. GST)' })).toBeTruthy();
  });

  it('invoice (S11c): a bill without GST shows no tax lines at all', async () => {
    pys({
      '/portal/billing/INV%2F2026%2F9': fx.bill({
        total: 750,
        tax: { treatment: 'NONE', ratePercent: 0, supplyType: null, taxable: 750, cgst: 0, sgst: 0, igst: 0, legacy: false },
      }),
    });
    await show(BillScreen({ number: 'INV/2026/9' }));
    const amounts = screen.getByRole('table', { name: 'Invoice amounts' });
    expect(within(amounts).queryByText(/CGST|SGST|IGST|taxable value/)).toBeNull();
    expect(within(amounts).getByRole('rowheader', { name: 'Total (no GST)' })).toBeTruthy();
  });

  it('invoice: business, customer, GST breakdown, masked payment refs, balance, Print and Pay by UPI', async () => {
    pys({ '/portal/billing/INV%2F2026%2F9': fx.bill() });
    await show(BillScreen({ number: 'INV/2026/9' }));
    expect(screen.getByRole('heading', { name: 'Tax Invoice & Payment Receipt' })).toBeTruthy();
    expect(screen.getByText('GSTIN: 27ABCDE1234F1Z5')).toBeTruthy();
    expect(screen.getByText('Customer code: C-0007')).toBeTruthy();
    expect(screen.getByText('Rao Traders')).toBeTruthy();
    expect(screen.getByText('GSTIN: 27AAPFU0939F1ZV')).toBeTruthy();
    const amounts = screen.getByRole('table', { name: 'Invoice amounts' });
    expect(within(amounts).getByRole('rowheader', { name: 'CGST (9%)' })).toBeTruthy();
    expect(within(amounts).getByRole('rowheader', { name: 'SGST (9%)' })).toBeTruthy();
    expect(within(amounts).queryByRole('rowheader', { name: /IGST/ })).toBeNull();
    expect(within(amounts).getByText('₹6,777.97')).toBeTruthy();
    expect(within(amounts).getByText('₹610.02')).toBeTruthy();
    expect(within(amounts).getByText('₹610.01')).toBeTruthy();
    expect(within(amounts).getByText('₹5,998.00')).toBeTruthy();
    const pays = screen.getByRole('table', { name: 'Payments received for this invoice' });
    expect(within(pays).getAllByText('••••4321')).toHaveLength(2);
    expect(within(pays).getByText('UPI (reversed)')).toBeTruthy();
    expect(within(pays).getByText('-₹500.00')).toBeTruthy();
    expect(screen.getByText('Part paid')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print / Save as PDF' })).toBeTruthy();
    const pay = screen.getByRole('link', { name: 'Pay ₹5,998.00 by UPI' });
    expect(pay.getAttribute('href')).toBe(fx.bill().bill.upiLink);
    expect(screen.getByText(/staff confirm each payment/)).toBeTruthy();
    // The code is drawn from the pay link (so it carries the amount), and is on the printed bill too.
    const qr = screen.getByRole('img', { name: /UPI QR code to pay ₹5,998.00 to Extreme Sales & Services, UPI ID 7977805245-1@okbizaxis/ });
    expect(qr.querySelector('path')!.getAttribute('d')).toBe(upiQrPath(fx.bill().bill.upiLink!)!.d);
    expect(qr.closest('.no-print')).toBeNull();
    expect(pay.className).toContain('no-print');
    const check = screen.getByText(/so we can match your payment/).closest('ul')!;
    expect(check.textContent).toContain('₹5,998.00');
    expect(check.textContent).toContain('INV/2026/9');
    expect(screen.queryByText(/coming soon/)).toBeNull();
  });

  it('the UPI ID shown is the one PYS puts in its pay link (buildUpiPayLink)', () => {
    expect(UPI_ID).toBe('7977805245-1@okbizaxis');
  });

  it('no Pay by UPI when nothing is due, or the link is not a UPI link', async () => {
    pys({ '/portal/billing/INV-1': fx.bill({ number: 'INV-1', balance: 0, status: 'PAID', upiLink: null }) });
    await show(BillScreen({ number: 'INV-1' }));
    expect(screen.queryByRole('heading', { name: 'Pay by UPI' })).toBeNull();
    cleanup();
    pys({ '/portal/billing/INV-1': fx.bill({ number: 'INV-1', balance: 0, upiLink: 'upi://pay?pa=x@y&am=1' }) });
    await show(BillScreen({ number: 'INV-1' }));
    expect(screen.queryByRole('heading', { name: 'Pay by UPI' })).toBeNull();
    cleanup();
    pys({ '/portal/billing/INV-1': fx.bill({ number: 'INV-1', upiLink: 'https://evil.example/pay' }) });
    await show(BillScreen({ number: 'INV-1' }));
    expect(screen.queryByRole('heading', { name: 'Pay by UPI' })).toBeNull();
    expect(safeUpiLink('upi://pay?pa=ess@okaxis&am=1.00')).toBe('upi://pay?pa=ess@okaxis&am=1.00');
    expect(safeUpiLink('javascript:alert(1)')).toBeNull();
  });
});

describe('Profile', () => {
  it('shows details (read only), the change request form and both sign-out options', async () => {
    pys({ '/portal/overview': fx.overview() });
    await show(ProfileScreen());
    expect(screen.getByText('asha@example.com')).toBeTruthy();
    expect(screen.getByLabelText(/^What should we change\?/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out of all devices' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /email/i })).toBeNull();
  });
});

const matchNothing = () => {
  window.matchMedia = (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};

/** A whole account page, as the address shows it. */
async function page(address: string, title: string, el: Promise<ReactElement>) {
  matchNothing();
  at.path = address;
  return render(await AccountShell({ title, crumbs: [{ href: address, label: title }], children: await el }));
}

/** [address, h1, menu item, PYS answers, screen] */
const PAGES: Array<[string, string, string, Record<string, unknown>, () => Promise<ReactElement>]> = [
  ['/account/acs', 'My ACs', 'My ACs', { '/portal/acs': fx.acs() }, () => AcsScreen()],
  ['/account/acs/ac1', 'AC details', 'My ACs', { '/portal/acs/ac1': fx.acDetail() }, () => AcDetailScreen({ id: 'ac1' })],
  ['/account/amc', 'Your AMC', 'AMC', { '/portal/amc': fx.amcList() }, () => AmcListScreen()],
  ['/account/amc/amc1', 'AMC contract', 'AMC', { '/portal/amc/amc1': fx.amcDetail() }, () => AmcDetailScreen({ id: 'amc1' })],
  ['/account/requests', 'Service history', 'Service history', { '/portal/requests?filter=all': fx.requests() }, () => RequestsScreen({ filter: 'all' })],
  ['/account/requests/SR-2026-0040', 'Service request', 'Service history', { '/portal/requests/SR-2026-0040': fx.requestDetail() }, () => RequestDetailScreen({ number: 'SR-2026-0040' })],
  ['/account/reports/RPT-7', 'Service report', 'Service history', { '/portal/reports/RPT-7': fx.report() }, () => ReportScreen({ number: 'RPT-7' })],
  ['/account/billing', 'Billing', 'Bills', { '/portal/billing': fx.billing() }, () => BillingScreen()],
  ['/account/billing/INV-1', 'Invoice', 'Bills', { '/portal/billing/INV-1': fx.bill({ number: 'INV-1' }) }, () => BillScreen({ number: 'INV-1' })],
  ['/account/profile', 'Your profile', 'Profile', { '/portal/overview': fx.overview() }, () => ProfileScreen()],
];

describe('new look: every account page', () => {
  it.each(PAGES)('%s has one h1, its menu item marked current, no old tab bar and nothing straight on the photo', async (address, title, item, routes, el) => {
    pys(routes);
    const { container } = await page(address, title, el());
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // The title is said once: no second heading with the same words.
    expect(screen.getAllByRole('heading', { name: title })).toHaveLength(1);
    const nav = screen.getByRole('navigation', { name: 'Your account' });
    expect(within(nav).getByRole('link', { name: item }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getAllByRole('link', { current: 'page' })).toHaveLength(1);
    expect(container.querySelector('.glass, .tabbar, nav[aria-label="Your account"] + nav')).toBeNull();
    const main = container.querySelector('main')!;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const loose: string[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent!.trim();
      if (text && !n.parentElement!.closest('.p-card, .p-btn, .p-btn-quiet, .sr-only')) loose.push(text);
    }
    expect(loose).toEqual([]);
  });

  it('the older account page (PYS without the overview) is on cards too', async () => {
    pys({ '/portal/me': { customer: { name: 'Asha', companyName: null, email: null, phone: null, city: null }, acs: [], amc: [], requests: [] } });
    const { container } = render(await OverviewScreen());
    expect(container.querySelector('.glass')).toBeNull();
    for (const heading of screen.getAllByRole('heading')) expect(heading.closest('.p-card')).toBeTruthy();
  });

  it.each(PAGES.filter(([a]) => a === '/account/reports/RPT-7' || a === '/account/billing/INV-1'))(
    '%s prints without the menu, bottom bar and photo',
    async (address, title, _item, routes, el) => {
      pys(routes);
      const { container } = await page(address, title, el());
      // Screen-only parts.
      for (const b of screen.getAllByRole('button', { name: 'Print / Save as PDF' })) expect(b.closest('.no-print')).toBeTruthy();
      expect(container.querySelector('.p-side')!.classList.contains('p-menu')).toBe(true);
      expect(container.querySelector('.p-bar')!.classList.contains('p-menu')).toBe(true);
      expect(container.querySelector('.p-photo')).toBeTruthy();
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).closest('.no-print')).toBeTruthy();
      for (const a of within(container.querySelector('main')!).getAllByRole('link')) {
        if (/^(← )?(All bills|Request SR)/.test(a.textContent!)) expect(a.closest('.no-print')).toBeTruthy();
      }
      const css = readFileSync('src/app/portal.css', 'utf8');
      expect(css).toMatch(/\.portal \.p-menu \{\s*display: none !important;/);
      expect(css).toMatch(/\.portal \.p-top,\s*\.portal \.p-photo \{\s*display: none !important;/);
      expect(css).toMatch(/@media print \{\s*\.portal \{\s*--base: #ffffff !important;[\s\S]*--ink: #111111 !important;/);
      expect(css).toMatch(/Account pages[\s\S]*@media print \{[\s\S]*\.p-grid \{\s*display: block;/);
    },
  );
});

describe('new look: error and not-found pages', () => {
  it('keep the account menu, with one h1 and one main', async () => {
    matchNothing();
    at.path = '/account/billing';
    const reset = vi.fn();
    const error = render(<AccountErrorPage error={new Error('x')} reset={reset} />);
    expect(screen.getByRole('navigation', { name: 'Your account' })).toBeTruthy();
    expect(error.container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'We could not load your account' }).closest('.p-card')).toBeTruthy();
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(reset).toHaveBeenCalled();
    cleanup();

    at.path = '/account/acs/nope';
    // AccountNotFound returns the frame, which waits for the cookie: render its shell directly.
    const frame = AccountNotFound() as ReactElement<{ title: string; children: ReactElement }>;
    render(await AccountShell({ title: frame.props.title, children: frame.props.children }));
    expect(screen.getByRole('navigation', { name: 'Your account' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to your account' }).className).toContain('p-btn');
  });
});
