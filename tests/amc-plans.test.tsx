// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { fixtureCatalog } from './helpers/catalog';
import { AmcPlans } from '@/components/amc/amc-plans';
import { amcExtraCover } from '@/lib/amc';
import { formatInr } from '@/lib/format';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const plans = fixtureCatalog.amcPlans;
const card = (name: string) => screen.getByRole('article', { name });

describe('AmcPlans', () => {
  it('starts with small split ACs and shows each plan for that size', () => {
    render(<AmcPlans plans={plans} />);
    expect(screen.getByRole('radio', { name: 'Split · up to 1 ton' }).getAttribute('aria-checked')).toBe('true');
    const ord4 = plans.find((p) => p.code === 'ORD-4')!;
    const c = card(ord4.name);
    expect(within(c).getByText(`${ord4.visitsPerYear} visits a year`)).toBeTruthy();
    expect(within(c).getByText(formatInr(ord4.rates.splitSmall!.total))).toBeTruthy();
  });

  it('adds the plan with the chosen AC type and size', () => {
    render(<AmcPlans plans={plans} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Window · 1.5–2 ton' }));
    fireEvent.click(screen.getByRole('radio', { name: '2 ton' }));
    const ord4 = plans.find((p) => p.code === 'ORD-4')!;
    act(() => fireEvent.click(within(card(ord4.name)).getByRole('button', { name: /Add to request/ })));
    const saved = JSON.parse(localStorage.getItem('ess-basket')!);
    expect(saved.lines[0]).toMatchObject({ type: 'AMC', ref: 'ORD-4', ac: { type: 'WINDOW', tonnage: 2 } });
  });

  const windowOnly = plans.find((p) => p.code === 'SAMC-3')!;
  const others = () => screen.getByRole('button', { name: 'Show plans for other ACs' });

  it('hides plans for other ACs behind a button that says whether it is open', () => {
    render(<AmcPlans plans={plans} />);
    expect(screen.queryByRole('article', { name: windowOnly.name })).toBeNull();
    expect(others().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(others());
    expect(others().getAttribute('aria-expanded')).toBe('true');
    const w = card(windowOnly.name);
    expect(within(w).getByText('Not for this AC')).toBeTruthy();
    expect(within(w).queryByRole('button')).toBeNull();
    fireEvent.click(others());
    expect(screen.queryByRole('article', { name: windowOnly.name })).toBeNull();
  });

  it('has no dead buttons, and the chosen AC decides which plans show', () => {
    render(<AmcPlans plans={plans} />);
    fireEvent.click(others());
    for (const b of screen.getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(others());
    fireEvent.click(screen.getByRole('radio', { name: 'Window \u00b7 up to 1 ton' }));
    expect(within(card(windowOnly.name)).getByRole('button', { name: /Add to request/ })).toBeTruthy();
    expect(screen.queryByRole('article', { name: plans.find((p) => p.code === 'SAMC-1')!.name })).toBeNull();
  });

  it('offers no button when every plan fits', () => {
    render(<AmcPlans plans={plans.filter((p) => p.code === 'ORD-4')} />);
    expect(screen.queryByRole('button', { name: 'Show plans for other ACs' })).toBeNull();
  });

  it('says so and offers contact when no plan fits the chosen AC', () => {
    render(<AmcPlans plans={[windowOnly]} />);
    expect(screen.getByText(/No plan fits this AC/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Contact us' }).getAttribute('href')).toBe('/contact');
    expect(others()).toBeTruthy();
  });

  it('never splits a name written with "&"', () => {
    const plan = { ...plans.find((p) => p.code === 'ORD-4')!, coverageSummary: 'Nuts & bolts, Wiring & switches & Unlimited Complaints' };
    expect(amcExtraCover(plan)).toBe('Nuts & bolts, Wiring & switches');
  });

  it('does not repeat the ticks as a sentence, but keeps what only the sentence says', () => {
    render(<AmcPlans plans={plans} />);
    const text = (code: string) => card(plans.find((p) => p.code === code)!.name).textContent!;
    expect(text('SAMC-1')).toContain('Capacitor, Motor Winding & PCB Repair (No Gas)');
    expect(text('SAMC-1')).not.toContain('4 Services');
    expect(text('SAMC-1').match(/Unlimited complaints/gi)).toHaveLength(1);
    expect(text('SAMC-2')).not.toContain('Gas Charging Included');
    expect(text('ORD-3')).not.toContain('Scheduled Services');
    // "Normal" and the wet wash are not said by any tick, so they stay.
    expect(text('ORD-4')).toContain('Unlimited Normal Complaints (Window Includes 1 Wet Wash)');
  });
});
