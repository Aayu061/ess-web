// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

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
  getMe: () => adminRequest('GET', '/me'),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin' }) }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  unstable_rethrow: () => {},
}));

import { getAdminInsights } from '@/lib/admin/insights';
import { PysError } from '@/lib/pys/client';
import { DoFirst, EnquirySteps, MostAsked, OverviewCards, RecentActivity, RequestCharts } from '@/components/admin/overview-view';
import { NeedPriceBadge, ToApproveBadge } from '@/components/admin/menu-badges';
import AdminAuthLayout from '@/app/admin/(auth)/layout';

const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10));
const zeros = () => days.map(() => 0);
const kinds = (service = 0, newAc = 0, amc = 0, message = 0) => ({ service, newAc, amc, message });

function insights(over: Record<string, unknown> = {}) {
  return {
    days,
    requests: { service: days.map((_, i) => i % 3), newAc: days.map((_, i) => i % 2) },
    kinds: { week: kinds(24, 9, 5, 3), month: kinds(80, 30, 12, 8) },
    week: { now: 41, before: 35 },
    needPrice: { total: 3, late: 1 },
    steps: { asked: 33, sentToSeller: 27, priced: 24, sold: 9 },
    topProducts: [{ id: 'p1', name: 'Daikin 2 ton', photoUrl: null, count: 7 }],
    activity: [
      { id: 'a1', at: '2026-12-29T04:00:00Z', action: 'ESS_ENQUIRY_QUOTED', subject: 'WEB-0143' },
      { id: 'a2', at: '2026-12-29T03:00:00Z', action: 'SOMETHING_NEW', subject: 'secret' },
      { id: 'a3', at: '2026-12-29T02:00:00Z', action: 'ESS_CONTENT_PUBLISHED', subject: null },
    ],
    ...over,
  };
}
const EMPTY = insights({
  requests: { service: zeros(), newAc: zeros() },
  kinds: { week: kinds(), month: kinds() },
  week: { now: 0, before: 0 },
  needPrice: { total: 0, late: 0 },
  steps: { asked: 0, sentToSeller: 0, priced: 0, sold: 0 },
  topProducts: [],
  activity: [],
});
const overview = (over: Record<string, unknown> = {}) => ({
  requests: { pendingReview: 2, last24Hours: 3, sellerInterestPending: 0 },
  products: { total: 16, published: 12 },
  content: { blocksWithUnpublishedChanges: 0 },
  enquiries: { overdue: 0, escalate: 0 },
  changeRequests: 0,
  ...over,
});
const me = (role: 'ESS_ADMIN' | 'ESS_STAFF') => ({ roles: [role], isPysAdmin: false, name: 'Asha', email: null });

