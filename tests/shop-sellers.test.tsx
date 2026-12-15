// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import products from '../dev/fixtures/products.json';
import type { Product, SellerDisclosure as Seller } from '@/lib/pys/types';
import { productLd } from '@/lib/seo';

// S14 R1 Task 8: the shop shows who sells each AC, can filter by seller, and search data names the true seller.
// The shop switch is a constant (false live); these tests import the components directly.

const replace = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/shop',
  useSearchParams: () => new URLSearchParams(search),
}));

const { ShopBrowser } = await import('@/components/shop/shop-browser');
const { ProductCard } = await import('@/components/shop/product-card');
const { SellerDisclosure, stockText } = await import('@/components/shop/seller-disclosure');
const { sellerOptions, filterBySeller } = await import('@/lib/shop/seller-filter');

const fixture = ((products as { products?: Product[] }).products ?? (products as unknown as Product[])) as Product[];
const ESS_SELLER = fixture[0].seller;
const OUT: Seller = {
  code: 'OUT1',
  name: 'Cool Traders',
  legalName: 'Cool Traders Pvt Ltd',
  gstin: '27AAAAA0000A1Z5',
  address: '12 Market Road, Thane',
  phone: '+91 9000000001',
  email: 'hello@cooltraders.example',
  grievanceOfficer: { name: 'Asha Rao', email: 'grievance@cooltraders.example', phone: '+91 9000000002' },
  returnPolicy: '7-day return if unopened.',
  isFirstParty: false,
};
const essAc = (): Product => ({ ...fixture.find((p) => p.name === 'Voltas 2.0 Ton 3-Star Heavy Duty Inverter Split AC')!, seller: ESS_SELLER });
const outAc = (over: Partial<Product> = {}): Product => ({
  ...fixture.find((p) => p.name === 'Daikin 1.0 Ton 3-Star Inverter Split AC (FTKL Series)')!,
  id: 'out-1',
  seller: OUT,
  ...over,
});
const outWindow = (): Product => ({ ...fixture.find((p) => p.name.includes('Window'))!, id: 'out-2', seller: OUT });
const essWindow = (): Product => ({ ...fixture.find((p) => p.name.includes('Window'))!, seller: ESS_SELLER });

beforeEach(() => replace.mockReset());
afterEach(cleanup);

describe('F4-01 seller on the card', () => {
  it('says who sells it, for ESS and for an outside seller', () => {
    render(<ProductCard product={essAc()} />);
    expect(screen.getByText('Sold by Extreme Sales & Services')).toBeTruthy();
    cleanup();
    render(<ProductCard product={outAc()} />);
    expect(screen.getByText('Sold by Cool Traders')).toBeTruthy();
  });
});

