// @vitest-environment jsdom
/** The customer account home (new look): what it shows from the overview, the ACs and the requests. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';

const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined) }),
}));
const pysRequest = vi.fn();
vi.mock('@/lib/pys/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pys/client')>()),
  pysRequest: (...a: unknown[]) => pysRequest(...a),
}));
vi.mock('@/lib/data', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/data')>();
  return { ...real, getSiteBasics: async () => ({ identity: real.FALLBACK_IDENTITY, hero: real.FALLBACK_HERO }) };
});
vi.mock('@/app/account/actions', () => ({ signOut: vi.fn(), requestCode: vi.fn(), signIn: vi.fn(), forgetEndedSession: vi.fn(async () => undefined) }));

import { OverviewScreen } from '@/components/account/screens/overview-screen';
import { ACCOUNT_COOKIE } from '@/lib/account';
import { PysError } from '@/lib/pys/client';
import * as fx from './helpers/portal-fixtures';

const ACS = '/portal/acs';
const OVERVIEW = '/portal/overview';
const REQUESTS = '/portal/requests?filter=all';
const down = () => new PysError(503, 'PYS_UNREACHABLE', 'x');

/** Answers per PYS path; an Error value is thrown. */
async function home(routes: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = { [OVERVIEW]: fx.overview(), [ACS]: fx.acs(), [REQUESTS]: fx.requests(), ...routes };
  pysRequest.mockImplementation(async (_m: string, path: string) => {
    const v = answers[path];
    if (v instanceof Error) throw v;
    return v;
  });
  return render(await OverviewScreen());
}
/** The card under this heading. */
const panel = (name: string) => within(screen.getByRole('heading', { name }).closest('section')!);
const link = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href');
const quiet = { nextVisit: null, amc: null, billing: { amountDue: 0, unpaidBills: 0 }, openRequests: 0, alerts: [] };

beforeEach(() => {
  jar.clear();
  jar.set(ACCOUNT_COOKIE, 'a'.repeat(43));
  pysRequest.mockReset();
});
afterEach(cleanup);