beforeEach(() => {
  answers.clear();
  adminRequest.mockClear();
  answers.set('/me', me('ESS_ADMIN'));
  answers.set('/overview', overview());
  answers.set('/insights', insights());
  answers.set('/enquiries', { enquiries: [{ status: 'QUOTE_PENDING' }, { status: 'QUOTED' }] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = async (el: Promise<ReactNode>) => render((await el) as ReactElement);
const card = (label: string) => screen.getByText(label).closest('.p-card') as HTMLElement;
const panel = (title: string) => screen.getByRole('heading', { name: title }).closest('section')!;

describe('getAdminInsights', () => {
  it('gives the answer when it is right', async () => {
    expect((await getAdminInsights())?.week).toEqual({ now: 41, before: 35 });
  });
  it.each([
    ['an older PYS (404)', new PysError(404, 'NOT_FOUND', 'Not found')],
    ['a timeout', new PysError(503, 'PYS_UNREACHABLE', 'down')],
  ])('is null for %s', async (_name, error) => {
    answers.set('/insights', error);
    expect(await getAdminInsights()).toBeNull();
  });
  it('is null when "steps" is missing, and nothing crashes', async () => {
    answers.set('/insights', insights({ steps: undefined }));
    expect(await getAdminInsights()).toBeNull();
    await show(EnquirySteps());
    expect(screen.getByText('Could not load from enquiry to sale')).toBeTruthy();
  });
});

describe('the four cards', () => {
  it('shows the numbers, each opening its page', async () => {
    await show(OverviewCards());
    expect(within(card('Need your price')).getByText('3')).toBeTruthy();
    expect(within(card('Need your price')).getByText('1 is late')).toBeTruthy();
    expect(within(card('Requests this week')).getByText('41')).toBeTruthy();
    expect(within(card('To approve')).getByText('2')).toBeTruthy();
    expect(within(card('Products shown')).getByText('12')).toBeTruthy();
    expect(within(card('Products shown')).getByText('4 hidden')).toBeTruthy();
    expect(card('Need your price').getAttribute('href')).toBe('/admin/enquiries');
  });

  it.each([
    [41, 35, '6 more than the week before'],
    [3, 5, '2 fewer than the week before'],
    [4, 4, 'Same as the week before'],
  ])('week %i after %i says "%s"', async (now, before, text) => {
    answers.set('/insights', insights({ week: { now, before } }));
    await show(OverviewCards());
    expect(within(card('Requests this week')).getByText(text)).toBeTruthy();
  });

  it('counts change requests in To approve for ESS Admin only', async () => {
    answers.set('/overview', overview({ changeRequests: 3 }));
    await show(OverviewCards());
    expect(within(card('To approve')).getByText('5')).toBeTruthy();
    cleanup();
    answers.set('/me', me('ESS_STAFF'));
    await show(OverviewCards());
    expect(within(card('To approve')).getByText('2')).toBeTruthy();
  });

  it('To approve opens the change requests when only those wait', async () => {
    const none = { pendingReview: 0, last24Hours: 0, sellerInterestPending: 0 };
    answers.set('/overview', overview({ requests: none, changeRequests: 3 }));
    await show(OverviewCards());
    expect(card('To approve').getAttribute('href')).toBe('/admin/sellers/changes');
    cleanup();
    answers.set('/overview', overview({ requests: none }));
    await show(OverviewCards());
    expect(card('To approve').getAttribute('href')).toBe('/admin/requests?status=PENDING_REVIEW');
  });

  it('insights null: the old numbers show and the new one says "Could not load"', async () => {
    answers.set('/insights', new PysError(404, 'NOT_FOUND', 'Not found'));
    answers.set('/overview', overview({ enquiries: { overdue: 2, escalate: 0 } }));
    await show(OverviewCards());
    expect(within(card('Need your price')).getByText('1')).toBeTruthy();
    expect(within(card('Need your price')).getByText('2 are late')).toBeTruthy();
    expect(within(card('Requests this week')).getByText('Could not load')).toBeTruthy();
    expect(within(card('To approve')).getByText('2')).toBeTruthy();
    expect(within(card('Products shown')).getByText('12')).toBeTruthy();
  });

  it('says PYS cannot be reached when /overview fails', async () => {
    answers.set('/overview', new TypeError('fetch failed'));
    await show(OverviewCards());
    expect(screen.getByRole('alert').textContent).toContain("We couldn't reach PYS.");
  });
});

describe('the panels', () => {
  it('insights null: every new panel says "Could not load"', async () => {
    answers.set('/insights', new PysError(503, 'PYS_UNREACHABLE', 'down'));
    for (const el of [RequestCharts(), EnquirySteps(), MostAsked(), RecentActivity()]) await show(el);
    for (const what of ['requests by day', 'what customers ask for', 'from enquiry to sale', 'the most asked ACs', 'recent activity']) {
      expect(screen.getByText(`Could not load ${what}`)).toBeTruthy();
    }
  });

  it('shows 7 days, then 30 points, chosen with a pair of pressed buttons', async () => {
    await show(RequestCharts());
    const chart = panel('Requests by day');
    const rows = () => within(chart).getAllByRole('row').length - 1;
    const button = (name: string) => within(chart).getByRole('button', { name });
    expect(rows()).toBe(7);
    expect(button('7 days').getAttribute('aria-pressed')).toBe('true');
    expect(button('30 days').getAttribute('aria-pressed')).toBe('false');
    expect(within(panel('What customers ask for')).getByRole('img', { name: '41 in 7 days' })).toBeTruthy();
    fireEvent.click(button('30 days'));
    expect(rows()).toBe(30);
    expect(button('30 days').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel('What customers ask for')).getByRole('img', { name: '130 in 30 days' })).toBeTruthy();
  });

  it('shows the steps, the most asked ACs and only activity it has a sentence for', async () => {
    await show(EnquirySteps());
    expect([...panel('From enquiry to sale').querySelectorAll('li')].map((li) => li.textContent)).toEqual(['33Asked', '27Sent to seller', '24Price sent', '9Sold']);
    await show(MostAsked());
    expect(within(panel('Most asked ACs')).getByText('Daikin 2 ton')).toBeTruthy();
    await show(RecentActivity());
    const items = within(panel('Recent activity')).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('p')!.textContent)).toEqual(['Price sent: WEB-0143', 'Website text published']);
    expect(screen.queryByText(/secret/)).toBeNull();
  });

  it('first day: every panel shows its empty message, no example number', async () => {
    answers.set('/insights', EMPTY);
    answers.set('/overview', overview({ requests: { pendingReview: 0, last24Hours: 0, sellerInterestPending: 0 }, products: { total: 0, published: 0 } }));
    for (const el of [OverviewCards(), RequestCharts(), DoFirst(), EnquirySteps(), MostAsked(), RecentActivity()]) await show(el);
    for (const text of ['No requests yet', 'Nothing to show yet', 'All done', 'No AC enquiries yet', 'Nothing asked yet', 'No activity yet', 'Nobody is waiting', 'Add your first AC']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.queryByRole('table')).toBeNull();
    for (const label of ['Need your price', 'Requests this week', 'To approve', 'Products shown']) expect(within(card(label)).getByText('0')).toBeTruthy();
  });
});

describe('Do these first', () => {
  const links = () => within(panel('Do these first')).queryAllByRole('link').map((a) => a.getAttribute('href'));

  it('lists prices, approvals and change requests for ESS Admin', async () => {
    answers.set('/overview', overview({ changeRequests: 2, enquiries: { overdue: 0, escalate: 1 } }));
    await show(DoFirst());
    expect(links()).toEqual(['/admin/enquiries', '/admin/enquiries', '/admin/requests?status=PENDING_REVIEW', '/admin/sellers/changes']);
  });

  it("late lines of other sellers have their own row; ESS's own late ones are not counted twice", async () => {
    answers.set('/overview', overview({ enquiries: { overdue: 3, escalate: 0 } }));
    await show(DoFirst());
    expect(screen.getByText('2 seller enquiries are late')).toBeTruthy();
    cleanup();
    answers.set('/overview', overview({ enquiries: { overdue: 1, escalate: 0 } }));
    await show(DoFirst());
    expect(screen.queryByText(/^\d+ seller enquir/)).toBeNull();
  });

  it('shows only pages this role can open', async () => {
    answers.set('/me', me('ESS_STAFF'));
    answers.set('/overview', overview({ changeRequests: 2 }));
    await show(DoFirst());
    expect(links()).toEqual(['/admin/enquiries', '/admin/requests?status=PENDING_REVIEW']);
  });

  it('never says "All done" when the price count could not be read', async () => {
    answers.set('/insights', new PysError(404, 'NOT_FOUND', 'Not found'));
    answers.set('/enquiries', new TypeError('fetch failed'));
    answers.set('/overview', overview({ requests: { pendingReview: 0, last24Hours: 0, sellerInterestPending: 0 } }));
    await show(DoFirst());
    expect(screen.queryByText('All done')).toBeNull();
    expect(screen.getByText('Could not load what to do')).toBeTruthy();
  });
});

describe('the numbers in the menu', () => {
  it('show what waits; nothing for zero or a failed read', async () => {
    const { container } = await show(NeedPriceBadge());
    expect(container.textContent).toBe('3 waiting');
    cleanup();
    expect((await show(ToApproveBadge())).container.textContent).toBe('2 waiting');
    cleanup();
    answers.set('/insights', insights({ needPrice: { total: 0, late: 0 } }));
    answers.set('/overview', new PysError(503, 'PYS_UNREACHABLE', 'down'));
    expect((await show(NeedPriceBadge())).container.textContent).toBe('');
    expect((await show(ToApproveBadge())).container.textContent).toBe('');
  });
});

describe('admin sign-in pages', () => {
  it('have the new look and no menu', () => {
    const { container } = render(
      <AdminAuthLayout>
        <p>Form</p>
      </AdminAuthLayout>,
    );
    expect(container.querySelector('.portal main#main')).not.toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: /menu/i })).toBeNull();
  });
});
