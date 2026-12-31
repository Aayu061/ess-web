import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/* The new look on the admin pages (plan 2026-12-26, Task 10): each page sits in the menu with one heading, and no
 * admin file fixes a colour that only suits one of day or night. */

const UUID = '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11';
const at = { path: '/admin' };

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
vi.mock('next/cache', () => ({ updateTag: vi.fn(), revalidatePath: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn() }));

const seller = {
  id: UUID,
  code: 'ACME',
  name: 'Acme Cooling',
  legalName: 'Acme Cooling LLP',
  status: 'ACTIVE',
  isFirstParty: false,
  grievanceOfficer: {},
  productCounts: { live: 1, pending: 0 },
  verification: null,
};
const product = { id: 'p1', name: 'Daikin 1.5 Ton', category: 'residential', brand: 'Daikin', keyFeatures: [], isPublished: true, isCustomQuote: true, price: null, mrp: null, stock: 1, pendingRevision: null };
const revision = {
  id: UUID,
  productId: 'p1',
  kind: 'NEW',
  status: 'PENDING_REVIEW',
  payload: { name: 'Daikin 1.5 Ton' },
  live: null,
  sellerId: UUID,
  sellerName: 'Acme Cooling',
  createdByName: 'Asha',
  updatedAt: '2026-12-29T04:00:00Z',
  createdAt: '2026-12-29T04:00:00Z',
  closedByEss: false,
  authorKind: 'ESS',
};
/** By the start of the PYS path; anything else is an empty set of every list. */
const empty = { enquiries: [], items: [], sellers: [seller], products: [product], revisions: [], areas: [], users: [], services: [], plans: [], amcPlans: [], models: [], blocks: [], requests: [], total: 0, page: 1, pageSize: 20 };
const answer = (path: string): unknown => {
  if (path.startsWith(`/sellers/${UUID}/users`)) return { users: [] };
  if (path === `/sellers/${UUID}`) return seller;
  if (path === `/listings/${UUID}`) return revision;
  if (path.startsWith('/content/')) return { key: path.slice(9), draft: null, published: null, draftVersion: 0, publishedVersion: 0, hasUnpublishedChanges: false };
  return empty;
};
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: async (_method: string, path: string) => answer(path),
  getMe: async () => ({ roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Asha', email: null }),
}));

import { PortalShell } from '@/components/shell/portal-shell';
import { adminMenu } from '@/lib/shell/menu';
import AcModels from '@/app/admin/(panel)/ac-models/page';
import Areas from '@/app/admin/(panel)/areas/page';
import Content from '@/app/admin/(panel)/content/page';
import ContentEdit from '@/app/admin/(panel)/content/[key]/page';
import Display from '@/app/admin/(panel)/display/page';
import Enquiries from '@/app/admin/(panel)/enquiries/page';
import Listings from '@/app/admin/(panel)/listings/page';
import Listing from '@/app/admin/(panel)/listings/[id]/page';
import NoAccessPage from '@/app/admin/(panel)/no-access/page';
import NotFoundPage from '@/app/admin/(panel)/not-found';
import Overview from '@/app/admin/(panel)/page';
import PriceCalculator from '@/app/admin/(panel)/price-calculator/page';
import Prices from '@/app/admin/(panel)/prices/page';
import Products from '@/app/admin/(panel)/products/page';
import ProductNew from '@/app/admin/(panel)/products/new/page';
import ProductEdit from '@/app/admin/(panel)/products/[id]/page';
import ProductHistory from '@/app/admin/(panel)/products/[id]/history/page';
import Requests from '@/app/admin/(panel)/requests/page';
import Sellers from '@/app/admin/(panel)/sellers/page';
import SellerChanges from '@/app/admin/(panel)/sellers/changes/page';
import SellerNew from '@/app/admin/(panel)/sellers/new/page';
import Seller from '@/app/admin/(panel)/sellers/[id]/page';
import Users from '@/app/admin/(panel)/users/page';

const params = <T,>(value: T) => Promise.resolve(value);
const none = () => params({});

