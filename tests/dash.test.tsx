// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';

// Marks what went through next/link, so the plain-link rule can be seen.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} data-next-link="" {...rest}>
      {children}
    </a>
  ),
}));

import { CouldNotLoad, Nothing, Panel, StatCard } from '@/components/dash/cards';
import { LineChart } from '@/components/dash/line-chart';
import { Donut } from '@/components/dash/donut';
import { StepBars } from '@/components/dash/steps';
import { ActivityList, ProductStrip, TodoList } from '@/components/dash/lists';

afterEach(cleanup);

const icon = <svg data-testid="icon" />;
const DAYS = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];
const SERIES = [
  { name: 'Service', values: [2, 4, 3, 5, 4, 3, 1] },
  { name: 'New AC', values: [1, 1, 2, 1, 2, 0, 6] },
];
/** Every number that SVG and CSS are given must be a number. */
const noNaN = (container: HTMLElement) => expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/);

describe('StatCard', () => {
  it('StatCard with value null shows "Could not load", never 0', () => {
    const { container } = render(<StatCard label="To approve" value={null} note="Nothing waiting" icon={icon} />);
    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(container.textContent).not.toContain('0');
    expect(screen.queryByText('Nothing waiting')).toBeNull();
  });

  it('shows a real 0 and its note', () => {
    render(<StatCard label="To approve" value={0} note="Nothing waiting" icon={icon} />);
    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.getByText('Nothing waiting')).toBeTruthy();
    expect(screen.queryByText('Could not load')).toBeNull();
  });

  it('is one link when it has an address, plain when asked', () => {
    render(<StatCard label="To approve" value={2} icon={icon} href="/admin/listings" />);
    expect(screen.getByRole('link').getAttribute('data-next-link')).toBe('');
    cleanup();
    render(<StatCard label="To approve" value={2} icon={icon} href="/seller/listings" plainLink />);
    expect(screen.getByRole('link').hasAttribute('data-next-link')).toBe(false);
  });

  it('a late note has an icon and the word, not only a colour', () => {
    render(<StatCard label="Need your price" value={3} note="1 is late" noteKind="late" icon={icon} />);
    const note = screen.getByText('1 is late').closest('p')!;
    expect(note.querySelector('svg')).toBeTruthy();
    cleanup();
    render(<StatCard label="Need your price" value={3} note="Reply by 3:00 pm" noteKind="late" icon={icon} />);
    const other = screen.getByText(/Reply by 3:00 pm/).closest('p')!;
    expect(other.querySelector('svg')).toBeTruthy();
    expect(other.textContent).toBe('Late: Reply by 3:00 pm');
  });
});

describe('Panel, Nothing, CouldNotLoad', () => {
  it('Panel has a heading, its action and its width', () => {
    const { container } = render(
      <Panel title="Recent activity" action={<a href="#all">See all</a>} span={8}>
        <p>Body</p>
      </Panel>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Recent activity' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See all' })).toBeTruthy();
    expect(container.querySelector('section')!.getAttribute('data-span')).toBe('8');
    expect(container.querySelector('main')).toBeNull();
  });

  it('Nothing says what will show here', () => {
    render(<Nothing icon={icon} title="No requests yet" text="The chart starts with the first booking." action={<a href="/book">Add</a>} />);
    expect(screen.getByText('No requests yet')).toBeTruthy();
    expect(screen.getByText('The chart starts with the first booking.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add' })).toBeTruthy();
  });

  it('CouldNotLoad names what could not load and shows no number', () => {
    const { container } = render(<CouldNotLoad what="recent activity" />);
    expect(container.textContent).toContain('Could not load recent activity');
    expect(container.textContent).not.toMatch(/\d/);
    expect(container.querySelector('svg')).toBeTruthy();
  });
});

