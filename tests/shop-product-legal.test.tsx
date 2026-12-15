// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';

// S14 R1 PR 9: the AC page always shows the MRP when known, and a "Product information" section with the legal details
// (Legal Metrology r.6(10)). Old PYS (during a deploy) may send products without the new keys: nothing may crash.

const { getProducts, getProduct, getSiteBasics } = vi.hoisted(() => ({ getProducts: vi.fn(), getProduct: vi.fn(), getSiteBasics: vi.fn() }));
vi.mock('@/lib/shop-mode', () => ({ SHOP_OPEN: true }));
vi.mock('@/lib/data', async (orig) => ({ ...(await orig<typeof import('@/lib/data')>()), getProducts, getProduct, getSiteBasics }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); }, redirect: () => { throw new Error('REDIRECT'); }, usePathname: () => '/shop' }));
vi.mock('@/components/basket/add-to-request', () => ({ AddToEnquiry: () => null }));
vi.mock('@/components/shop/product-art', () => ({ ProductArt: () => null }));
vi.mock('@/components/shop/product-card', () => ({ ProductCard: () => null }));
vi.mock('@/components/shop/seller-disclosure', async (orig) => ({ ...(await orig<typeof import('@/components/shop/seller-disclosure')>()), SellerDisclosure: () => null }));
vi.mock('@/components/site/json-ld', () => ({ JsonLd: () => null }));
vi.mock('@/components/site/page-banner', () => ({ PageBanner: () => null }));
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ SITE_URL: 'https://ess.example' }) }));

const BASE = {
  id: 'daikin-1',
  name: 'Daikin 1.5 Ton 5 Star Split AC',
  category: 'residential',
  brand: 'Daikin',
  modelNumber: 'FTKM50',
  tonnage: '1.5 TR',
  starRating: '5 Star',
  price: 45990,
  mrp: 58400,
  inStock: true,
  isCustomQuote: false,
  description: null,
  specs: { coolingCapacity: null, powerConsumption: null, refrigerant: null, noiseLevel: null, dimensions: null },
  warranty: null,
  keyFeatures: [],
  imageUrl: null,
  spaceType: null,
  idealFor: null,
  countryOfOrigin: 'India',
  manufacturerName: 'Daikin Airconditioning India Pvt Ltd',
  manufacturerAddress: 'Neemrana, Rajasthan 301705',
  consumerCare: '1800 102 5200',
  displayOrder: 100,
  seller: { name: 'Acme Traders' },
};

async function show(over: Record<string, unknown> = {}, drop: string[] = []) {
  const product: Record<string, unknown> = { ...BASE, ...over };
  for (const k of drop) delete product[k];
  getProduct.mockResolvedValue(product);
  const page = await import('@/app/(site)/shop/[id]/page');
  const el = (await page.default({ params: Promise.resolve({ id: 'daikin-1' }) })) as ReactElement;
  return render(el);
}

beforeEach(() => {
  getProducts.mockResolvedValue([]);
  getSiteBasics.mockResolvedValue({ identity: { phone: '+91 7977805245' }, hero: {} });
});
afterEach(() => cleanup());

const info = () => screen.getByRole('region', { name: 'Product information' });

describe('MRP on the AC page', () => {
  it('price below the MRP: MRP struck through with "You save"', async () => {
    await show();
    const s = screen.getByText(/MRP ₹58,400 \(incl\. of all taxes\)/);
    expect(s.tagName).toBe('S');
    expect(screen.getByText('You save ₹12,410')).toBeTruthy();
  });

  it('price equal to the MRP: MRP shown plain, no "You save"', async () => {
    await show({ price: 58400 });
    const m = screen.getByText('MRP ₹58,400 (incl. of all taxes)');
    expect(m.tagName).not.toBe('S');
    expect(m.closest('s')).toBeNull();
    expect(screen.queryByText(/You save/)).toBeNull();
  });

  it('price on request: MRP still shown, plain', async () => {
    await show({ price: null, isCustomQuote: true });
    expect(screen.getByText('Price on request')).toBeTruthy();
    const m = screen.getByText('MRP ₹58,400 (incl. of all taxes)');
    expect(m.closest('s')).toBeNull();
    expect(screen.queryByText(/You save/)).toBeNull();
  });

  it('no MRP known: no MRP line, no crash', async () => {
    await show({ mrp: null });
    expect(screen.queryByText(/MRP/)).toBeNull();
  });
});

describe('Product information section', () => {
  it('lists the legal details and the fixed rows', async () => {
    await show();
    const rows = Object.fromEntries(Array.from(info().querySelectorAll('dt')).map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));
    expect(rows).toEqual({
      'Manufacturer or importer': 'Daikin Airconditioning India Pvt Ltd',
      Address: 'Neemrana, Rajasthan 301705',
      'Consumer care': '1800 102 5200',
      'Country of origin': 'India',
      'Generic name': 'Air conditioner',
      'Net quantity': '1 unit',
    });
  });

  it('hides the rows that are empty, keeps the fixed rows', async () => {
    await show({ manufacturerName: null, manufacturerAddress: '  ', consumerCare: null, countryOfOrigin: null });
    const labels = Array.from(info().querySelectorAll('dt')).map((dt) => dt.textContent);
    expect(labels).toEqual(['Generic name', 'Net quantity']);
  });

  it('an old PYS product without the keys still renders (rows hidden)', async () => {
    await show({}, ['manufacturerName', 'manufacturerAddress', 'consumerCare']);
    const labels = Array.from(info().querySelectorAll('dt')).map((dt) => dt.textContent);
    expect(labels).toEqual(['Country of origin', 'Generic name', 'Net quantity']);
    expect(within(info()).queryByText('Address')).toBeNull();
  });

  it('shows the details as text, never markup', async () => {
    await show({ manufacturerName: '<b>Evil</b>' });
    expect(info().querySelector('b')).toBeNull();
    expect(within(info()).getByText('<b>Evil</b>')).toBeTruthy();
  });
});