/* address, page, the menu item that is current (none for the two pages that are not in the menu) */
const PAGES: [string, () => ReactNode, string | null][] = [
  ['/admin', () => <Overview />, '/admin'],
  ['/admin/enquiries', () => <Enquiries searchParams={none()} />, '/admin/enquiries'],
  ['/admin/requests', () => <Requests searchParams={none()} />, '/admin/requests'],
  ['/admin/price-calculator', () => <PriceCalculator />, '/admin/price-calculator'],
  ['/admin/products', () => <Products searchParams={none()} />, '/admin/products'],
  ['/admin/products/new', () => <ProductNew />, '/admin/products'],
  ['/admin/products/p1', () => <ProductEdit params={params({ id: 'p1' })} />, '/admin/products'],
  ['/admin/products/p1/history', () => <ProductHistory params={params({ id: 'p1' })} />, '/admin/products'],
  ['/admin/listings', () => <Listings searchParams={none()} />, '/admin/listings'],
  [`/admin/listings/${UUID}`, () => <Listing params={params({ id: UUID })} searchParams={none()} />, '/admin/listings'],
  ['/admin/prices', () => <Prices />, '/admin/prices'],
  ['/admin/ac-models', () => <AcModels />, '/admin/ac-models'],
  ['/admin/sellers', () => <Sellers />, '/admin/sellers'],
  ['/admin/sellers/new', () => <SellerNew searchParams={none()} />, '/admin/sellers'],
  [`/admin/sellers/${UUID}`, () => <Seller params={params({ id: UUID })} searchParams={none()} />, '/admin/sellers'],
  ['/admin/sellers/changes', () => <SellerChanges searchParams={none()} />, '/admin/sellers'],
  ['/admin/content', () => <Content />, '/admin/content'],
  ['/admin/content/home.hero', () => <ContentEdit params={params({ key: 'home.hero' })} />, '/admin/content'],
  ['/admin/display', () => <Display />, '/admin/display'],
  ['/admin/areas', () => <Areas />, '/admin/areas'],
  ['/admin/users', () => <Users />, '/admin/users'],
  ['/admin/no-access', () => <NoAccessPage />, null],
  ['/admin/nothing-here', () => <NotFoundPage />, null],
];

async function html(node: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(
    <PortalShell area="admin" title="ESS office" groups={adminMenu(['ESS_ADMIN'])} signOut={null}>
      {node}
    </PortalShell>,
  );
  await stream.allReady;
  return await new Response(stream).text();
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('admin pages in the new look', () => {
  it.each(PAGES)('%s: one h1 and the menu item current', async (path, page, current) => {
    at.path = path;
    const out = await html(page());
    expect(out.match(/<h1[\s>]/g)).toHaveLength(1);
    const links = [...out.matchAll(/<a\b[^>]*class="p-item"[^>]*>/g)].filter((m) => m[0].includes('aria-current="page"')).map((m) => /href="([^"]+)"/.exec(m[0])?.[1]);
    expect(links).toEqual(current === null ? [] : [current]);
  });
});

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

describe('admin files fix no colour of their own', () => {
  it.each(files('src/components/admin').concat(files('src/app/admin')))('%s', (file) => {
    // #141414 is the dark text on the yellow buttons.
    const source = readFileSync(file, 'utf8').replaceAll('#141414', '');
    expect(source.match(/bg-white|text-black|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}(?![\w-])|(?<![\w-])text-(success|danger|warning|heat)(?![\w-])/g)).toBeNull();
  });
});

describe('admin rules the pages lean on', () => {
  // The second buttons and tabs get their look from this attribute (portal.css).
  it.each(['src/app/admin/(auth)/layout.tsx', 'src/components/admin/admin-panel.tsx'])('%s: every wrapper names its area', (file) => {
    const wrappers = readFileSync(file, 'utf8').match(/<div className="portal"[^>]*>/g) ?? [];
    expect(wrappers.length).toBeGreaterThan(0);
    for (const w of wrappers) expect(w).toContain('data-area="admin"');
  });
  it('the menu shell names its area', async () => {
    at.path = '/admin';
    expect(await html(<h1>Overview</h1>)).toMatch(/<div class="portal p-shell" data-area="admin"/);
  });
  it('links straight on the background are ink, not coloured', () => {
    const source = readFileSync('src/components/admin/change-requests-view.tsx', 'utf8');
    expect(source).toContain('p-link-page');
    expect(source).not.toContain('text-cool');
  });
});