describe('F4-02 seller filter', () => {
  const mixed = () => [essAc(), essWindow(), outAc(), outWindow()];

  it('is not shown with one seller', () => {
    search = '';
    render(<ShopBrowser products={[essAc(), essWindow()]} />);
    expect(screen.queryByLabelText('Seller')).toBeNull();
  });

  it('lists ESS first, then the others by name, with seller codes as values', () => {
    expect(sellerOptions([outAc(), essAc(), { ...outAc(), id: 'x', seller: { ...OUT, code: 'AAA', name: 'Aardvark ACs' } }])).toEqual([
      { code: 'ESS', name: 'Extreme Sales & Services' },
      { code: 'AAA', name: 'Aardvark ACs' },
      { code: 'OUT1', name: 'Cool Traders' },
    ]);
    expect(filterBySeller(mixed(), null)).toHaveLength(4);
    expect(filterBySeller(mixed(), 'OUT1').map((p) => p.id)).toEqual(['out-1', 'out-2']);
  });

  it('narrows the list together with the type filter, and writes the address', () => {
    search = 'seller=OUT1&type=window';
    render(<ShopBrowser products={mixed()} />);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Sold by Cool Traders')).toBeTruthy();
    expect((screen.getByLabelText('Seller') as HTMLSelectElement).value).toBe('OUT1');
    fireEvent.change(screen.getByLabelText('Seller'), { target: { value: 'ESS' } });
    expect(replace).toHaveBeenCalledWith('/shop?type=window&seller=ESS', { scroll: false });
    fireEvent.change(screen.getByLabelText('Seller'), { target: { value: '' } });
    expect(replace).toHaveBeenLastCalledWith('/shop?type=window', { scroll: false });
  });

  it('the seller pill removes only the seller filter', () => {
    search = 'seller=OUT1&type=window';
    render(<ShopBrowser products={mixed()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove filter: Seller: Cool Traders' })[0]);
    expect(replace).toHaveBeenLastCalledWith('/shop?type=window', { scroll: false });
  });

  it('Clear all drops the seller along with the other filters', () => {
    search = 'seller=OUT1&type=window';
    render(<ShopBrowser products={mixed()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear all' })[0]);
    expect(replace).toHaveBeenCalledTimes(1);
    const url = String(replace.mock.calls[0][0]);
    expect(url).not.toContain('seller');
    expect(url).not.toContain('type=');
  });

  it('?seller=OUT1 restores the outside seller list after a reload', () => {
    search = 'seller=OUT1';
    render(<ShopBrowser products={mixed()} />);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByText('Sold by Cool Traders')).toHaveLength(2);
  });

  it('treats an unknown seller code as no filter', () => {
    search = 'seller=GONE';
    render(<ShopBrowser products={mixed()} />);
    expect(screen.getAllByRole('article')).toHaveLength(4);
    expect((screen.getByLabelText('Seller') as HTMLSelectElement).value).toBe('');
  });
});

describe('F4-03 seller disclosure', () => {
  it('shows every field', () => {
    render(<SellerDisclosure seller={OUT} />);
    const sec = screen.getByRole('region', { name: 'Sold by' });
    expect(within(sec).getByText('Cool Traders')).toBeTruthy();
    for (const t of ['Cool Traders Pvt Ltd', '12 Market Road, Thane', '27AAAAA0000A1Z5', '+91 9000000001', 'hello@cooltraders.example', 'Asha Rao · grievance@cooltraders.example · +91 9000000002', '7-day return if unopened.']) {
      expect(within(sec).getByText(t)).toBeTruthy();
    }
  });

  it('leaves out grievance officer and returns when missing, with the default returns line', () => {
    render(<SellerDisclosure seller={{ ...OUT, grievanceOfficer: { name: null, email: null, phone: null }, returnPolicy: null }} />);
    expect(screen.queryByText('Grievance officer')).toBeNull();
    // M7 (launch wording pass): an outside seller's returns are the seller's, so the default never says "ask us".
    expect(screen.getByText('Returns: ask the seller before you buy; we can help you reach them.')).toBeTruthy();
    expect(screen.queryByText(/ask us/i)).toBeNull();
  });
});

describe('M7 stock wording', () => {
  it("an outside seller's AC that is out of stock: we check with the seller, never 'ask us when it is back'", () => {
    expect(stockText(false, OUT)).toBe('Out of stock: ask us and we will check with the seller');
    expect(stockText(true, OUT)).toBe('In stock');
  });

  it("ESS's own AC keeps its wording", () => {
    const ess = { ...OUT, isFirstParty: true };
    expect(stockText(false, ess)).toBe('Out of stock: ask us when it is back');
    expect(stockText(true, ess)).toBe('In stock');
  });
});

describe('F4-04 price on request', () => {
  it('shows no rupee amount', () => {
    const { container } = render(<ProductCard product={outAc({ price: null, mrp: null })} />);
    expect(screen.getByText('Price on request')).toBeTruthy();
    expect(container.textContent).not.toContain('₹');
  });
});

describe('F4-05 search data', () => {
  it('names the true seller of each product', () => {
    const ld = (p: Product) => productLd(p, 'https://x.test') as { offers: { seller: { name: string } } };
    expect(ld(outAc()).offers.seller.name).toBe('Cool Traders');
    expect(ld(essAc()).offers.seller.name).toBe('Extreme Sales & Services');
  });
});

describe('F4-07 long seller name', () => {
  const LONG = 'N'.repeat(120);

  it('wraps on the card and the filter select has a label', () => {
    const long = outAc({ seller: { ...OUT, name: LONG } });
    render(<ProductCard product={long} />);
    expect(screen.getByText(`Sold by ${LONG}`).className).toContain('break-words');
    cleanup();
    search = '';
    render(<ShopBrowser products={[essAc(), long]} />);
    const select = screen.getByLabelText('Seller');
    expect(select.tagName).toBe('SELECT');
    expect(select.className).toContain('max-w-full');
  });
});

describe('wording', () => {
  it('an outside seller card never says ESS warrants or installs the AC', () => {
    const { container } = render(<ProductCard product={outAc()} />);
    const text = container.textContent ?? '';
    for (const re of [/\bESS\b/, /Extreme Sales/i, /warrant|install/i]) expect(text).not.toMatch(re);
    // The check must be able to fail on drifted wording.
    for (const bad of ['Warranty by Extreme Sales', 'ESS installation included', 'Sold by ESS']) {
      expect([/\bESS\b/, /Extreme Sales/i, /warrant|install/i].some((re) => re.test(bad))).toBe(true);
    }
  });

  it('shows listing text as text, never markup', () => {
    const name = '<img src=x onerror=alert(1)> Cool';
    const { container } = render(<ProductCard product={outAc({ seller: { ...OUT, name } })} />);
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText(`Sold by ${name}`)).toBeTruthy();
  });
});
