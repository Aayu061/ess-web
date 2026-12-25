/** Fixed seller-facing texts and the password / link rules shared by the actions, pages and tests. */

export const LINK_PROBLEM = 'This link has already been used or has expired. Ask ESS to send a new one.';
export const NOT_SET_UP = "Sign-in isn't set up yet. Please ask the person who looks after the website.";
export const NOT_AVAILABLE = 'The seller area is not available yet.';
export const PASSWORD_ALREADY_SET = 'Your password is already set.';
export const SELLER_SUSPENDED = 'Your seller account is suspended.';
export const SELLER_NOT_ACTIVE = 'Your seller account is not active.';
/** What a suspended seller is told on the enquiry routes (S14 R2.3). */
export const SELLER_SUSPENDED_DETAILS = 'Your seller account is suspended. Customer details are not available.';
export const PASSWORD_TOO_MANY_BYTES = 'This password is too long. Some characters count as more than one.';
export const PASSWORD_SAVED = 'Your password is saved. Please sign in.';

/**
 * Notices the sign-in page can show, by a fixed flag in its address (?notice=<flag>). Only a flag listed here shows
 * anything, and only its own fixed sentence: the address never carries the text, so it cannot be made to say something else.
 */
const SIGN_IN_NOTICES = { 'password-saved': PASSWORD_SAVED } as const;
export type SignInNotice = keyof typeof SIGN_IN_NOTICES;
export const PASSWORD_SAVED_NOTICE: SignInNotice = 'password-saved';

export function signInNoticeText(flag: unknown): string | null {
  return typeof flag === 'string' && Object.hasOwn(SIGN_IN_NOTICES, flag) ? SIGN_IN_NOTICES[flag as SignInNotice] : null;
}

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

/* ------------------------------------------------------------- S14 R2.2: listings and stock */

export const TAKEN_DOWN_BY_ESS = 'ESS took this product down. Contact ESS.';
export const ESS_DRAFT = 'ESS is preparing a change to this listing.';
const LISTING_CHANGED = 'This listing changed. Reload it and try again.';

export const ENQUIRY_CHANGED = 'This enquiry changed. Reload it and try again.';
/** PYS's fixed enquiry 409 sentences a seller can meet (S14 R2.3). */
const ENQUIRY_CONFLICTS = [
  'This enquiry changed, reload it.',
  'You changed this price 3 times today. Try again tomorrow or call ESS.',
  'This enquiry is not approved yet or is already closed.',
];

/** PYS's own fixed 409 sentences a seller may see as they are. Any other conflict text is replaced by LISTING_CHANGED. */
const KNOWN_CONFLICTS = new Set([
  ESS_DRAFT,
  LISTING_CHANGED,
  'This product already has an open draft',
  'Only a draft can be edited. Withdraw this listing to change it.',
  'Only a draft can be sent for review',
  'This listing can no longer be withdrawn',
  'The live product no longer exists',
  'This seller is not active',
  'The product was changed by someone else. Reload and try again.',
  'The listing was being changed at the same time. Please try again.',
  ...ENQUIRY_CONFLICTS,
  // S14 R2.4: change requests
  'You already have a request waiting for ESS.',
]);

/** The words for a 409 from the seller API: TAKEN_DOWN_BY_ESS by its code, PYS's known sentences as they are. */
export function conflictText(code: string, message: unknown): string {
  if (code === 'TAKEN_DOWN_BY_ESS') return TAKEN_DOWN_BY_ESS;
  return typeof message === 'string' && KNOWN_CONFLICTS.has(message.trim()) ? message.trim() : LISTING_CHANGED;
}

/**
 * The words for a 409 on an enquiry. The text has already passed conflictText, which turns an unknown one into the
 * listing sentence: anything that is not an enquiry sentence becomes ENQUIRY_CHANGED.
 */
export function enquiryConflictText(message: string): string {
  return ENQUIRY_CONFLICTS.includes(message) ? message : ENQUIRY_CHANGED;
}

/** One of the fixed sentences for a seller that is not active, or null (any other text is dropped). */
export function accountText(message: unknown): string | null {
  return message === SELLER_SUSPENDED || message === SELLER_SUSPENDED_DETAILS || message === SELLER_NOT_ACTIVE ? message : null;
}