describe('LineChart', () => {
  const chart = () => screen.getByRole('group', { name: /Requests by day/ });
  const reading = () => screen.getByRole('status').textContent ?? '';

  it('LineChart gives every value in a visually hidden table', () => {
    render(<LineChart series={SERIES} days={DAYS} label="Requests by day" />);
    const table = screen.getByRole('table', { name: 'Requests by day' });
    expect(table.closest('.sr-only')).toBeTruthy();
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(8);
    expect(rows[0].textContent).toBe('DayServiceNew AC');
    expect(rows.slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual(
      DAYS.map((_, i) => [String(SERIES[0].values[i]), String(SERIES[1].values[i])]),
    );
    expect(within(rows[1]).getByRole('rowheader').textContent).toBe('Wed, 23 Dec 2026');
  });

  it('names each line, in its own chart colour', () => {
    const { container } = render(<LineChart series={SERIES} days={DAYS} label="Requests by day" />);
    const legend = container.querySelector('.p-legend')!;
    expect([...legend.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Service', 'New AC']);
    expect([...container.querySelectorAll('path[data-line]')].map((p) => p.getAttribute('stroke'))).toEqual(['var(--s1)', 'var(--s2)']);
    noNaN(container);
  });

  it('LineChart with all zeros draws a flat line on an axis up to at least 4, no NaN', () => {
    const { container } = render(<LineChart series={[{ name: 'Service', values: [0, 0, 0, 0, 0, 0, 0] }]} days={DAYS} label="Requests by day" />);
    const ticks = [...container.querySelectorAll('.p-yaxis span')].map((s) => Number(s.textContent));
    expect(ticks).toEqual([4, 2, 0]);
    const ys = [...container.querySelector('path[data-line]')!.getAttribute('d')!.matchAll(/[ML]\S+ (\S+)/g)].map((m) => Number(m[1]));
    expect(ys).toEqual(Array(7).fill(100));
    noNaN(container);
  });

  it('rounds the top of the axis up, so the middle is a whole number', () => {
    const { container } = render(<LineChart series={[{ name: 'Service', values: [137] }]} days={['2026-12-29']} label="Requests by day" />);
    expect([...container.querySelectorAll('.p-yaxis span')].map((s) => s.textContent)).toEqual(['140', '70', '0']);
    noNaN(container);
  });

  it('writes few enough day names for 30 days', () => {
    const month = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10));
    const { container } = render(<LineChart series={[{ name: 'Service', values: month.map(() => 1) }]} days={month} label="Requests by day" />);
    const names = [...container.querySelectorAll('.p-xaxis span')].map((s) => s.textContent);
    // Four dates fit side by side on a 360px phone; six touch each other.
    expect(names.length).toBeLessThanOrEqual(4);
    expect(names.at(-1)).toBe('29 Dec');
    noNaN(container);
  });

  it('LineChart: arrow keys move the reading; the tooltip names the day and each series', () => {
    render(<LineChart series={SERIES} days={DAYS} label="Requests by day" />);
    expect(reading()).toBe('');
    fireEvent.focus(chart());
    expect(reading()).toBe('Tue, 29 Dec 2026Service: 1New AC: 6');
    fireEvent.keyDown(chart(), { key: 'ArrowLeft' });
    expect(reading()).toBe('Mon, 28 Dec 2026Service: 3New AC: 0');
    fireEvent.keyDown(chart(), { key: 'Home' });
    fireEvent.keyDown(chart(), { key: 'ArrowLeft' });
    expect(reading()).toBe('Wed, 23 Dec 2026Service: 2New AC: 1');
    fireEvent.keyDown(chart(), { key: 'ArrowRight' });
    expect(reading()).toContain('24 Dec');
    fireEvent.keyDown(chart(), { key: 'End' });
    fireEvent.keyDown(chart(), { key: 'ArrowRight' });
    expect(reading()).toContain('29 Dec');
    fireEvent.keyDown(chart(), { key: 'Escape' });
    expect(reading()).toBe('');
  });

  it('a page scroll that starts on the chart takes the reading away', () => {
    render(<LineChart series={SERIES} days={DAYS} label="Requests by day" />);
    const plot = chart();
    plot.getBoundingClientRect = () => ({ left: 100, width: 600 }) as DOMRect;
    fireEvent(plot, new MouseEvent('pointerdown', { bubbles: true, clientX: 300 }));
    expect(reading()).toContain('25 Dec');
    fireEvent(plot, new MouseEvent('pointercancel', { bubbles: true }));
    expect(reading()).toBe('');
  });

  it('leaves the keys of the browser alone (Alt and the left arrow goes back)', () => {
    render(<LineChart series={SERIES} days={DAYS} label="Requests by day" />);
    fireEvent.focus(chart());
    // fireEvent gives false when the page has taken the key for itself.
    expect(fireEvent.keyDown(chart(), { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(reading()).toContain('29 Dec');
    expect(fireEvent.keyDown(chart(), { key: 'ArrowLeft' })).toBe(false);
  });

  it('reads the day under the pointer, and stops when it leaves', () => {
    render(<LineChart series={SERIES} days={DAYS} label="Requests by day" />);
    const plot = chart();
    plot.getBoundingClientRect = () => ({ left: 100, width: 600 }) as DOMRect;
    // jsdom has no PointerEvent: a MouseEvent with the same name carries clientX.
    fireEvent(plot, new MouseEvent('pointermove', { bubbles: true, clientX: 300 }));
    expect(reading()).toContain('25 Dec');
    fireEvent(plot, new MouseEvent('pointerout', { bubbles: true }));
    expect(reading()).toBe('');
  });
});

describe('Donut', () => {
  it('Donut: one part of 100% and parts of 0 draw without NaN; label and number show as text', () => {
    const { container } = render(<Donut parts={[{ label: 'Service', value: 7 }, { label: 'AMC', value: 0 }]} centre="this week" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Service7', 'AMC0']);
    expect(screen.getByRole('img', { name: '7 this week' })).toBeTruthy();
    const arcs = [...container.querySelectorAll('circle[data-part]')];
    expect(arcs).toHaveLength(1);
    // A whole ring has no gap.
    expect(arcs[0].getAttribute('stroke-dasharray')!.split(' ')[1]).toBe('0');
    noNaN(container);
  });

  it('all parts 0 draws only the empty ring, and more than four parts repeat the colours', () => {
    const { container } = render(<Donut parts={[{ label: 'Service', value: 0 }]} centre="this week" />);
    expect(container.querySelectorAll('circle[data-part]')).toHaveLength(0);
    noNaN(container);
    cleanup();
    const five = render(<Donut parts={[1, 1000, 1, 1, 1].map((value, i) => ({ label: `P${i}`, value }))} centre="ACs" />);
    const arcs = [...five.container.querySelectorAll('circle[data-part]')];
    expect(arcs.map((a) => a.getAttribute('stroke'))).toEqual(['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s1)']);
    for (const a of arcs) for (const n of a.getAttribute('stroke-dasharray')!.split(' ')) expect(Number(n)).toBeGreaterThan(0);
  });
});

describe('StepBars', () => {
  const steps = (values: number[]) => values.map((value, i) => ({ label: ['Asked', 'Sent to seller', 'Price sent', 'Sold'][i], value }));

  it('StepBars: first step 0 shows no bars and no NaN', () => {
    const { container } = render(<StepBars steps={steps([0, 0, 0, 0])} />);
    expect(container.querySelectorAll('[data-bar]')).toHaveLength(0);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['0Asked', '0Sent to seller', '0Price sent', '0Sold']);
    noNaN(container);
  });

  it('draws each bar against the first step, never taller than it', () => {
    const { container } = render(<StepBars steps={steps([20, 10, 25, 0])} />);
    expect([...container.querySelectorAll<HTMLElement>('[data-bar]')].map((b) => b.style.height)).toEqual(['100%', '50%', '100%', '0%']);
  });
});

describe('lists', () => {
  const todo = [
    { icon, title: 'Send a price to Customer A', text: '2 hours late', href: '/admin/enquiries', action: 'Send price', tone: 'hot' as const },
    { icon, title: 'Approve 2 website requests', text: 'Gas filling', href: '/admin', action: 'Review' },
  ];

  it('TodoList: each row has its action, the first one filled', () => {
    render(<TodoList items={todo} />);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.className])).toEqual([
      ['Send price', '/admin/enquiries', 'p-btn'],
      ['Review', '/admin', 'p-btn-quiet'],
    ]);
    expect(links[0].getAttribute('data-next-link')).toBe('');
    // "Review" alone says little to a screen reader, so the row's title comes with it.
    expect(document.getElementById(links[0].getAttribute('aria-describedby')!)!.textContent).toBe('Send a price to Customer A');
    cleanup();
    render(<TodoList items={todo} plainLinks />);
    expect(screen.getAllByRole('link').some((a) => a.hasAttribute('data-next-link'))).toBe(false);
  });

  it('ActivityList shows the time in India', () => {
    const { container } = render(<ActivityList items={[{ id: 'a', text: 'Price sent to Customer C', at: '2026-12-28T19:00:00Z' }]} />);
    expect(screen.getByText('Price sent to Customer C')).toBeTruthy();
    const time = container.querySelector('time')!;
    expect(time.getAttribute('datetime')).toBe('2026-12-28T19:00:00Z');
    expect(time.textContent).toBe('29 Dec, 12:30 am');
  });

  it('ProductStrip without a photo shows the AC icon and name', () => {
    const { container } = render(<ProductStrip items={[{ id: '1', name: 'LG 1.5 ton', photoUrl: null, count: 1 }]} />);
    expect(screen.getByText('LG 1.5 ton')).toBeTruthy();
    expect(screen.getByText('1 enquiry')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).toBeTruthy();
  });

  it('ProductStrip shows a stored photo, and the icon for an address this site cannot show', () => {
    const { container } = render(
      <ProductStrip
        items={[
          { id: '1', name: 'Daikin 2 ton', photoUrl: 'https://extreme-sales-services.vercel.app/images/products/daikin.jpg', count: 8 },
          { id: '2', name: 'Other', photoUrl: 'https://example.com/a.jpg', count: 4 },
        ]}
      />,
    );
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(decodeURIComponent(images[0].getAttribute('src')!)).toContain('/images/products/daikin.jpg');
    expect(screen.getByText('8 enquiries')).toBeTruthy();
    expect([...container.querySelectorAll<HTMLElement>('[data-share]')].map((b) => b.style.width)).toEqual(['100%', '50%']);
    noNaN(container);
  });
});
