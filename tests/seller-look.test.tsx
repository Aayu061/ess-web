import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* The new look on the seller pages (plan 2026-12-26, Task 11): one heading, the menu item current, every link a full
 * page load, no card left in the old glass, and no colour that only suits one of day or night. */

const UUID = '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11';
const at = { path: '/seller' };
const seller = { status: 'ACTIVE' };

// As it will be once the text is approved; tests/seller-privacy-hidden.test.tsx has it hidden, as now.
vi.mock('@/lib/seller/privacy-published', () => ({ SELLER_PRIVACY_PUBLISHED: true }));
vi.mock('next/navigation', () => ({
  usePathname: () => at.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
  unstable_rethrow: () => {},
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
// next/link renders a plain <a> too: the mark tells a client navigation from a full page load.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a data-soft="" href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/data', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data')>()),
  getSiteBasics: async () => {
    throw new Error('no PYS');
  },
}));
vi.mock('@/lib/seller/session', () => ({ getSellerSession: async () => ({ token: 't' }) }));

const at0 = '2026-12-29T04:00:00Z';
const revision = {
  id: UUID,
  productId: 'p1',
  kind: 'NEW',
  status: 'REJECTED',
  authorKind: 'SELLER',
  payload: { name: 'Daikin 1.5 Ton' },
  live: null,
  before: null,
  reviewReason: 'Photo is missing',
  closedByEss: false,
  createdByName: 'Asha',
  createdAt: at0,
  updatedAt: at0,
  submittedAt: at0,
  reviewedAt: at0,
};
const product = { productId: 'p1', name: 'Daikin 1.5 Ton', price: 41500, stock: 3, isPublished: true, takenDownBy: null, openRevision: null, lastRejection: null, lastClosed: null };
const line = {
  lineId: 'l1',
  intakeNumber: 'ENQ-7',
  receivedAt: at0,
  sentAt: at0,
  productId: 'p1',
  productName: 'Daikin 1.5 Ton',
  quantity: 2,
  notes: null,
  status: 'QUOTE_PENDING',
  listedPrice: null,
  quote: null,
  priceDueAt: at0,
  late: true,
  closeReason: null,
  customer: { name: 'Priya Shah', phone: '9876543210', area: 'Chembur', city: 'Mumbai', pincode: '400071', message: null },
};
const answer = (path: string): unknown => {
  if (path === '/me') return { name: 'Asha', role: 'OWNER', mustChangePassword: path === '/me' && at.path === '/seller/welcome', seller: { code: 'ACME', name: 'Acme Cooling', status: seller.status } };
  if (path.startsWith('/enquiries')) return { enquiries: [line], page: 1, hasMore: true };
  if (path.startsWith('/notifications')) return { messages: [{ id: 'm1', kind: 'X', subject: null, note: null, revisionId: null, at: at0, read: false }], page: 1, hasMore: true };
  if (path.startsWith('/activity')) return { items: [], page: 1, hasMore: false };
  if (path === '/company') return { company: { legalName: 'Acme Cooling LLP' }, canRequest: true, pending: null };
  if (path.startsWith('/listings?')) return { revisions: [revision], hasMore: true };
  if (path.startsWith('/listings/')) return revision;
  if (path.startsWith('/products?')) return { products: [product], hasMore: true };
  if (path.endsWith('/history')) return { revisions: [{ ...revision, kind: 'CHANGE', status: 'APPROVED', live: { name: 'Daikin 1.5 Ton' }, before: {} }] };
  if (path.startsWith('/products/')) return { product };
  throw new Error('not here');
};
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (_method: string, path: string) => answer(path),
}));

import SellerAuthLayout from '@/app/seller/(auth)/layout';
import Login from '@/app/seller/(auth)/login/page';
import Privacy from '@/app/seller/(auth)/privacy/page';
import Welcome from '@/app/seller/(auth)/welcome/page';
import SellerPanelLayout from '@/app/seller/(panel)/layout';
import Activity from '@/app/seller/(panel)/activity/page';
import Company from '@/app/seller/(panel)/company/page';
import Enquiries from '@/app/seller/(panel)/enquiries/page';
import NewListing from '@/app/seller/(panel)/listings/new/page';
import Listing from '@/app/seller/(panel)/listings/[id]/page';
import Messages from '@/app/seller/(panel)/messages/page';
import Home from '@/app/seller/(panel)/page';
import Products from '@/app/seller/(panel)/products/page';
import Product from '@/app/seller/(panel)/products/[id]/page';

