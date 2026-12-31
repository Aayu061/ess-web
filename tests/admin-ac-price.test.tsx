// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';

const getMe = vi.fn<() => Promise<unknown>>();
const adminRequest = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  getMe: () => getMe(),
  adminRequest: (...args: unknown[]) => adminRequest(...args),
}));
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/price-calculator' }) }));

import { AcPriceScreen } from '@/components/admin/ac-price-view';
import { AC_PRICE_MESSAGES as M, acPrice, customerPays, customerText, linePlusGst, lineWithGstInside, readPaise, readPercent } from '@/lib/admin/ac-price';
import { AdminAuthError } from '@/lib/admin/pys-admin';
import { acModelName, type AcModel } from '@/lib/ac-models';
import { PysError } from '@/lib/pys/client';

const MODELS: AcModel[] = [
  { id: 'lg-w1', brand: 'LG', model: 'W1', ton: 1, stars: null, type: 'window', inverter: false },
  { id: 'daikin-f50', brand: 'Daikin', model: 'F50', ton: 1.5, stars: 3, type: 'split', inverter: true },
  { id: 'daikin-old', brand: 'Daikin', model: 'OLD9', ton: 2, stars: 3, type: 'split', inverter: true, hidden: true },
];

describe('the sums', () => {
  it("the owner's example: 35,400 + 10%, installation 1,500 + 18% = 40,710", () => {
    const ac = lineWithGstInside('AC', acPrice('35,400', '10', '%')!, 1800);
    const fit = linePlusGst('Installation', 150_000, 1800);
    expect(ac).toMatchObject({ total: 3_894_000, gst: 594_000, base: 3_300_000 });
    expect(fit).toMatchObject({ gst: 27_000, total: 177_000 });
    expect(customerPays([ac, fit])).toBe(4_071_000);
    expect(customerText(ac, [fit])).toBe('AC: ₹38,940 (includes 18% GST, ₹5,940)\nInstallation: ₹1,770 (₹1,500 + 18% GST, ₹270)\nTotal to pay: ₹40,710');
  });

  it('adds rupees or percent; nothing while one of the two is missing', () => {
    expect(acPrice('35400', '2,000', 'Rs')).toBe(3_740_000);
    expect(acPrice('35400', '0', '%')).toBe(3_540_000);
    expect(acPrice('35400', '7.5', '%')).toBe(3_805_500);
    expect(acPrice('', '10', '%')).toBeNull();
    expect(acPrice('0', '10', '%')).toBeNull();
    expect(acPrice('35400', '', '%')).toBeNull();
  });

  it('rounds each line to paise and the sum to whole rupees, and says so', () => {
    const ac = lineWithGstInside('AC', 3_333_333, 1800);
    expect(ac.base + ac.gst).toBe(3_333_333);
    const line = linePlusGst('Pipe', 9_999, 1800);
    expect(line.gst).toBe(1_800);
    expect(customerPays([ac, line])).toBe(3_345_100);
    expect(customerText(ac, [line])).toContain('Total to pay: ₹33,451 (rounded to whole rupees)');
  });

  it('rounds to the nearest, up and down', () => {
    // 1.00 / 1.18 = 0.8475 (up to 0.85); 1.01 / 1.18 = 0.8559 (up to 0.86); 1.02 / 1.18 = 0.8644 (down to 0.86)
    expect([100, 101, 102].map((t) => lineWithGstInside('AC', t, 1800).base)).toEqual([85, 86, 86]);
    expect([10_049, 10_050].map((t) => customerPays([lineWithGstInside('AC', t, 1800)]))).toEqual([10_000, 10_100]);
  });

  it('a minus line is the exact mirror of a plus line', () => {
    const plus = linePlusGst('a', 1_025, 1800);
    const minus = linePlusGst('a', -1_025, 1800);
    expect(minus.total).toBe(-plus.total);
    expect(linePlusGst('a', -25, 200).gst).toBe(-linePlusGst('a', 25, 200).gst);
  });

  it('reads amounts and percents, and refuses the rest', () => {
    expect(readPaise('1,500.50')).toBe(150_050);
    expect(readPaise('-500')).toBeNull();
    expect(readPaise('-500', true)).toBe(-50_000);
    expect(readPaise('−500', true)).toBe(-50_000);
    expect(Object.is(readPaise('-0', true), 0)).toBe(true);
    for (const bad of ['', 'abc', '--5', '1,00,00,001']) expect(readPaise(bad, true), bad).toBeNull();
    expect(readPercent('18')).toBe(1800);
    expect(readPercent('12.5 %')).toBe(1250);
    expect(readPercent('0')).toBe(0);
    for (const bad of ['', '-1', '100.01', '101', 'x', '1.234']) expect(readPercent(bad), bad).toBeNull();
  });

  it('says "no GST" for 0%', () => {
    expect(customerText(lineWithGstInside('AC', 100_000, 0), [linePlusGst('Pipe', 50_000, 0)])).toBe('AC: ₹1,000 (no GST)\nPipe: ₹500 (no GST)\nTotal to pay: ₹1,500');
  });
});

