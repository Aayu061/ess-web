// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type React from 'react';
import { renderToString } from 'react-dom/server';

// S14 Task 6: while the AC shop is closed (src/lib/shop-mode.ts) no product reaches a visitor, and the old
// addresses lead to /shop, which shows the AC model list with "Ask for a price" (26 Dec 2026).

const { getProducts, getProduct, getSiteBasics, getCatalog, getHeroCard } = vi.hoisted(() => ({
  getProducts: vi.fn(),
  getProduct: vi.fn(),
  getSiteBasics: vi.fn(),
  getCatalog: vi.fn(),
  getHeroCard: vi.fn(),
}));
vi.mock('@/lib/data', async (orig) => ({ ...(await orig<typeof import('@/lib/data')>()), getProducts, getProduct, getSiteBasics, getCatalog, getHeroCard }));
const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  }),
}));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), redirect, usePathname: () => '/shop' }));

const DUMMY = { id: 'dummy-1', name: 'Dummy Split AC 1.5 Ton', brand: 'DummyBrand', price: 41999, mrp: 52000, inStock: true, imageUrl: null, seller: { name: 'Dummy Seller' } };
const IDENTITY = { phone: '+91 7977805245', whatsapp: '+91 7977805245' };

beforeEach(() => {
  for (const f of [getProducts, getProduct, getSiteBasics, getCatalog, getHeroCard, redirect]) f.mockClear();
  getProducts.mockResolvedValue([DUMMY]);
  getProduct.mockResolvedValue(DUMMY);
});
afterEach(() => cleanup());

describe('the switch', () => {
  it('is closed, with temporary redirects for AC pages and the AC enquiry list', async () => {
    const mode = await import('@/lib/shop-mode');
    expect(mode.SHOP_OPEN).toBe(false);
    expect(mode.SHOP_NAV_LABEL).toBe('New ACs');
    expect(mode.NEW_AC_CONTACT_HREF).toBe('/contact?topic=new-ac#msg');
    const config = (await import('../next.config')).default;
    const redirects = await config.redirects!();
    expect(redirects).toEqual(expect.arrayContaining([
      { source: '/shop/:id', destination: '/shop', permanent: false },
      { source: '/enquiry', destination: '/shop', permanent: false },
    ]));
    // They come first, ahead of the old-site redirects.
    expect(redirects.slice(0, 2).map((r) => r.source)).toEqual(['/shop/:id', '/enquiry']);
  });
});

describe('clean /shop address (proxy)', () => {
  it('drops a visitor query such as ?product=<id> so it never ends up in the cached page', async () => {
    const { closedShopRedirect } = await import('@/lib/shop-mode');
    const to = (u: string) => closedShopRedirect(new URL(u))?.toString() ?? null;
    expect(to('https://ess.example/shop?product=TLRbwbHUxbXgBIJ9eCZM')).toBe('https://ess.example/shop');
    expect(to('https://ess.example/shop?type=split&star=5')).toBe('https://ess.example/shop');
    // In-app navigation keeps Next's own _rsc parameter.
    expect(to('https://ess.example/shop?product=abc&_rsc=x1')).toBe('https://ess.example/shop?_rsc=x1');
  });

  it('leaves the clean address, Next-only requests and other pages alone', async () => {
    const { closedShopRedirect } = await import('@/lib/shop-mode');
    for (const u of ['https://ess.example/shop', 'https://ess.example/shop?_rsc=x1', 'https://ess.example/services?x=1', 'https://ess.example/shopping?product=1']) {
      expect(closedShopRedirect(new URL(u))).toBeNull();
    }
  });
});

/** /shop's HTML as the server sends it. */
async function shopHtml() {
  getSiteBasics.mockResolvedValue({ identity: { ...IDENTITY, email: 'x@y.z' }, hero: {} });
  const page = await import('@/app/(site)/shop/page');
  // The page returns <ModelListPage/>, an async server component: resolve it, then render its HTML.
  const outer = (await page.default()) as React.ReactElement<object, (p: object) => Promise<React.ReactElement>>;
  return { page, html: renderToString(await outer.type(outer.props)) };
}

