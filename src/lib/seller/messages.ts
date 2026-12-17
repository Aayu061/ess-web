/** Fixed seller-facing texts and the password / link rules shared by the actions, pages and tests. */

export const LINK_PROBLEM = 'This link has already been used or has expired. Ask ESS to send a new one.';
export const NOT_SET_UP = "Sign-in isn't set up yet. Please ask the person who looks after the website.";
export const NOT_AVAILABLE = 'The seller area is not available yet.';
export const PASSWORD_ALREADY_SET = 'Your password is already set.';
export const SELLER_SUSPENDED = 'Your seller account is suspended.';
export const SELLER_NOT_ACTIVE = 'Your seller account is not active.';
export const PASSWORD_TOO_MANY_BYTES = 'This password is too long. Some characters count as more than one.';

/** What Supabase's recovery token hash looks like; anything else is never sent to Supabase. */
export const TOKEN_HASH_PATTERN = /^[a-f0-9]{20,128}$/;

/**
 * The same rules PYS applies to POST /seller/password: 10 to 72 characters, at most 72 bytes (the limit of the password
 * store counts bytes, and some characters take 2 to 4), not one character repeated.
 */
export function passwordProblem(password: string): string | null {
  const chars = [...password];
  if (chars.length < 10) return 'Use at least 10 characters for your password.';
  if (chars.length > 72) return 'Use at most 72 characters for your password.';
  if (new TextEncoder().encode(password).length > 72) return PASSWORD_TOO_MANY_BYTES;
  if (new Set(chars).size === 1) return 'Choose a password that is not one character repeated.';
  return null;
}
