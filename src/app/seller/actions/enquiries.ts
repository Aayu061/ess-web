'use server';

import { unstable_rethrow } from 'next/navigation';
import { ENQUIRY_MESSAGES, NOTE_MAX } from '@/lib/admin/enquiries';
import { PRICE_MESSAGES, parseRupees, priceError } from '@/lib/admin/money';
import { PysError } from '@/lib/pys/client';
import { SELLER_CLOSE_REASONS, SELLER_ENQUIRY_TEXT, SELLER_NOTE_BLOCKED } from '@/lib/seller/enquiries';
import { SELLER_LISTING_TEXT } from '@/lib/seller/listings';
import { NOT_AVAILABLE, enquiryConflictText } from '@/lib/seller/messages';
import {
  SellerAuthError,
  SellerDisabledError,
  SellerForbiddenError,
  SellerValidationError,
  sellerRequest,
} from '@/lib/seller/pys-seller';

/**
 * The seller's price and close on an enquiry line (S14 R2.3). The input is checked again here; the seller comes from the
 * session only. Every PYS refusal becomes a fixed sentence, and nothing is logged (no console): an enquiry holds a
 * customer's details.
 */

export interface SellerEnquiryState {
  ok?: true;
  /** The same price and note were already sent: nothing changed, no email. */
  unchanged?: true;
  error?: string;
  fields?: { total?: string; note?: string };
  /** 409: `error` is a fixed sentence; the screen offers Reload. */
  conflict?: true;
  notFound?: true;
  /** The session ended: the screen sends the person to sign in again. */
  authError?: true;
  /** The first password is not set yet: the screen sends the person to the password step. */
  passwordStep?: true;
  /** The seller is not active: no customer details, no changes. */
  readOnly?: true;
}

/** A line id that stays inside its own part of the path. */
const linePath = (id: unknown): string | null => (typeof id === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(id) ? `/enquiries/${id}` : null);
const goneState = (): SellerEnquiryState => ({ notFound: true, error: SELLER_ENQUIRY_TEXT.gone });
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** PYS's 422 per field, as our own sentences: its text is shown only when it is one we already have. */
function invalid(fields: Record<string, string>): SellerEnquiryState {
  if (fields.reason) return { error: SELLER_ENQUIRY_TEXT.chooseReason };
  const out: NonNullable<SellerEnquiryState['fields']> = {};
  if (fields.total) out.total = PRICE_MESSAGES.invalid;
  if (fields.note) {
    const known = [SELLER_ENQUIRY_TEXT.noteBlocked, SELLER_ENQUIRY_TEXT.noteForEss].find((s) => s === fields.note);
    out.note = known ?? SELLER_ENQUIRY_TEXT.noteTooLong;
  }
  return out.total || out.note ? { fields: out } : { error: SELLER_ENQUIRY_TEXT.checkDetails };
}

/** A PYS refusal as the fixed answer the screen shows. */
function failure(err: unknown): SellerEnquiryState {
  unstable_rethrow(err);
  if (err instanceof SellerAuthError) return { authError: true, error: SELLER_LISTING_TEXT.signIn };
  if (err instanceof SellerDisabledError) return { error: NOT_AVAILABLE };
  if (err instanceof SellerForbiddenError) {
    if (err.code === 'PASSWORD_CHANGE_REQUIRED') return { passwordStep: true, error: SELLER_LISTING_TEXT.passwordFirst };
    if (err.account) return { readOnly: true, error: err.account };
    return { error: SELLER_LISTING_TEXT.noAccess };
  }
  if (err instanceof SellerValidationError) return invalid(err.fields);
  if (err instanceof PysError) {
    if (err.status === 404) return goneState();
    if (err.status === 409) return { conflict: true, error: enquiryConflictText(err.message) };
  }
  return { error: ENQUIRY_MESSAGES.unreachable };
}

/**
 * "Send price": `total` (per AC, GST included) and `note` (emailed to the customer) from the card's form.
 * `expectedQuotedAt` is the price time the card was loaded with (null: no price yet), sent back unchanged.
 */
export async function sendSellerPrice(
  lineId: string,
  expectedQuotedAt: string | null,
  _prev: SellerEnquiryState,
  fd: FormData,
): Promise<SellerEnquiryState> {
  const path = linePath(lineId);
  if (!path) return goneState();
  if (expectedQuotedAt !== null && (typeof expectedQuotedAt !== 'string' || expectedQuotedAt === '')) {
    return { conflict: true, error: SELLER_ENQUIRY_TEXT.changed };
  }

  const typed = fd.get('total');
  const total = typeof typed === 'string' ? parseRupees(typed) : null;
  const note = text(fd.get('note'));
  const fields: NonNullable<SellerEnquiryState['fields']> = {};
  if (total === null) fields.total = priceError(typeof typed === 'string' ? typed : '') ?? PRICE_MESSAGES.invalid;
  if (note.length > NOTE_MAX) fields.note = SELLER_ENQUIRY_TEXT.noteTooLong;
  else if (SELLER_NOTE_BLOCKED.test(note)) fields.note = SELLER_ENQUIRY_TEXT.noteBlocked;
  if (fields.total || fields.note) return { fields };

  try {
    const answer = await sellerRequest<{ emailed?: unknown } | null>('POST', `${path}/quote`, { total, note: note || null, expectedQuotedAt });
    return answer?.emailed === false ? { ok: true, unchanged: true } : { ok: true };
  } catch (err) {
    return failure(err);
  }
}

/** "Sold", or "Not taken" with a reason ("Other" needs a note for ESS). Sold sends nothing else. */
export async function closeSellerEnquiry(
  lineId: string,
  result: 'SOLD' | 'NOT_TAKEN',
  extra: { reason?: string; note?: string },
): Promise<SellerEnquiryState> {
  const path = linePath(lineId);
  if (!path) return goneState();
  if (result !== 'SOLD' && result !== 'NOT_TAKEN') return { error: SELLER_ENQUIRY_TEXT.chooseResult };
  const body: { result: string; reason?: string; note?: string } = { result };
  if (result === 'NOT_TAKEN') {
    const reason = SELLER_CLOSE_REASONS.find((r) => r.value === extra?.reason)?.value;
    if (!reason) return { error: SELLER_ENQUIRY_TEXT.chooseReason };
    const note = text(extra.note);
    if (note.length > NOTE_MAX) return { fields: { note: SELLER_ENQUIRY_TEXT.noteTooLong } };
    if (reason === 'OTHER' && !note) return { fields: { note: SELLER_ENQUIRY_TEXT.noteForEss } };
    body.reason = reason;
    if (note) body.note = note;
  }
  try {
    await sellerRequest('POST', `${path}/close`, body);
    return { ok: true };
  } catch (err) {
    return failure(err);
  }
}
