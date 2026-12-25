/**
 * Who may open which /seller page (used by the proxy before any seller page renders).
 * Pure: no cookies or network here, so the rules are easy to test.
 */

export const SELLER_SIGN_OUT_PATH = '/seller/sign-out';
export const SELLER_LOGIN_PATH = '/seller/login';
export const SELLER_WELCOME_PATH = '/seller/welcome';
export const SELLER_PRIVACY_PATH = '/seller/privacy';
/** Where a seller user who still has to choose a first password is sent. */
export const SELLER_PASSWORD_STEP = '/seller/welcome?step=password';
/** Where a seller goes after saving the first password (saving ends the session on purpose): sign in, with the fixed notice. */
export const SELLER_PASSWORD_SAVED_LOGIN = `${SELLER_LOGIN_PATH}?notice=password-saved`;

/** Pages anyone can open: signing in, the invite link / first password page, signing out and the seller privacy notice. */
const OPEN_PAGES = [SELLER_LOGIN_PATH, SELLER_WELCOME_PATH, SELLER_SIGN_OUT_PATH, SELLER_PRIVACY_PATH];

export function isSellerPath(pathname: string): boolean {
  return pathname === '/seller' || pathname.startsWith('/seller/');
}

export function isOpenSellerPage(pathname: string): boolean {
  return OPEN_PAGES.includes(pathname);
}

/**
 * A "go here after signing in" address, only if it is a /seller page on this site. Anything else
 * (another site, a public page, "//host", an open page such as sign-in, a dot-segment such as
 * "/seller/../admin", plain or percent-encoded) is dropped.
 */
export function safeSellerNext(next: unknown): string | null {
  if (typeof next !== 'string' || !isSellerPath(next) || next.includes('\\') || next.startsWith('//')) return null;
  if (next.includes('..') || /%2e|%2f|%5c/i.test(next)) return null;
  if (OPEN_PAGES.includes(next.split('?')[0])) return null;
  return next;
}

/**
 * Whether the proxy may skip the Supabase session refresh for this request. Only where no session is needed AND the
 * address may hold the invite token: sign-in, sign-out, and the invite link page while it carries token_hash (the token
 * is then seen by the page alone). Every other /seller request, including /seller/welcome?step=password, refreshes the
 * session in the proxy, where the new cookies can be saved (a server component cannot save them).
 */
export function skipsSessionRefresh(pathname: string, hasTokenHash: boolean): boolean {
  if (pathname === SELLER_LOGIN_PATH || pathname === SELLER_SIGN_OUT_PATH) return true;
  return pathname === SELLER_WELCOME_PATH && hasTokenHash;
}

export function sellerGate(pathname: string, hasSession: boolean): { redirect: string } | null {
  if (!isSellerPath(pathname) || isOpenSellerPage(pathname)) return null;
  if (hasSession) return null;
  const next = safeSellerNext(pathname);
  return { redirect: next ? `${SELLER_LOGIN_PATH}?${new URLSearchParams({ next })}` : SELLER_LOGIN_PATH };
}

/** Headers on every /seller answer: never stored, never leaks the address (invite link) as a referrer, never indexed. */
export const SELLER_RESPONSE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};
