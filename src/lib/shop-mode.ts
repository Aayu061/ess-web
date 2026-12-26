/**
 * The one switch for the AC shop (S14 release 0, Task 6).
 *
 * false: the AC marketplace is closed. /shop lists the AC models ESS can get, each with "Ask for a price"
 * (src/lib/ac-models.ts), AC product pages and the AC enquiry list redirect to /shop (next.config.ts, and again in the
 * pages), the home page points to the list, the header says "New ACs" and hides the AC enquiry pill, and no product is
 * read for the sitemap or the known-pages list. Nothing about any marketplace product (name, price, seller, photo, id)
 * reaches a visitor.
 *
 * true: the shop as before (release 1 turns it back on with approved sellers' products).
 *
 * Kept in code, not in an environment variable, so the switch only changes through a reviewed commit and the
 * redirects in next.config.ts always agree with the pages.
 */
export const SHOP_OPEN: boolean = false;

/**
 * The public "Sell on ESS" page (/sell, the dealer interest form). Off (owner, 27 Dec 2026): ESS sells the ACs itself
 * and the seller area is paused. The page, form and request kind stay; nothing links to them while this is false.
 */
export const SELL_PAGE_OPEN: boolean = false;

/** While the page is off /sell goes to the contact form, for now only (307). `from=sell` lets the proxy drop any query. */
export const SELL_CLOSED_REDIRECTS = [{ source: '/sell', destination: '/contact?from=sell', permanent: false }] as const;

/**
 * Next passes a visitor's query on through a redirect, so /sell?anything arrives as /contact?anything&from=sell: this
 * gives the clean /contact (Next's own _rsc is kept). Used by src/proxy.ts; null when there is nothing to clean.
 */
export function closedSellRedirect(url: URL): URL | null {
  if (SELL_PAGE_OPEN || url.pathname !== '/contact' || url.searchParams.get('from') !== 'sell') return null;
  const clean = new URL('/contact', url);
  const rsc = url.searchParams.get('_rsc');
  if (rsc !== null) clean.searchParams.set('_rsc', rsc);
  return clean;
}

/** Header label for the shop link. */
export const SHOP_NAV_LABEL = SHOP_OPEN ? 'Shop ACs' : 'New ACs';

/** Temporary redirects while the shop is closed (302/307, never cached as permanent). */
export const SHOP_CLOSED_REDIRECTS = [
  { source: '/shop/:id', destination: '/shop', permanent: false },
  { source: '/enquiry', destination: '/shop', permanent: false },
] as const;

/** Contact form prefill for a new AC question (/contact?topic=new-ac, with &model=<id> from the model list). */
export const NEW_AC_TOPIC = 'new-ac';
export const NEW_AC_SUBJECT = 'New AC Enquiry';
export const NEW_AC_CONTACT_PATH = `/contact?topic=${NEW_AC_TOPIC}`;
/** #msg is the "Send us a message" heading: on a phone the form is two screens down the page. */
export const NEW_AC_CONTACT_HREF = `${NEW_AC_CONTACT_PATH}#msg`;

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
