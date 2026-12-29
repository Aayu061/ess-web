import type { MetadataRoute } from 'next';
import { getCatalog, getProducts } from '@/lib/data';
import { serverEnv } from '@/lib/env';
import { serviceSlug } from '@/lib/services';
import { SELL_PAGE_OPEN, SHOP_OPEN } from '@/lib/shop-mode';

const STATIC = ['/', '/services', '/amc', '/shop', '/track', '/contact', ...(SELL_PAGE_OPEN ? ['/sell'] : []), '/legal/privacy', '/legal/terms'];

/**
 * Every public page; service and AC pages come from the live catalog (static pages only if PYS is down). While the AC
 * shop is closed (src/lib/shop-mode.ts) no product is read and no AC page is listed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = serverEnv().SITE_URL;
  const [catalog, products] = await Promise.all([getCatalog().catch(() => null), SHOP_OPEN ? getProducts().catch(() => []) : Promise.resolve([])]);
  const services = (catalog?.services ?? []).filter((s) => s.isPublic && s.isActive).map((s) => `/services/${serviceSlug(s.code)}`);
  const acs = products.map((p) => `/shop/${encodeURIComponent(p.id)}`);
  return [...STATIC, ...services, ...acs].map((path) => ({ url: `${site}${path === '/' ? '' : path}` }));
}
