// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';

// Same fakes as the "Services shown" tests: PYS (adminRequest + getMe), Next's cache calls, the router.
// The real server actions run, so a click on the screen shows what reaches PYS.

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
const me = { current: { roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'a@example.com' } as unknown };
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
  getMe: async () => me.current,
}));
const updateTag = vi.fn();
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({
  updateTag: (tag: string) => updateTag(tag),
  revalidatePath: (p: string, type?: string) => revalidatePath(p, type),
}));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/prices',
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  notFound: () => {
    throw new Error('not found');
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/prices' }) }));

import { AdminValidationError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import { ADMIN_NAV, visibleNav } from '@/lib/admin/nav';
import { PRICE_MESSAGES, checkPlanPrice, checkServicePrice, priceWithGst } from '@/lib/admin/prices';
import { savePlanPrice, saveServicePrice } from '@/app/admin/actions/prices';
import { PriceEditor } from '@/components/admin/price-editor';
import { PriceScreen } from '@/components/admin/price-view';
import type { AdminPlanPrice, AdminPrices, AdminServicePrice } from '@/lib/admin/types';

const ADMIN = { roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'a@example.com' };
const STAFF = { roles: ['ESS_STAFF'], isPysAdmin: false, name: 'Test Staff', email: 's@example.com' };

// updatedAt strings are deliberately odd (microseconds): they must come back to PYS exactly as received.
const DRY: AdminServicePrice = {
  code: 'SVC-DRY',
  name: 'Dry service',
  category: 'CLEANING',
  pricingModel: 'FIXED',
  basePrice: 399,
  gstRatePercent: 18,
  total: 470.82,
  isPublic: true,
  isActive: true,
  updatedAt: '2026-12-10T09:00:00.123456+00:00',
};
const PCB: AdminServicePrice = {
  code: 'SVC-PCB',
  name: 'PCB repair',
  category: 'REPAIR',
  pricingModel: 'QUOTE_AFTER_DIAGNOSIS',
  basePrice: null,
  gstRatePercent: 18,
  total: null,
  isPublic: true,
  isActive: true,
  updatedAt: '2026-12-10T09:05:00.000001+00:00',
};
const SAMC: AdminPlanPrice = {
  code: 'SAMC-1',
  planCode: 'SEMI-COMP-SPLIT',
  name: 'Semi-Comprehensive AMC',
  category: 'SEMI_COMPREHENSIVE',
  pricingModel: 'TIERED_TONNAGE',
  rates: { splitSmall: 2999, splitLarge: 3999, windowSmall: null, windowLarge: null, flat: null },
  gstRatePercent: 0,
  isPublic: true,
  isActive: true,
  updatedAt: '2026-12-10T10:00:00.654321+00:00',
};
const FLATP: AdminPlanPrice = {
  code: 'FLAT-1',
  planCode: 'FLAT-PLAN',
  name: 'Flat AMC',
  category: 'ORDINARY',
  pricingModel: 'FLAT_PER_UNIT',
  rates: { splitSmall: null, splitLarge: null, windowSmall: null, windowLarge: null, flat: 1500 },
  gstRatePercent: 18,
  isPublic: true,
  isActive: true,
  updatedAt: '2026-12-10T10:05:00.000000+00:00',
};
const PRICES: AdminPrices = { services: [DRY, PCB], amcPlans: [SAMC, FLATP] };

beforeEach(() => {
  adminRequest.mockReset();
  updateTag.mockClear();
  revalidatePath.mockClear();
  router.replace.mockClear();
  router.refresh.mockClear();
  me.current = ADMIN;
});
afterEach(() => {
  cleanup();
});

const svcInput = (extra: Record<string, unknown> = {}) => ({
  expectedUpdatedAt: DRY.updatedAt,
  pricingModel: 'FIXED',
  name: 'Dry service',
  basePrice: '399',
  gstRatePercent: 18,
  ...extra,
});
const planInput = (extra: Record<string, unknown> = {}) => ({
  expectedUpdatedAt: SAMC.updatedAt,
  pricingModel: 'TIERED_TONNAGE',
  name: 'Semi-Comprehensive AMC',
  rates: { splitSmall: '2999', splitLarge: '3999', windowSmall: '', windowLarge: '' },
  gstRatePercent: 0,
  ...extra,
});

/* ---------------------------------------------------------------- nav */

describe('nav', () => {
  it('"Prices" comes right after "Services shown" and is open to ESS Staff', () => {
    const labels = ADMIN_NAV.map((i) => i.label);
    expect(labels[labels.indexOf('Services shown') + 1]).toBe('Prices');
    const item = ADMIN_NAV.find((i) => i.href === '/admin/prices');
    expect(item?.adminOnly).toBe(false);
    expect(visibleNav(['ESS_STAFF']).some((i) => i.label === 'Prices')).toBe(true);
  });
});

/* ---------------------------------------------------------------- the checks */

describe('priceWithGst', () => {
  it('adds GST and rounds to 2 decimals', () => {
    expect(priceWithGst(399, 18)).toBe(470.82);
    expect(priceWithGst(100, 0)).toBe(100);
    expect(priceWithGst(333.33, 5)).toBe(350);
  });

  it('rounds like PYS: gst to 2 decimals first, then the total (4.25 at 18% is 5.02)', () => {
    expect(priceWithGst(4.25, 18)).toBe(5.02);
  });
});

describe('checkServicePrice', () => {
  it('accepts a clean row and turns the price into a number', () => {
    expect(checkServicePrice(svcInput())).toEqual({
      ok: true,
      body: { expectedUpdatedAt: DRY.updatedAt, name: 'Dry service', basePrice: 399, gstRatePercent: 18 },
    });
  });

  it('refuses GST 17 and GST 40 (services only take 0, 5, 12, 18, 28)', () => {
    expect(checkServicePrice(svcInput({ gstRatePercent: 17 }))).toEqual({ ok: false, fields: { gstRatePercent: PRICE_MESSAGES.gst } });
    expect(checkServicePrice(svcInput({ gstRatePercent: 40 }))).toEqual({ ok: false, fields: { gstRatePercent: PRICE_MESSAGES.gst } });
  });

  it('refuses 3 decimals, negatives, over 1 crore and words', () => {
    for (const basePrice of ['399.123', '-1', '10000000.01', 'abc', '1e3', '']) {
      expect(checkServicePrice(svcInput({ basePrice }))).toEqual({ ok: false, fields: { basePrice: PRICE_MESSAGES.money } });
    }
    expect(checkServicePrice(svcInput({ basePrice: '10000000' })).ok).toBe(true);
    expect(checkServicePrice(svcInput({ basePrice: '0.01' })).ok).toBe(true);
    expect(checkServicePrice(svcInput({ basePrice: '399.5' })).ok).toBe(true);
  });

  it('refuses a price of 0 (a price must be at least 0.01)', () => {
    for (const basePrice of ['0', '0.00', '000']) {
      expect(checkServicePrice(svcInput({ basePrice }))).toEqual({ ok: false, fields: { basePrice: PRICE_MESSAGES.zeroRequired } });
    }
    expect(PRICE_MESSAGES.zeroRequired).toBe('Enter a price above 0.');
    expect(PRICE_MESSAGES.zeroOptional).toBe('Enter a price above 0, or leave it empty if not offered.');
  });

  it('names must be 2 to 120 characters for a service', () => {
    expect(checkServicePrice(svcInput({ name: 'x' }))).toEqual({ ok: false, fields: { name: PRICE_MESSAGES.serviceName } });
    expect(checkServicePrice(svcInput({ name: 'x'.repeat(121) }))).toEqual({ ok: false, fields: { name: PRICE_MESSAGES.serviceName } });
    expect(checkServicePrice(svcInput({ name: 'x'.repeat(120) })).ok).toBe(true);
  });

  it('quote-after-diagnosis has no price: none is sent, and a price is refused', () => {
    const quote = { pricingModel: 'QUOTE_AFTER_DIAGNOSIS', expectedUpdatedAt: PCB.updatedAt };
    expect(checkServicePrice({ ...svcInput(quote), basePrice: '' })).toEqual({
      ok: true,
      body: { expectedUpdatedAt: PCB.updatedAt, name: 'Dry service', gstRatePercent: 18 },
    });
    expect(checkServicePrice({ ...svcInput(quote), basePrice: '500' })).toEqual({ ok: false, fields: { basePrice: PRICE_MESSAGES.noPrice } });
  });

  it('refuses a missing or non-text expectedUpdatedAt', () => {
    expect(checkServicePrice(svcInput({ expectedUpdatedAt: undefined })).ok).toBe(false);
    expect(checkServicePrice(svcInput({ expectedUpdatedAt: 5 })).ok).toBe(false);
  });
});

describe('checkPlanPrice', () => {
  it('accepts a tiered plan: empty = not offered (null)', () => {
    expect(checkPlanPrice(planInput())).toEqual({
      ok: true,
      body: {
        expectedUpdatedAt: SAMC.updatedAt,
        name: 'Semi-Comprehensive AMC',
        rates: { splitSmall: 2999, splitLarge: 3999, windowSmall: null, windowLarge: null },
        gstRatePercent: 0,
      },
    });
  });

  it('a rate of 0 is refused with the "not offered" wording; empty still means not offered', () => {
    expect(checkPlanPrice(planInput({ rates: { splitSmall: '0', splitLarge: '3999', windowSmall: '', windowLarge: '' } }))).toEqual({
      ok: false,
      fields: { 'rates.splitSmall': PRICE_MESSAGES.zeroOptional },
    });
    const flat = { expectedUpdatedAt: FLATP.updatedAt, pricingModel: 'FLAT_PER_UNIT', name: 'Flat AMC', rates: { flat: '0' }, gstRatePercent: 18 };
    expect(checkPlanPrice(flat)).toEqual({ ok: false, fields: { 'rates.flat': PRICE_MESSAGES.zeroRequired } });
  });

  it('a tiered plan must keep at least one of its four rates', () => {
    const none = { splitSmall: '', splitLarge: '', windowSmall: '', windowLarge: '' };
    expect(checkPlanPrice(planInput({ rates: none }))).toEqual({ ok: false, fields: { rates: PRICE_MESSAGES.oneRate } });
  });

  it('a flat plan keeps its price per AC and sends only `flat`', () => {
    const input = { expectedUpdatedAt: FLATP.updatedAt, pricingModel: 'FLAT_PER_UNIT', name: 'Flat AMC', rates: { flat: '1500' }, gstRatePercent: 18 };
    expect(checkPlanPrice(input)).toEqual({
      ok: true,
      body: { expectedUpdatedAt: FLATP.updatedAt, name: 'Flat AMC', rates: { flat: 1500 }, gstRatePercent: 18 },
    });
    expect(checkPlanPrice({ ...input, rates: { flat: '' } })).toEqual({ ok: false, fields: { 'rates.flat': PRICE_MESSAGES.flatRate } });
  });

  it('checks each rate (3 decimals) and takes GST 40 and 150-character names', () => {
    expect(checkPlanPrice(planInput({ rates: { splitSmall: '1.234', splitLarge: '', windowSmall: '', windowLarge: '' } }))).toEqual({
      ok: false,
      fields: { 'rates.splitSmall': PRICE_MESSAGES.money },
    });
    expect(checkPlanPrice(planInput({ gstRatePercent: 40 })).ok).toBe(true);
    expect(checkPlanPrice(planInput({ gstRatePercent: 17 }))).toEqual({ ok: false, fields: { gstRatePercent: PRICE_MESSAGES.gst } });
    expect(checkPlanPrice(planInput({ name: 'x'.repeat(150) })).ok).toBe(true);
    expect(checkPlanPrice(planInput({ name: 'x'.repeat(151) }))).toEqual({ ok: false, fields: { name: PRICE_MESSAGES.planName } });
  });
});

/* ---------------------------------------------------------------- the server actions */

describe('saveServicePrice / savePlanPrice', () => {
  it('ESS Staff is refused before any PYS call', async () => {
    me.current = STAFF;
    expect(await saveServicePrice('SVC-DRY', svcInput())).toEqual({ forbidden: true });
    expect(await savePlanPrice('SAMC-1', planInput())).toEqual({ forbidden: true });
    expect(adminRequest).not.toHaveBeenCalled();
    expect(updateTag).not.toHaveBeenCalled();
  });

  it('a bad value never reaches PYS (GST 17, 3 decimals)', async () => {
    expect(await saveServicePrice('SVC-DRY', svcInput({ gstRatePercent: 17 }))).toEqual({ fields: { gstRatePercent: PRICE_MESSAGES.gst } });
    expect(await saveServicePrice('SVC-DRY', svcInput({ basePrice: '1.999' }))).toEqual({ fields: { basePrice: PRICE_MESSAGES.money } });
    expect(await saveServicePrice('bad code!', svcInput())).toEqual({ error: PRICE_MESSAGES.unreachable });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('sends the PATCH body exactly, with expectedUpdatedAt as received, then expires the catalog', async () => {
    const saved = { ...DRY, basePrice: 450, total: 531, updatedAt: '2026-12-15T10:00:00.999999+00:00' };
    adminRequest.mockResolvedValueOnce(saved);
    expect(await saveServicePrice('SVC-DRY', svcInput({ basePrice: '450' }))).toEqual({ ok: true, row: saved });
    expect(adminRequest).toHaveBeenCalledWith('PATCH', '/prices/services/SVC-DRY', {
      expectedUpdatedAt: '2026-12-10T09:00:00.123456+00:00',
      name: 'Dry service',
      basePrice: 450,
      gstRatePercent: 18,
    });
    expect(updateTag).toHaveBeenCalledWith('catalog');
    expect(revalidatePath).toHaveBeenCalledWith('/admin/prices', undefined);
  });

  it('sends a plan PATCH to /prices/amc/:code with nulls for rates that are not offered', async () => {
    adminRequest.mockResolvedValueOnce({ ...SAMC, updatedAt: '2026-12-15T10:00:00.000000+00:00' });
    const r = await savePlanPrice('SAMC-1', planInput());
    expect(r.ok).toBe(true);
    expect(adminRequest).toHaveBeenCalledWith('PATCH', '/prices/amc/SAMC-1', {
      expectedUpdatedAt: '2026-12-10T10:00:00.654321+00:00',
      name: 'Semi-Comprehensive AMC',
      rates: { splitSmall: 2999, splitLarge: 3999, windowSmall: null, windowLarge: null },
      gstRatePercent: 0,
    });
    expect(updateTag).toHaveBeenCalledWith('catalog');
  });

  it('409 PRICE_CHANGED says someone changed it, and the catalog is not touched', async () => {
    adminRequest.mockRejectedValueOnce(new PysError(409, 'PRICE_CHANGED', 'changed'));
    expect(await saveServicePrice('SVC-DRY', svcInput())).toEqual({ error: PRICE_MESSAGES.changed });
    expect(PRICE_MESSAGES.changed).toBe('Someone changed this price. Reload to see it.');
    expect(updateTag).not.toHaveBeenCalled();
  });

  it('PYS 422 shows next to the field; other failures are the generic message', async () => {
    adminRequest.mockRejectedValueOnce(new AdminValidationError({ 'body.basePrice': 'Too big' }));
    expect(await saveServicePrice('SVC-DRY', svcInput())).toEqual({ fields: { basePrice: PRICE_MESSAGES.money } });
    adminRequest.mockRejectedValueOnce(new PysError(404, 'NOT_FOUND', 'x'));
    expect(await saveServicePrice('SVC-DRY', svcInput())).toEqual({ error: PRICE_MESSAGES.unreachable });
    adminRequest.mockRejectedValueOnce(new PysError(500, 'SERVER', 'x'));
    expect(await savePlanPrice('SAMC-1', planInput())).toEqual({ error: PRICE_MESSAGES.unreachable });
    expect(PRICE_MESSAGES.unreachable).toBe('Could not save. Try again.');
  });
});

/* ---------------------------------------------------------------- the page */

describe('PriceScreen', () => {
  it('shows services and AMC plans to ESS Admin, with the intro line', async () => {
    adminRequest.mockResolvedValueOnce(PRICES);
    render((await PriceScreen()) as ReactElement);
    expect(adminRequest).toHaveBeenCalledWith('GET', '/prices', undefined);
    expect(screen.getByRole('heading', { level: 1, name: 'Prices' })).toBeTruthy();
    expect(
      screen.getByText('Prices before GST. The website shows the price with GST. Changing a price here does not change AMC contracts already sold.'),
    ).toBeTruthy();
    expect(screen.getByText('AMC bills use the GST set in PYS billing settings.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Services' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'AMC plans' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Dry service' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Semi-Comprehensive AMC' })).toBeTruthy();
  });

  it('ESS Staff sees the prices with no inputs and no Save buttons', async () => {
    me.current = STAFF;
    adminRequest.mockResolvedValueOnce(PRICES);
    const { container } = render((await PriceScreen()) as ReactElement);
    expect(container.querySelectorAll('input, select, textarea, button')).toHaveLength(0);
    expect(screen.getByText('Dry service')).toBeTruthy();
    expect(container.textContent).toContain('₹399');
    expect(container.textContent).toContain('₹470.82');
  });

  it('ESS Staff: a row that is not on the website is tagged and listed after the visible ones', async () => {
    me.current = STAFF;
    const hiddenSvc = { ...DRY, code: 'SVC-OFF', name: 'Hidden service', isPublic: false };
    const inactivePlan = { ...SAMC, code: 'OFF-1', name: 'Retired AMC', isActive: false };
    adminRequest.mockResolvedValueOnce({ services: [hiddenSvc, PCB], amcPlans: [inactivePlan, FLATP] });
    const { container } = render((await PriceScreen()) as ReactElement);
    const text = container.textContent ?? '';
    expect(text.indexOf('PCB repair')).toBeLessThan(text.indexOf('Hidden service'));
    expect(text.indexOf('Flat AMC')).toBeLessThan(text.indexOf('Retired AMC'));
    expect(screen.getAllByText('Not on the website')).toHaveLength(2);
  });
});

describe('PriceEditor', () => {
  const group = (name: string) => within(screen.getByRole('group', { name }));

  it('has a visible label on every input, and decimal keyboards for money', () => {
    const { container } = render(<PriceEditor prices={PRICES} canEdit />);
    const fields = container.querySelectorAll('input, select');
    expect(fields.length).toBeGreaterThan(0);
    for (const f of Array.from(fields)) {
      const id = f.getAttribute('id');
      expect(id).toBeTruthy();
      expect(container.querySelector(`label[for="${id}"]`)?.textContent?.trim()).toBeTruthy();
    }
    expect((group('Dry service').getByLabelText('Price before GST (₹)') as HTMLInputElement).inputMode).toBe('decimal');
  });

  it('services: GST offers 0/5/12/18/28 only; plans also 40', () => {
    render(<PriceEditor prices={PRICES} canEdit />);
    const opts = (sel: HTMLElement) => Array.from((sel as HTMLSelectElement).options).map((o) => o.value);
    expect(opts(group('Dry service').getByLabelText('GST %'))).toEqual(['0', '5', '12', '18', '28']);
    expect(opts(group('Semi-Comprehensive AMC').getByLabelText('GST %'))).toEqual(['0', '5', '12', '18', '28', '40']);
  });

  it('quote-after-diagnosis shows "Price after inspection", not a price input', () => {
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('PCB repair');
    expect(g.getByText('Price after inspection')).toBeTruthy();
    expect(g.queryByLabelText('Price before GST (₹)')).toBeNull();
    expect(g.getByLabelText('Name')).toBeTruthy();
    expect(g.getByLabelText('GST %')).toBeTruthy();
  });

  it('plans use the same size wording as the public AMC page; flat plans have "Price per AC"', () => {
    render(<PriceEditor prices={PRICES} canEdit />);
    const t = group('Semi-Comprehensive AMC');
    for (const label of ['Split · up to 1 ton', 'Split · 1.5–2 ton', 'Window · up to 1 ton', 'Window · 1.5–2 ton']) {
      expect(t.getByLabelText(label)).toBeTruthy();
    }
    expect(group('Flat AMC').getByLabelText('Price per AC')).toBeTruthy();
  });

  it('the with-GST total follows what is typed, and the GST choice', () => {
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('Dry service');
    expect(g.getByText('With GST: ₹470.82')).toBeTruthy();
    fireEvent.change(g.getByLabelText('Price before GST (₹)'), { target: { value: '1000' } });
    expect(g.getByText('With GST: ₹1,180')).toBeTruthy();
    fireEvent.change(g.getByLabelText('GST %'), { target: { value: '28' } });
    expect(g.getByText('With GST: ₹1,280')).toBeTruthy();
    fireEvent.change(g.getByLabelText('Price before GST (₹)'), { target: { value: '12abc' } });
    expect(g.getByText('With GST: —')).toBeTruthy();
  });

  it('saves one row: sends only that row, shows the success line, and the new updatedAt is used next time', async () => {
    const saved = { ...DRY, basePrice: 450, total: 531, updatedAt: '2026-12-15T10:00:00.999999+00:00' };
    adminRequest.mockResolvedValueOnce(saved);
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('Dry service');
    fireEvent.change(g.getByLabelText('Price before GST (₹)'), { target: { value: '450' } });
    fireEvent.click(g.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(g.getByRole('status').textContent).toBe('Saved. The website shows the new price within a minute.'));
    expect(adminRequest).toHaveBeenCalledTimes(1);
    expect(adminRequest.mock.calls[0]).toEqual([
      'PATCH',
      '/prices/services/SVC-DRY',
      { expectedUpdatedAt: DRY.updatedAt, name: 'Dry service', basePrice: 450, gstRatePercent: 18 },
    ]);
    expect(updateTag).toHaveBeenCalledWith('catalog');

    adminRequest.mockResolvedValueOnce(saved);
    // The row leaves its "saving" state just after the status line appears: wait for the Save button to be back.
    const again = await waitFor(() => g.getByRole('button', { name: 'Save' }));
    fireEvent.click(again);
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(2));
    expect((adminRequest.mock.calls[1][2] as { expectedUpdatedAt: string }).expectedUpdatedAt).toBe('2026-12-15T10:00:00.999999+00:00');
  });

  it('shows a field message next to the field and sends nothing for GST/decimal mistakes', async () => {
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('Dry service');
    fireEvent.change(g.getByLabelText('Price before GST (₹)'), { target: { value: '1.234' } });
    fireEvent.click(g.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(g.getByText(PRICE_MESSAGES.money)).toBeTruthy());
    expect(g.getByLabelText('Price before GST (₹)').getAttribute('aria-invalid')).toBe('true');
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('a row that is not on the website is tagged, listed after the visible ones, and saves with just "Saved."', async () => {
    const hidden: AdminServicePrice = { ...DRY, code: 'SVC-OFF', name: 'Hidden service', isActive: false };
    const hiddenPlan: AdminPlanPrice = { ...SAMC, code: 'OFF-1', name: 'Retired AMC', isPublic: false };
    adminRequest.mockResolvedValueOnce({ ...hidden, basePrice: 500 });
    const { container } = render(<PriceEditor prices={{ services: [hidden, PCB], amcPlans: [hiddenPlan, FLATP] }} canEdit />);
    const text = container.textContent ?? '';
    expect(text.indexOf('PCB repair')).toBeLessThan(text.indexOf('Hidden service'));
    expect(text.indexOf('Flat AMC')).toBeLessThan(text.indexOf('Retired AMC'));
    expect(screen.getAllByText('Not on the website')).toHaveLength(2);
    expect(group('Hidden service').getByText('Not on the website')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'PCB repair' })).queryByText('Not on the website')).toBeNull();
    const g = group('Hidden service');
    fireEvent.change(g.getByLabelText('Price before GST (₹)'), { target: { value: '500' } });
    fireEvent.click(g.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(g.getByRole('status').textContent).toBe('Saved.'));
  });

  it('a field mistake shows the summary "Check the highlighted fields and try again."', async () => {
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('Dry service');
    fireEvent.change(g.getByLabelText('Price before GST (₹)'), { target: { value: '0' } });
    fireEvent.click(g.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(g.getByText(PRICE_MESSAGES.zeroRequired)).toBeTruthy());
    expect(g.getByRole('alert').textContent).toBe('Check the highlighted fields and try again.');
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('409 shows "Someone changed this price. Reload to see it."', async () => {
    adminRequest.mockRejectedValueOnce(new PysError(409, 'PRICE_CHANGED', 'changed'));
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('Semi-Comprehensive AMC');
    fireEvent.change(g.getByLabelText('Split · up to 1 ton'), { target: { value: '3100' } });
    fireEvent.click(g.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(g.getByRole('alert').textContent).toBe('Someone changed this price. Reload to see it.'));
    expect(updateTag).not.toHaveBeenCalled();
  });

  it('an ended session sends the person to sign in again', async () => {
    const { AdminAuthError } = await import('@/lib/admin/pys-admin');
    adminRequest.mockRejectedValueOnce(new AdminAuthError());
    render(<PriceEditor prices={PRICES} canEdit />);
    const g = group('Dry service');
    fireEvent.click(g.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(String(router.replace.mock.calls[0][0])).toContain('/admin/login');
  });
});