const params = <T,>(value: T) => Promise.resolve(value);
const none = () => params({});

async function html(node: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return await new Response(stream).text();
}

beforeEach(() => {
  seller.status = 'ACTIVE';
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

/* address, page, the menu item that is current */
const PAGES: [string, () => Promise<ReactNode>, string][] = [
  ['/seller', () => Home(), '/seller'],
  ['/seller/enquiries', () => Enquiries({ searchParams: none() }), '/seller/enquiries'],
  ['/seller/products', () => Products({ searchParams: none() }), '/seller/products'],
  ['/seller/products/p1', () => Product({ params: params({ id: 'p1' }), searchParams: none() }), '/seller/products'],
  ['/seller/products/p1', () => Product({ params: params({ id: 'p1' }), searchParams: params({ change: '1' }) }), '/seller/products'],
  ['/seller/listings/new', () => NewListing({ searchParams: none() }), '/seller/products'],
  [`/seller/listings/${UUID}`, () => Listing({ params: params({ id: UUID }), searchParams: none() }), '/seller/products'],
  ['/seller/messages', () => Messages({ searchParams: none() }), '/seller/messages'],
  ['/seller/activity', () => Activity({ searchParams: none() }), '/seller/activity'],
  ['/seller/company', () => Company(), '/seller/company'],
];

// The shop card in the listing form's preview is the public page's own, inside an inert box: nothing in it can be used.
const soft = (out: string) => out.replace(/<article\b[^>]*class="glass group[\s\S]*?<\/article>/g, '').match(/<a\b[^>]*data-soft[^>]*>/g) ?? [];
/** The old see-through cards. A second button keeps the class (portal.css restyles a.glass and button.glass). */
const oldCards = (out: string) => (out.match(/<(?!a\b|button\b|article\b)\w+\b[^>]*class="(?:[^"]* )?glass(?:-strong)?(?: [^"]*)?"/g) ?? []);

describe('signed-in seller pages in the new look', () => {
  it.each(PAGES)('%s: one h1, the menu item current, full page loads, new cards', async (path, page, current) => {
    at.path = path;
    const out = await html(<SellerPanelLayout>{await page()}</SellerPanelLayout>);
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(out.match(/<main[\s>]/g)).toHaveLength(1);
    expect(out).toMatch(/<div class="portal p-shell" data-area="seller"/);
    const links = [...out.matchAll(/<a\b[^>]*class="p-item"[^>]*>/g)].filter((m) => m[0].includes('aria-current="page"')).map((m) => /href="([^"]+)"/.exec(m[0])?.[1]);
    // once in the menu, and once more in the phone's bottom bar for its four pages
    expect([...new Set(links)]).toEqual([current]);
    expect(soft(out)).toEqual([]);
    expect(oldCards(out)).toEqual([]);
  });

  it.each(PAGES.filter(([path]) => path !== '/seller'))('%s, suspended: still one h1 and new cards', async (path, page) => {
    seller.status = 'SUSPENDED';
    at.path = path;
    const out = await html(<SellerPanelLayout>{await page()}</SellerPanelLayout>);
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(soft(out)).toEqual([]);
    expect(oldCards(out)).toEqual([]);
  });
});

const AUTH: [string, () => Promise<ReactNode> | ReactNode][] = [
  ['sign in', () => Login({ searchParams: none() })],
  ['welcome, no link', () => Welcome({ searchParams: none() })],
  ['welcome, a link', () => Welcome({ searchParams: params({ token_hash: 'a'.repeat(40), type: 'recovery' }) })],
  ['welcome, a bad link', () => Welcome({ searchParams: params({ token_hash: 'x' }) })],
  ['the password step', () => Welcome({ searchParams: params({ step: 'password' }) })],
  ['privacy', () => Privacy()],
];

describe('seller sign-in pages in the new look', () => {
  it.each(AUTH)('%s: one h1, its area named, full page loads, new cards', async (_name, page) => {
    at.path = '/seller/welcome';
    const out = await html(<SellerAuthLayout>{await page()}</SellerAuthLayout>);
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(out).toMatch(/<div class="portal" data-area="seller"/);
    expect(soft(out)).toEqual([]);
    expect(oldCards(out)).toEqual([]);
  });
});

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const SELLER_FILES = files('src/components/seller').concat(files('src/app/seller'));

describe('seller files', () => {
  it.each(SELLER_FILES)('%s: no colour of its own, no router.push, no next/link', (file) => {
    let source = readFileSync(file, 'utf8').replaceAll('#141414', '');
    expect(source.match(/bg-white|text-black|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}(?![\w-])|(?<![\w-])text-(success|danger|warning|heat)(?![\w-])/g)).toBeNull();
    expect(source).not.toContain('router.push');
    // The one place: Pager is soft unless told otherwise (seller-enquiries.test.tsx), and every seller page tells it.
    if (file.endsWith('listings-view.tsx')) {
      expect(source.match(/<Link\b/g)).toBeNull();
      expect(source).toContain("const Anchor = fullLoad ? 'a' : Link;");
      source = source.replace("import Link from 'next/link';", '');
    }
    expect(source).not.toMatch(/next\/link|ButtonLink/);
  });

  it('the privacy notice opens in a new tab from both forms, so what was typed stays', () => {
    const links = readFileSync('src/components/seller/seller-forms.tsx', 'utf8').match(/<a href=\{SELLER_PRIVACY_PATH\}[^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const l of links) {
      expect(l).toContain('target="_blank" rel="noopener noreferrer"');
      expect(l).toContain('(opens in a new tab)');
    }
  });

  it('labels stand on solid ground with their icon, page links are ink, and columns follow the card', () => {
    const views = readFileSync('src/components/seller/listings-view.tsx', 'utf8');
    const card = readFileSync('src/components/seller/enquiry-card.tsx', 'utf8');
    expect(views).toMatch(/pageLinkStyles = '[^']*p-link-page/);
    for (const source of [views, card]) {
      for (const label of source.match(/'[^'\n]*bg-(?:cool|heat)\/1\d[^'\n]*'|"[^"\n]*bg-(?:cool|heat)\/1\d[^"\n]*"/g) ?? []) expect(label).toContain('[.portal_&]:bg-(--card-solid)');
    }
    expect(views).toMatch(/<CircleCheck\b/);
    expect(views).toMatch(/<Clock\b/);
    expect(card).toMatch(/<Clock\b/);
    expect(card).toContain('@2xl:grid-cols');
    expect(card).not.toMatch(/(?<![\w@])(?:sm|md|lg|xl):grid-cols/);
  });

  it.each(SELLER_FILES)('%s: no old glass card', (file) => {
    expect(readFileSync(file, 'utf8').match(/className="(?:[^"]* )?glass(?:-strong)?(?: [^"]*)?"/g)).toBeNull();
  });

  it('every pager on a seller page asks for full page loads', () => {
    const pagers = SELLER_FILES.flatMap((f) => readFileSync(f, 'utf8').match(/<Pager\b.*\/>/g) ?? []);
    expect(pagers.length).toBeGreaterThan(3);
    for (const p of pagers) expect(p).toContain('fullLoad');
  });

  it('second buttons and tabs get the look of the area (portal.css), and the narrow column is gone', () => {
    const css = readFileSync('src/app/portal.css', 'utf8');
    expect(css).toContain(".portal[data-area='seller'] a.glass,");
    expect(css).toContain(".portal[data-area='seller'] button.glass {");
    expect(css).toContain(".portal[data-area='seller'] button.glass:hover:not(:disabled)");
    expect(css).not.toContain('max-width: 42rem');
  });
});