it('names a model with its size, stars, type and inverter', () => {
  expect(MODELS.slice(0, 2).map(acModelName)).toEqual(['LG W1, 1 ton, Window, Non-inverter', 'Daikin F50, 1.5 ton, 3 star, Split, Inverter']);
});

describe('the page', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  const fetchSpy = vi.fn();
  beforeEach(() => {
    getMe.mockReset().mockResolvedValue({ roles: ['ESS_STAFF'] });
    adminRequest.mockReset().mockResolvedValue({ published: { models: MODELS } });
    writeText.mockReset().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = async () => render((await AcPriceScreen()) as ReactElement);
  const box = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
  const type = (label: string | RegExp, value: string) => fireEvent.change(box(label), { target: { value } });
  const pays = () => screen.getByText('Customer pays').nextElementSibling!.textContent;
  const copyButton = () => screen.getByRole('button', { name: 'Copy for the customer' }) as HTMLButtonElement;
  const VENDOR = /^Vendor's price/;
  const AC = /^AC price/;

  it('starts empty, and gives the total of the example to ESS Staff', async () => {
    await open();
    expect([box(VENDOR).value, box('We add').value, box(AC).value]).toEqual(['', '', '']);
    expect(pays()).toBe('–');
    expect(copyButton().disabled).toBe(true);
    type(VENDOR, '35,400');
    expect(pays()).toBe('–');
    type('We add', '10');
    expect(box(AC).value).toBe('38940');
    expect(pays()).toBe('₹40,710');
  });

  it("copies the customer's lines, never the vendor's price or what we add, and keeps nothing", async () => {
    await open();
    type(VENDOR, '35,417');
    type('We add', '3,583');
    fireEvent.change(box('We add in % or Rs'), { target: { value: 'Rs' } });
    fireEvent.click(copyButton());
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(M.copied));
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('AC: ₹39,000');
    expect(text).not.toMatch(/35,?417|3,?583|vendor/i);
    // A change after copying: "Copied" is no longer true.
    type('Installation, price before GST', '2000');
    expect(screen.getByRole('status').textContent).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect([localStorage.length, sessionStorage.length, location.search]).toEqual([0, 0, '']);
  });

  it('staff can type another AC price; an emptied box or a new vendor price calculates again', async () => {
    await open();
    type(VENDOR, '35400');
    type('We add', '10');
    type(AC, '39,500');
    expect(pays()).toBe('₹41,270');
    type(AC, '');
    expect(box(AC).value).toBe('');
    expect(pays()).toBe('–');
    fireEvent.blur(box(AC));
    expect(box(AC).value).toBe('38940');
    type(AC, '39500');
    type(VENDOR, '40000');
    expect(box(AC).value).toBe('44000');
  });

  it('works with only an AC price, and without installation', async () => {
    await open();
    type(AC, '30000');
    type('Installation, price before GST', '');
    expect(pays()).toBe('₹30,000');
    fireEvent.click(copyButton());
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).not.toContain('Installation');
  });

  it('adds, names, takes off and removes a line', async () => {
    await open();
    type(AC, '30000');
    type('Installation, price before GST', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    expect(document.activeElement).toBe(box('Line 1, name'));
    // An untouched line does not stop the total.
    expect(pays()).toBe('₹30,000');
    type('Line 1, price before GST', '-500');
    expect(screen.getByText(M.name)).toBeTruthy();
    expect(pays()).toBe('–');
    type('Line 1, name', 'Offer');
    expect(pays()).toBe('₹29,410');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Offer' }));
    expect(pays()).toBe('₹30,000');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a line' }));
  });

  it('a wrong amount or percent is said at its box, and there is no total to copy', async () => {
    await open();
    type(AC, '30000');
    type('AC, GST %', '180');
    expect(box('AC, GST %').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(M.percent)).toBeTruthy();
    expect(pays()).toBe('–');
    expect(copyButton().disabled).toBe(true);
    type('AC, GST %', '28');
    type('Installation, price before GST', 'abc');
    expect(screen.getByText(M.amount)).toBeTruthy();
    expect(copyButton().disabled).toBe(true);
  });

  it('a wrong GST % of installation, and a half-filled or wrong line, stop the total and say why', async () => {
    await open();
    type(AC, '30000');
    expect(screen.queryByText(M.incomplete)).toBeNull();
    type('Installation, GST %', 'x');
    expect(screen.getByText(M.percent)).toBeTruthy();
    expect(pays()).toBe('–');
    type('Installation, GST %', '18');
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    type('Line 1, name', 'Pipe kit');
    expect(pays()).toBe('–');
    expect(screen.getByText(M.incomplete)).toBeTruthy();
    // An iPhone's number keys have no minus.
    expect(box('Pipe kit, price before GST').inputMode).toBe('text');
    type('Pipe kit, price before GST', '5x');
    expect(screen.getByText(M.lineAmount)).toBeTruthy();
    type('Pipe kit, price before GST', '1000');
    type('Pipe kit, GST %', '101');
    expect(screen.getByText(M.percent)).toBeTruthy();
    expect(copyButton().disabled).toBe(true);
    type('Pipe kit, GST %', '18');
    expect(pays()).toBe('₹32,950');
    expect(screen.queryByText(M.incomplete)).toBeNull();
  });

  it.each(['works', 'fails'])('a change while the copy is running: no message about the old text (copy %s)', async (how) => {
    let finish!: () => void;
    writeText.mockReturnValue(new Promise((ok, no) => (finish = () => (how === 'works' ? ok() : no(new Error('no'))))));
    await open();
    type(AC, '30000');
    fireEvent.click(copyButton());
    type('Installation, price before GST', '2000');
    await act(async () => finish());
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.queryByLabelText('Text for the customer')).toBeNull();
  });

  it('a total below zero cannot be copied', async () => {
    await open();
    type(AC, '100');
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    type('Line 1, name', 'Offer');
    type('Offer, price before GST', '-5000');
    expect(screen.getByRole('alert').textContent).toBe(M.belowZero);
    expect(copyButton().disabled).toBe(true);
  });

  it('shows the text, selected, when the browser refuses to copy', async () => {
    writeText.mockRejectedValue(new Error('no'));
    await open();
    type(AC, '30000');
    fireEvent.click(copyButton());
    const text = (await screen.findByLabelText('Text for the customer')) as HTMLTextAreaElement;
    expect(text.value).toContain('Total to pay: ₹31,770');
    expect(document.activeElement).toBe(text);
  });

  it('offers the models on the website by brand, none chosen; a hidden one is left out', async () => {
    await open();
    const select = screen.getByLabelText('AC model') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect([...select.querySelectorAll('optgroup')].map((g) => [g.label, ...[...g.children].map((o) => o.textContent)])).toEqual([
      ['Daikin', 'F50, 1.5 ton, 3 star, Split, Inverter'],
      ['LG', 'W1, 1 ton, Window, Non-inverter'],
    ]);
  });

  it('the chosen model names the AC line, on the page and in the text; without one it says AC', async () => {
    await open();
    type(AC, '30000');
    type('AC model', 'daikin-f50');
    expect(screen.getByRole('table').textContent).toContain('Daikin F50, 1.5 ton, 3 star, Split, Inverter');
    fireEvent.click(copyButton());
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(M.copied));
    expect(writeText.mock.calls[0][0]).toMatch(/^Daikin F50, 1\.5 ton, 3 star, Split, Inverter: ₹30,000 \(includes 18% GST/);
    // Another choice: the copied text is old. The price typed stays.
    type('AC model', '');
    expect(screen.getByRole('status').textContent).toBe('');
    expect(box(AC).value).toBe('30000');
    fireEvent.click(copyButton());
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1][0]).toMatch(/^AC: ₹30,000/);
  });

  it.each([
    ['PYS gives no answer', new PysError(503, 'UNAVAILABLE', 'no')],
    ['the stored list cannot be read', null],
  ])('still calculates when %s, and says that the list is missing', async (_how, err) => {
    if (err) adminRequest.mockRejectedValue(err);
    else adminRequest.mockResolvedValue({ published: { models: 'x' } });
    await open();
    expect(screen.queryByLabelText('AC model')).toBeNull();
    expect(screen.getByText(M.noModels)).toBeTruthy();
    type(AC, '30000');
    expect(pays()).toBe('₹31,770');
  });

  it('sends an ended session to sign in, back to this page', async () => {
    getMe.mockRejectedValue(new AdminAuthError());
    await expect(AcPriceScreen()).rejects.toMatchObject({ url: '/admin/login?expired=1&next=%2Fadmin%2Fprice-calculator' });
  });
});
