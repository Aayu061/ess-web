'use server';

import { revalidatePath } from 'next/cache';
import { CLOSE_REASONS, ENQUIRY_MESSAGES, NOTE_MAX } from '@/lib/admin/enquiries';
import { PRICE_MESSAGES, parseRupees, priceError } from '@/lib/admin/money';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';

/**
 * AC enquiries: the seller (ESS) sends a price per AC, GST included, then marks the line sold or
 * not taken. PYS checks the person's role and the line's status itself; these actions check the
 * input again (never trusting the browser) and turn PYS answers into plain words.
 *
 * R7: an ended session or missing access is returned as a flag ({ authError } / { forbidden }) for
 * the screen to act on; these actions never redirect.
 */

export interface EnquiryActionState {
  ok?: true;
  error?: string;
  fields?: { total?: string; note?: string };
  authError?: true;
  forbidden?: true;
  /** The line changed in PYS in the meantime (or is gone): the list is refreshed. */
  conflict?: true;
  /** S08: the price and note were the same as already sent; nothing changed, no email. */
  unchanged?: true;
  /** Hand-over: the seller had already been told. */
  alreadySent?: true;
  /** getHandoverText: the copy text, exactly as PYS wrote it. */
  text?: string;
}

const PAGE = '/admin/enquiries';

/** enquiryLineParamSchema: 1–100 characters after trimming. */
function linePath(lineId: unknown): string | null {
  if (typeof lineId !== 'string') return null;
  const id = lineId.trim();
  return id.length >= 1 && id.length <= 100 ? `/enquiries/${encodeURIComponent(id)}` : null;
}

type Answer = { emailed?: unknown; alreadySent?: unknown; text?: unknown } | null;

async function callPys(path: string, body: unknown, method: 'GET' | 'POST' = 'POST'): Promise<EnquiryActionState> {
  let answer: Answer = null;
  try {
    answer = await adminRequest<Answer>(method, path, body);
  } catch (err) {
    if (err instanceof AdminAuthError) return { authError: true };
    if (err instanceof AdminForbiddenError) return { forbidden: true };
    if (err instanceof AdminValidationError) {
      const fields: EnquiryActionState['fields'] = {};
      if (err.fields.total) fields.total = PRICE_MESSAGES.invalid;
      if (err.fields.note) fields.note = ENQUIRY_MESSAGES.noteTooLong;
      if (err.fields.reason) return { error: ENQUIRY_MESSAGES.chooseReason };
      return Object.keys(fields).length ? { fields } : { error: ENQUIRY_MESSAGES.checkFields };
    }
    if (err instanceof PysError && (err.status === 409 || err.status === 404)) {
      revalidatePath(PAGE);
      // A 409 carries PYS's own plain words ("This enquiry changed, reload it.", needs hand-over …).
      const said = err.status === 409 && typeof err.message === 'string' && err.message.trim() ? err.message.trim() : null;
      return { conflict: true, error: err.status === 409 ? (said ?? ENQUIRY_MESSAGES.alreadyUpdated) : ENQUIRY_MESSAGES.gone };
    }
    // Status and code only: PYS messages and the input can name a customer or a price.
    console.error('AC enquiry update in PYS failed', err instanceof PysError ? `${err.status} ${err.code}` : err instanceof Error ? err.name : 'unknown');
    return { error: ENQUIRY_MESSAGES.unreachable };
  }
  if (method === 'GET') return typeof answer?.text === 'string' ? { ok: true, text: answer.text } : { error: ENQUIRY_MESSAGES.unreachable };
  revalidatePath(PAGE);
  if (answer?.alreadySent === true) return { ok: true, alreadySent: true };
  return answer?.emailed === false ? { ok: true, unchanged: true } : { ok: true };
}

/**
 * "Send price": `total` (as typed) and `note` (shown to the customer) from the row's form. `expectedQuotedAt` is the
 * price time of the row as loaded (null: no price yet), so an old page cannot replace a newer price (409); undefined
 * (an older PYS) leaves it out.
 */
