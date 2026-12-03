/**
 * The one switch for the AC shop (S14 release 0, Task 6).
 *
 * false: the AC marketplace is "coming soon". /shop shows the coming-soon page, AC product pages and the AC enquiry
 * list redirect to /shop (next.config.ts, and again in the pages), the home page shows the marketplace teaser, the
 * header says "AC Marketplace · Soon" and hides the AC enquiry pill, and no product is read for the sitemap or the
 * known-pages list. Nothing about any product (name, price, seller, photo, id) reaches a visitor.
 *
 * true: the shop as before (release 1 turns it back on with approved sellers' products).
 *
 * Kept in code, not in an environment variable, so the switch only changes through a reviewed commit and the
 * redirects in next.config.ts always agree with the pages.
 */
export const SHOP_OPEN: boolean = false;

/** Header label for the shop link. */
export const SHOP_NAV_LABEL = SHOP_OPEN ? 'Shop ACs' : 'AC Marketplace';

/** Temporary redirects while the shop is closed (302/307, never cached as permanent). */
export const SHOP_CLOSED_REDIRECTS = [
  { source: '/shop/:id', destination: '/shop', permanent: false },
  { source: '/enquiry', destination: '/shop', permanent: false },
] as const;

/** Contact form prefill for "Ask us about a new AC" (/contact?topic=new-ac). */
export const NEW_AC_TOPIC = 'new-ac';
export const NEW_AC_SUBJECT = 'New AC Enquiry';

/**
 * While the AC shop is closed (SHOP_OPEN above), /shop is only ever served at its clean address. The old
 * product and enquiry addresses redirect here with their query (next.config.ts), e.g. /enquiry?product=<id>; without
 * this, Next would keep that query in the cached /shop page and show it to the next visitor. Next's own _rsc
 * parameter (in-app navigation) is kept. Used by src/proxy.ts. Returns
 * null when there is nothing to clean.
 */
export function closedShopRedirect(url: URL): URL | null {
  if (SHOP_OPEN || url.pathname !== '/shop') return null;
  const visitorKeys = [...url.searchParams.keys()].filter((k) => k !== '_rsc');
  if (visitorKeys.length === 0) return null;
  const clean = new URL('/shop', url);
  const rsc = url.searchParams.get('_rsc');
  if (rsc !== null) clean.searchParams.set('_rsc', rsc);
  return clean;
}
