// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import type { ReactElement } from 'react';

const answers = new Map<string, unknown>();
const calls: string[] = [];
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (_method: string, path: string) => {
    calls.push(path);
    const a = answers.get(path);
    if (a instanceof Error) throw a;
    if (a === undefined) throw new Error(`unexpected PYS call ${path}`);
    return a;
  },
}));
// next/link renders a plain <a> too: the mark tells a client navigation from a full page load.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a data-soft="" href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/seller',
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  unstable_rethrow: () => {},
}));

import { THEME_KEY } from '@/components/theme/theme-switch';
import { PALETTE_KEY } from '@/lib/palette';
import { PysError } from '@/lib/pys/client';
import { getSellerInsights } from '@/lib/seller/insights';
import SellerHomePage from '@/app/seller/(panel)/page';
import SellerPanelLayout from '@/app/seller/(panel)/layout';
import SellerAuthLayout from '@/app/seller/(auth)/layout';
import { UnreadBadge } from '@/components/seller/unread-badge';

const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10));
const insights = (over: Record<string, unknown> = {}) => ({
  days,
  enquiries: days.map((_, i) => i % 3),
  month: { now: 18, before: 13 },
  answered: { onTime: 17, total: 18 },
  topProducts: [{ id: 'p1', name: 'Daikin 2 ton', photoUrl: null, count: 8 }],
  ...over,
});
const customer = { name: 'Priya Shah', phone: '9876543210', area: 'Chembur', city: 'Mumbai', pincode: '400071', message: 'Please call after 5 pm.' };
const line = (n: number, over: Record<string, unknown> = {}) => ({
  lineId: `line-${n}`,
  intakeNumber: `WEB-2026-DEV00${n}`,
  receivedAt: '2026-12-29T03:00:00Z',
  sentAt: '2026-12-29T04:00:00Z',
  productId: 'p1',
  productName: `AC number ${n}`,
  quantity: 1,
  notes: 'Second floor, green gate',
  status: 'QUOTE_PENDING',
  listedPrice: 40000,
  quote: null,
  priceDueAt: '2026-12-30T09:30:00Z',
  late: false,
  closeReason: null,
  customer,
  ...over,
});
const msg = (n: number) => ({ id: `m${n}`, kind: 'ENQUIRY_ASSIGNED', subject: `WEB-${n}`, note: null, revisionId: null, at: '2026-12-29T04:00:00Z', read: false });
const me = (status = 'ACTIVE') => ({ name: 'Owner', email: 'o@example.com', role: 'OWNER', seller: { id: 's', code: 'COOLCO', name: 'CoolCo', status }, mustChangePassword: false });
const overview = (over: Record<string, unknown> = {}) => ({
  enquiries: { waiting: 2, overdue: 0, escalated: 0 },
  listings: { live: 8, waiting: 2, drafts: 3 },
  unread: 1,
  ...over,
});
const oldPys = () => new PysError(404, 'NOT_FOUND', 'Not found');