describe('account home', () => {
  it('greets and keeps the four quick actions and WhatsApp help', async () => {
    await home();
    expect(screen.getByRole('heading', { name: 'Hello, Asha Rao' })).toBeTruthy();
    expect(link(/^Book a service/)).toBe('/book');
    expect(link(/^Raise a complaint/)).toBe('/book?service=SVC-DIAG');
    expect(link(/^AMC plans/)).toBe('/amc');
    expect(link(/^Track a request/)).toBe('/track');
    expect(link('WhatsApp')).toBe('https://wa.me/917977805245');
    expect(screen.getByText('Mon–Sat, 9:00 am – 6:30 pm')).toBeTruthy();
  });

  it('new customer: "Welcome to your ESS account" and Book a service; no Things to look at, no Service history', async () => {
    await home({ [OVERVIEW]: fx.overview(quiet), [ACS]: fx.acs([]), [REQUESTS]: fx.requests([]) });
    expect(screen.getByText(/^Welcome to your ESS account/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /^Book a service/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'Things to look at' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Service history' })).toBeNull();
    expect(screen.getByText('No active AMC')).toBeTruthy();
    expect(screen.getByText('Nothing to pay')).toBeTruthy();
    expect(screen.getByText('No ACs here yet')).toBeTruthy();
  });

  it('next visit shows its date, time and technician first name; no time shows the date only', async () => {
    await home();
    expect(screen.getByRole('heading', { name: 'Tue, 1 Dec 2026, 11:00 am' })).toBeTruthy();
    expect(screen.getByText('Technician: Ravi')).toBeTruthy();
    expect(link('See this visit')).toBe('/account/requests/SR-2026-0042');
    expect(link('Call ESS')).toBe('tel:+917977805245');
    cleanup();
    await home({ [OVERVIEW]: fx.overview({ nextVisit: { ...fx.overview().nextVisit!, startTime: null } }) });
    expect(screen.getByRole('heading', { name: 'Tue, 1 Dec 2026' })).toBeTruthy();
  });

  it('steps: matching request found, its status is marked', async () => {
    await home();
    const steps = within(screen.getByRole('list', { name: 'Where your visit is' }));
    expect(steps.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Request received', 'Approved', 'Visit booked', 'Work done']);
    expect(steps.getByText('Visit booked').closest('li')!.getAttribute('aria-current')).toBe('step');
  });

  it.each([
    [1, 'Request received'],
    [2, 'Approved'],
    [3, 'Visit booked'],
    [5, 'Visit booked'],
    [6, 'Work done'],
  ])('steps: PYS step %i is "%s"', async (step, label) => {
    const request = fx.requests().requests[0];
    await home({ [REQUESTS]: fx.requests([{ ...request, status: { ...request.status, step } }]) });
    const now = screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-current') === 'step');
    expect(now.map((li) => li.textContent)).toEqual([label]);
  });

  it('steps: a cancelled request has none', async () => {
    const request = fx.requests().requests[0];
    await home({ [REQUESTS]: fx.requests([{ ...request, status: { ...request.status, tone: 'danger' } }]) });
    expect(screen.queryByRole('list', { name: 'Where your visit is' })).toBeNull();
  });

  it('open request without a visit: says so and leads to it, not to a second booking', async () => {
    await home({ [OVERVIEW]: fx.overview({ ...quiet, openRequests: 1 }) });
    const card = panel('Hello, Asha Rao');
    expect(card.getByText('We have your request. No visit is booked yet.')).toBeTruthy();
    expect(card.getByRole('link', { name: 'See your request' }).getAttribute('href')).toBe('/account/requests?filter=open');
    expect(card.queryByRole('link', { name: 'Book a service' })).toBeNull();
    cleanup();
    await home({ [OVERVIEW]: fx.overview({ ...quiet, openRequests: 2 }) });
    expect(link('See your requests')).toBe('/account/requests?filter=open');
  });

  it.each([
    ['not found', fx.requests([])],
    ['the requests cannot be read', down()],
  ])('steps: request %s, no steps but the visit still shows', async (_why, answer) => {
    await home({ [REQUESTS]: answer });
    expect(screen.queryByRole('list', { name: 'Where your visit is' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Tue, 1 Dec 2026, 11:00 am' })).toBeTruthy();
  });

  it('AMC: visits left, a bar, the end date and a way to the contract', async () => {
    await home();
    const amc = panel('Your AMC');
    expect(amc.getByText('2 of 4 left')).toBeTruthy();
    expect(amc.getByRole('img', { name: '2 of 4 visits done' }).children).toHaveLength(4);
    expect(amc.getByRole('link', { name: 'See your AMC' }).getAttribute('href')).toBe('/account/amc/amc1');
  });

  it('totalVisits null does not show "of null" or an empty bar', async () => {
    await home({ [OVERVIEW]: fx.overview({ amc: { ...fx.overview().amc!, totalVisits: null, visitsLeft: null } }) });
    const amc = panel('Your AMC');
    expect(amc.getByText('2 used')).toBeTruthy();
    expect(amc.queryByRole('img')).toBeNull();
    expect(document.body.textContent).not.toContain('null');
  });

  it('unpaid bill shows the amount and "View the bill"; amountDue 0 shows "Nothing to pay"', async () => {
    await home({ [OVERVIEW]: fx.overview({ alerts: [{ kind: 'BILL_DUE', text: 'A bill is due', link: { kind: 'bill', id: 'INV/2026/9' } }] }) });
    const bills = panel('Bills');
    expect(bills.getByText('₹7,998.00')).toBeTruthy();
    expect(bills.getByRole('link', { name: 'View the bill' }).getAttribute('href')).toBe('/account/billing/INV%2F2026%2F9');
    expect(bills.getByRole('link', { name: 'See all bills' }).getAttribute('href')).toBe('/account/billing');
    cleanup();
    await home({ [OVERVIEW]: fx.overview({ billing: { amountDue: 0, unpaidBills: 0 } }) });
    expect(panel('Bills').getByText('Nothing to pay')).toBeTruthy();
  });

  it('things to look at: every alert with its action', async () => {
    await home({ [OVERVIEW]: fx.overview({ alerts: [...fx.overview().alerts, { kind: 'AMC_EXPIRED', text: 'An AMC ended', link: null }] }) });
    const todo = panel('Things to look at');
    expect(todo.getByRole('link', { name: 'Renew your AMC' }).getAttribute('href')).toBe('/account/amc/amc1');
    expect(todo.getByRole('link', { name: 'See the advice' }).getAttribute('href')).toBe('/account/reports/RPT-7');
    expect(todo.getByText('An AMC ended')).toBeTruthy();
    expect(todo.getByRole('link', { name: 'Contact ESS' }).getAttribute('href')).toBe('/contact');
  });

  it('My ACs shows the first three, and Service history the first three requests with a report', async () => {
    const ac = fx.acs().acs[0];
    const request = fx.requests().requests[0];
    await home({
      [ACS]: fx.acs(['One', 'Two', 'Three', 'Four'].map((room, i) => ({ ...ac, id: `ac${i}`, room }))),
      [REQUESTS]: fx.requests([request, ...[1, 2, 3, 4].map((n) => ({ ...request, number: `SR-${n}`, hasReport: true }))]),
    });
    const acs = panel('My ACs');
    expect(acs.getAllByRole('listitem')).toHaveLength(3);
    expect(acs.getAllByText('AMC covered')).toHaveLength(3);
    expect(acs.queryByText('Four')).toBeNull();
    // The request's status in words, not only the green tick.
    expect(panel('Service history').getAllByText('Visit booked, Tue, 1 Dec 2026')).toHaveLength(3);
    expect(panel('Service history').getAllByRole('link', { name: 'See report' }).map((a) => a.getAttribute('href'))).toEqual(
      ['SR-1', 'SR-2', 'SR-3'].map((n) => `/account/requests/${n}`),
    );
    expect(panel('Service history').getAllByRole('link', { name: 'See report' }).map((a) => a.className)).toEqual(Array(3).fill('p-btn-quiet'));
  });

  it('/portal/acs fails: that panel says it could not load, the rest of the page shows', async () => {
    await home({ [ACS]: down() });
    expect(panel('My ACs').getByText('Could not load your ACs')).toBeTruthy();
    expect(panel('Your AMC').getByText('2 of 4 left')).toBeTruthy();
  });

  it('/portal/requests fails: the history panel says so', async () => {
    await home({ [REQUESTS]: down() });
    expect(panel('Service history').getByText('Could not load your service history')).toBeTruthy();
  });

  it('/portal/overview fails or the session ended: the same messages as today', async () => {
    await home({ [OVERVIEW]: down() });
    expect(screen.getByRole('alert').textContent).toMatch(/could not load your account[\s\S]*waking up/);
    cleanup();
    await home({ [OVERVIEW]: new PysError(401, 'SESSION_ENDED', 'ended') });
    expect(screen.getByRole('status').textContent).toMatch(/signed out/);
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeTruthy();
  });
});
