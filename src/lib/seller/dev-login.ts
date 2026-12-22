/**
 * Test sign-in for the seller area on a PC running the mock PYS (dev/mock-pys.mjs), like the admin one
 * (lib/admin/dev-login.ts). There is no button: a developer sets the cookie by hand to one of the fixed
 * tokens below, which only the mock accepts (real PYS rejects them). It counts only when devLoginEnabled():
 * outside production AND with this site talking to a PYS on this computer, so it can never work on the live site.
 */
export const SELLER_DEV_COOKIE = 'ess-seller-dev';
const SELLER_DEV_TOKENS = ['dev-seller-token', 'dev-seller-suspended', 'dev-seller-pending', 'dev-seller-first'] as const;

export function isSellerDevToken(value: string | undefined): value is (typeof SELLER_DEV_TOKENS)[number] {
  return (SELLER_DEV_TOKENS as readonly string[]).includes(value ?? '');
}