beforeEach(() => {
  calls.length = 0;
  answers.clear();
  answers.set('/me', me());
  answers.set('/overview', overview());
  answers.set('/insights', insights());
  answers.set('/enquiries?tab=waiting&page=1', { enquiries: [line(1), line(2), line(3), line(4)], page: 1, hasMore: false });
  answers.set('/notifications?page=1', { messages: [msg(1), msg(2), msg(3), msg(4)], page: 1, hasMore: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const showHome = async () => render((await SellerHomePage()) as ReactElement);
const card = (label: string) => screen.getByText(label).closest('.p-card') as HTMLElement;
const panel = (title: string) => screen.getByRole('heading', { name: title }).closest('section')!;
const CARDS = ['Waiting for your price', 'Enquiries this month', 'ACs on sale', 'Answered in time'];

describe('getSellerInsights', () => {
  it('gives the answer when it is right', async () => {
    expect((await getSellerInsights())?.month).toEqual({ now: 18, before: 13 });
  });
  it.each([
    ['an older PYS (404)', oldPys()],
    ['a timeout', new PysError(503, 'PYS_UNREACHABLE', 'down')],
    ['a wrong shape', { ...insights(), enquiries: [1, 2] }],
    ['a missing part', { ...insights(), month: undefined }],
  ])('is null for %s', async (_name, answer) => {
    answers.set('/insights', answer);
    expect(await getSellerInsights()).toBeNull();
  });
});

describe('seller home', () => {
  it('shows the four cards with the real numbers', async () => {
    await showHome();
    expect(screen.getByRole('heading', { level: 1, name: 'Hello, CoolCo' })).toBeTruthy();
    expect(within(card('Waiting for your price')).getByText('2')).toBeTruthy();
    expect(within(card('Waiting for your price')).getByText(/^Reply by 30 Dec 2026/)).toBeTruthy();
    expect(within(card('Enquiries this month')).getByText('18')).toBeTruthy();
    expect(within(card('Enquiries this month')).getByText('5 more than last month')).toBeTruthy();
    expect(within(card('ACs on sale')).getByText('8')).toBeTruthy();
    expect(within(card('ACs on sale')).getByText('2 being checked by ESS')).toBeTruthy();
    expect(within(card('Answered in time')).getByText('17 of 18')).toBeTruthy();
  });

  it('shows the panels: first 3 waiting and messages, the chart, the donut and the most asked ACs', async () => {
    await showHome();
    expect(within(panel('Waiting for you')).getAllByRole('listitem')).toHaveLength(3);
    expect(within(panel('Messages from ESS')).getAllByRole('listitem')).toHaveLength(3);
    expect(within(panel('Messages from ESS')).getByText('New enquiry WEB-1. Open it and send your price.')).toBeTruthy();
    expect(within(panel('Your ACs')).getByRole('img', { name: '13 ACs' })).toBeTruthy();
    const chart = panel('Enquiries for your ACs');
    expect(within(chart).getAllByRole('row')).toHaveLength(8);
    fireEvent.click(within(chart).getByRole('button', { name: '30 days' }));
    expect(within(chart).getAllByRole('row')).toHaveLength(31);
    expect(within(panel('Your most asked ACs')).getByText('Daikin 2 ton')).toBeTruthy();
  });

  it('late enquiries say so in words', async () => {
    answers.set('/overview', overview({ enquiries: { waiting: 2, overdue: 1, escalated: 1 } }));
    answers.set('/enquiries?tab=waiting&page=1', { enquiries: [line(1, { late: true })], page: 1, hasMore: false });
    await showHome();
    expect(within(card('Waiting for your price')).getByText('2 are late')).toBeTruthy();
    expect(within(panel('Waiting for you')).getByText(/^Late, reply was due 30 Dec 2026/)).toBeTruthy();
  });

  it('insights null: cards from /overview show, new panels say "Could not load"', async () => {
    answers.set('/insights', oldPys());
    await showHome();
    expect(within(card('Waiting for your price')).getByText('2')).toBeTruthy();
    expect(within(card('ACs on sale')).getByText('8')).toBeTruthy();
    for (const label of ['Enquiries this month', 'Answered in time']) expect(within(card(label)).getByText('Could not load')).toBeTruthy();
    expect(screen.getByText('Could not load your enquiries by day')).toBeTruthy();
    expect(screen.getByText('Could not load your most asked ACs')).toBeTruthy();
    expect(within(panel('Waiting for you')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('a failed read never shows 0 or an empty message', async () => {
    for (const path of ['/overview', '/insights', '/enquiries?tab=waiting&page=1', '/notifications?page=1']) answers.set(path, new PysError(500, 'X', 'x'));
    await showHome();
    for (const label of CARDS) expect(within(card(label)).getByText('Could not load')).toBeTruthy();
    for (const what of ['the waiting enquiries', 'your ACs', 'your enquiries by day', 'your messages', 'your most asked ACs']) {
      expect(screen.getByText(`Could not load ${what}`)).toBeTruthy();
    }
  });

  it('answered null shows a dash and "Starts with your first answer"', async () => {
    answers.set('/insights', insights({ answered: null }));
    await showHome();
    expect(within(card('Answered in time')).getByText('–')).toBeTruthy();
    expect(within(card('Answered in time')).getByText('Starts with your first answer')).toBeTruthy();
  });

  it('first day: the empty messages, no example numbers', async () => {
    answers.set('/overview', overview({ enquiries: { waiting: 0, overdue: 0, escalated: 0 }, listings: { live: 0, waiting: 0, drafts: 0 }, unread: 0 }));
    answers.set('/insights', insights({ enquiries: days.map(() => 0), month: { now: 0, before: 0 }, answered: null, topProducts: [] }));
    answers.set('/enquiries?tab=waiting&page=1', { enquiries: [], page: 1, hasMore: false });
    answers.set('/notifications?page=1', { messages: [], page: 1, hasMore: false });
    await showHome();
    for (const text of ['Nobody is waiting', 'Add your first AC', 'No ACs yet', 'No enquiries yet', 'No messages yet', 'Nothing asked yet']) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(panel('Waiting for you')).getByRole('link', { name: 'Add an AC' }).getAttribute('href')).toBe('/seller/listings/new');
  });

  it.each([
    ['SUSPENDED', 'Your seller account is suspended.'],
    ['PENDING_REVIEW', 'Your seller account is not active.'],
  ])('not ACTIVE seller (%s) sees the same notice as today and no numbers', async (status, notice) => {
    answers.set('/me', me(status));
    const { container } = await showHome();
    expect(screen.getByRole('alert').textContent).toBe(notice);
    expect(container.textContent).not.toMatch(/\d/);
    expect(container.querySelector('.p-stat')).toBeNull();
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/seller/messages', '/seller/activity', '/seller/company']);
    expect(calls).toEqual(['/me']);
  });

  it('Waiting for you shows the AC and the deadline, never a customer name, phone or address', async () => {
    const { container } = await showHome();
    const waiting = within(panel('Waiting for you'));
    expect(waiting.getByText('AC number 1')).toBeTruthy();
    expect(waiting.getAllByText(/^Reply by 30 Dec 2026, 3:00 pm/)).toHaveLength(3);
    for (const secret of [...Object.values(customer), '98765', 'Second floor']) expect(container.innerHTML).not.toContain(secret);
  });
});

describe('the seller frame', () => {
  const showLayout = async () =>
    render(
      <SellerPanelLayout>
        {(await SellerHomePage()) as ReactElement}
      </SellerPanelLayout>,
    );

  it('every link on the page and in the menu is a plain <a>', async () => {
    const { container } = await showLayout();
    expect(container.querySelectorAll('a').length).toBeGreaterThan(10);
    expect(container.querySelectorAll('a[data-soft]')).toHaveLength(0);
  });

  it('has the six pages, the bottom bar, one <main> and a plain sign-out form post', async () => {
    const { container } = await showLayout();
    const menu = within(screen.getByRole('navigation', { name: 'Seller area' }));
    expect(menu.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/seller',
      '/seller/enquiries',
      '/seller/products',
      '/seller/messages',
      '/seller/activity',
      '/seller/company',
    ]);
    expect(screen.getByRole('navigation', { name: 'Quick links' })).toBeTruthy();
    expect(container.querySelectorAll('main')).toHaveLength(1);
    const out = container.querySelector('form[action="/seller/sign-out"]')!;
    expect(out.getAttribute('method')).toBe('post');
    expect(out.textContent).toBe('Sign out');
  });

  it('SellerDocument is still in the layout and the unread badge still shows', async () => {
    expect(readFileSync('src/app/seller/(panel)/layout.tsx', 'utf8')).toContain('<SellerDocument />');
    render((await UnreadBadge()) as ReactElement);
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('1 unread message')).toBeTruthy();
  });

  it('no seller page writes anything but the three look keys to browser storage', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    await showLayout();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    for (const key of set.mock.calls.map((c) => c[0])) expect(['ess-menu', PALETTE_KEY, THEME_KEY]).toContain(key);
    expect(set).toHaveBeenCalled();
    expect(document.cookie).toBe('');
  });

  it('the sign-in pages are in the new look, without the menu', () => {
    const { container } = render(
      <SellerAuthLayout>
        <p>card</p>
      </SellerAuthLayout>,
    );
    expect(container.querySelector('.portal main#main')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