describe('/shop', () => {
  it('lists the AC models in the server HTML and never reads a product', async () => {
    const { page, html } = await shopHtml();
    expect(page.metadata.title).toBe('New ACs');
    expect(JSON.stringify(page.metadata)).not.toMatch(/marketplace|seller|coming soon/i);
    const box = document.createElement('div');
    box.innerHTML = html;
    expect(box.querySelector('h1')!.textContent).toBe('New ACs');
    expect(box.textContent).toContain('Choose a model and ask us for a price. We sell it, deliver it and install it.');
    expect(box.textContent).toContain('We confirm the price and whether the AC is available when we reply. Star rating as given by the brand; please check the label.');
    expect(box.querySelectorAll('[aria-label="AC models"] > li')).toHaveLength(85);
    expect(html).not.toContain('Dummy');
    expect(getProducts).not.toHaveBeenCalled();
  });

  it('keeps a way to call, WhatsApp and write, and has no seller or coming-soon text', async () => {
    const box = document.createElement('div');
    box.innerHTML = (await shopHtml()).html;
    document.body.append(box);
    const q = within(box);
    expect(q.getByRole('heading', { name: 'Need an AC now?' })).toBeTruthy();
    expect(q.getByRole('link', { name: 'Call us' }).getAttribute('href')).toBe('tel:+917977805245');
    expect(q.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe('https://wa.me/917977805245');
    expect(q.getByRole('link', { name: 'Send a message' }).getAttribute('href')).toBe('/contact?topic=new-ac#msg');
    expect(q.getByRole('link', { name: 'Book a service' }).getAttribute('href')).toBe('/book');
    expect(q.getByRole('link', { name: 'See AMC plans' }).getAttribute('href')).toBe('/amc');
    expect(box.textContent).not.toMatch(/marketplace|seller|vendor|coming soon|\bsoon\b|Sell ACs|₹/i);
    expect(box.querySelector('a[href="/sell"]')).toBeNull();
    box.remove();
  });
});

describe('/shop/[id] and /enquiry (second line behind the redirects)', () => {
  it('a product page redirects to /shop without reading the product', async () => {
    const page = await import('@/app/(site)/shop/[id]/page');
    await expect(page.default({ params: Promise.resolve({ id: 'dummy-1' }) })).rejects.toThrow('NEXT_REDIRECT /shop');
    expect(await page.generateStaticParams()).toEqual([{ id: 'sample' }]);
    const meta = await page.generateMetadata({ params: Promise.resolve({ id: 'dummy-1' }) });
    expect(JSON.stringify(meta)).not.toContain('Dummy');
    expect(getProduct).not.toHaveBeenCalled();
    expect(getProducts).not.toHaveBeenCalled();
  });

  it('the AC enquiry list redirects to /shop without reading products', async () => {
    const page = await import('@/app/(site)/enquiry/page');
    await expect(page.default()).rejects.toThrow('NEXT_REDIRECT /shop');
    expect(getProducts).not.toHaveBeenCalled();
  });
});

describe('sitemap', () => {
  it('lists /shop but no AC page, and reads no product', async () => {
    getCatalog.mockResolvedValue({ services: [], amcPlans: [] });
    const sitemap = (await import('@/app/sitemap')).default;
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith('/shop'))).toBe(true);
    expect(urls.some((u) => u.includes('/shop/'))).toBe(false);
    expect(getProducts).not.toHaveBeenCalled();
  });
});

describe('home page teaser', () => {
  it('asks the visitor to choose a model, links to /shop, and promises nothing more', async () => {
    const { NewAcTeaser } = await import('@/components/home/new-ac-teaser');
    const { AC_MODELS } = await import('@/lib/ac-models');
    const { container } = render(<NewAcTeaser models={AC_MODELS} />);
    expect(screen.getByRole('heading', { name: 'New ACs' })).toBeTruthy();
    expect(screen.getByText('Choose a model and ask us for a price. We sell it, deliver it and install it.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Choose a model' }).getAttribute('href')).toBe('/shop');
    // Only the types that are in the list.
    expect(within(screen.getByRole('list', { name: 'AC types in our list' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Split', 'Window']);
    expect(container.textContent).not.toMatch(/₹|GST|From |soon|marketplace|seller/i);
  });
});

describe('header', () => {
  it('hides the AC enquiry pill even when an old enquiry list is saved in the browser', async () => {
    const { ENQUIRY_KEY } = await import('@/lib/basket');
    localStorage.setItem(ENQUIRY_KEY, JSON.stringify({ v: 1, lines: [{ key: 'PRODUCT:dummy-1', type: 'PRODUCT', ref: 'dummy-1', name: 'Dummy Split AC', quantity: 2 }] }));
    // The saved list is valid: the pill on its own would show it...
    const { EnquiryPill } = await import('@/components/basket/basket-pill');
    const pill = render(<EnquiryPill />);
    expect(screen.getByRole('link', { name: 'Your AC enquiry: 2 ACs' })).toBeTruthy();
    pill.unmount();
    // ...but the header leaves it out while the shop is closed.
    const { SiteHeader } = await import('@/components/site/site-header');
    render(<SiteHeader />);
    expect(screen.queryByRole('link', { name: /Your AC enquiry/ })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'New ACs' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Soon')).toBeNull();
    localStorage.clear();
  });
});

describe('contact form prefill', () => {
  it('starts the message with "New AC Enquiry" for ?topic=new-ac, and sends it in the same message field', async () => {
    window.history.replaceState(null, '', '/contact?topic=new-ac');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ trackingCode: 'ESS-CNTC-0002', intakeNumber: 'WEB-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { ContactForm } = await import('@/components/forms/contact-form');
    render(<ContactForm />);
    const box = screen.getByLabelText(/^Message/) as HTMLTextAreaElement;
    expect(box.value).toBe('New AC Enquiry\n\n');
    fireEvent.change(box, { target: { value: 'New AC Enquiry\n\n1.5 ton split for a bedroom' } });
    fireEvent.change(screen.getByLabelText(/^Your name/), { target: { value: 'Asha Rao' } });
    fireEvent.change(screen.getByLabelText(/^Mobile number/), { target: { value: '9876543210' } });
    act(() => fireEvent.click(screen.getByRole('checkbox', { name: /I agree that/ })));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send message' })));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'CONTACT', message: 'New AC Enquiry\n\n1.5 ton split for a bedroom' });
    // Nothing new is collected: the same fields as any contact message.
    expect(Object.keys(body).sort()).toEqual(['clientRequestId', 'consent', 'contact', 'elapsedMs', 'hp', 'kind', 'message', 'ref']);
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('leaves the message empty on plain /contact', async () => {
    window.history.replaceState(null, '', '/contact');
    const { ContactForm } = await import('@/components/forms/contact-form');
    render(<ContactForm />);
    expect((screen.getByLabelText(/^Message/) as HTMLTextAreaElement).value).toBe('');
    window.history.replaceState(null, '', '/');
  });
});