export async function sendPrice(lineId: string, _prev: EnquiryActionState, formData: FormData, expectedQuotedAt?: string | null): Promise<EnquiryActionState> {
  const path = linePath(lineId);
  if (!path) return { error: ENQUIRY_MESSAGES.gone };

  const typed = formData.get('total');
  const rawNote = formData.get('note');
  const total = typeof typed === 'string' ? parseRupees(typed) : null;
  const note = typeof rawNote === 'string' ? rawNote.trim() : '';

  const fields: EnquiryActionState['fields'] = {};
  if (total === null) fields.total = priceError(typeof typed === 'string' ? typed : '') ?? undefined;
  if (note.length > NOTE_MAX) fields.note = ENQUIRY_MESSAGES.noteTooLong;
  if (fields.total || fields.note) return { fields };

  const seen = expectedQuotedAt === undefined ? {} : { expectedQuotedAt };
  return callPys(`${path}/quote`, { total, note: note || null, ...seen });
}

/**
 * "Sold" → PYS FULFILLED; "Not taken" → PYS CANCELLED, which needs one of three reasons. SOLD never
 * sends a reason. The note (optional, up to 500 characters) stays on the line.
 */
export async function closeEnquiry(
  lineId: string,
  result: 'SOLD' | 'NOT_TAKEN',
  extra: { reason?: string; note?: string } = {},
): Promise<EnquiryActionState> {
  const path = linePath(lineId);
  if (!path) return { error: ENQUIRY_MESSAGES.gone };
  if (result !== 'SOLD' && result !== 'NOT_TAKEN') return { error: ENQUIRY_MESSAGES.chooseResult };
  const note = typeof extra.note === 'string' ? extra.note.trim() : '';
  if (note.length > NOTE_MAX) return { fields: { note: ENQUIRY_MESSAGES.noteTooLong } };
  const body: { result: string; reason?: string; note?: string } = { result };
  if (result === 'NOT_TAKEN') {
    if (!CLOSE_REASONS.some((r) => r.value === extra.reason)) return { error: ENQUIRY_MESSAGES.chooseReason };
    body.reason = extra.reason;
  }
  if (note) body.note = note;
  return callPys(`${path}/close`, body);
}

/** "Mark as sent to the seller": PYS stamps this line and the same seller's other open lines of the request. */
export async function handoverAction(lineId: string): Promise<EnquiryActionState> {
  const path = linePath(lineId);
  if (!path) return { error: ENQUIRY_MESSAGES.gone };
  return callPys(`${path}/handover`, {});
}

/** "Copy details": the text to paste to the seller, exactly as PYS builds it (nothing is changed or stored here). */
export async function getHandoverText(lineId: string): Promise<EnquiryActionState> {
  const path = linePath(lineId);
  if (!path) return { error: ENQUIRY_MESSAGES.gone };
  return callPys(`${path}/handover-text`, undefined, 'GET');
}

/** The chase note: what was tried while the line is open (1–500 characters). */
export async function saveNote(lineId: string, rawNote: string): Promise<EnquiryActionState> {
  const path = linePath(lineId);
  if (!path) return { error: ENQUIRY_MESSAGES.gone };
  const note = typeof rawNote === 'string' ? rawNote.trim() : '';
  if (!note) return { fields: { note: ENQUIRY_MESSAGES.noteRequired } };
  if (note.length > NOTE_MAX) return { fields: { note: ENQUIRY_MESSAGES.noteTooLong } };
  return callPys(`${path}/note`, { note });
}

/**
 * "Remove customer details from the seller" (S14 R2.4), after a sale or "not taken": PYS hides the customer from that
 * seller's view for good and refuses any line that may not be hidden. Staff keep seeing the customer.
 */
export async function removeCustomerAction(lineId: string): Promise<EnquiryActionState> {
  const path = linePath(lineId);
  if (!path) return { error: ENQUIRY_MESSAGES.gone };
  return callPys(`${path}/remove-customer`, {});
}
