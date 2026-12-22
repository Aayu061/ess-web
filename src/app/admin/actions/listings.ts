'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import {
  LISTING_MESSAGES,
  diffPayload,
  listingHref,
  pysListingFields,
  toListingPayload,
  type ListingPayload,
  type RevisionView,
} from '@/lib/admin/listings';
import { asFormValues, formDataOf, type ProductFieldErrors } from '@/lib/admin/product-form';
import { PysError } from '@/lib/pys/client';

/**
 * Listings: save a draft, send it for review, withdraw, approve, reject, and the immediate
 * changes (stock, take down / put back, display order). PYS checks the person's role and every
 * value itself; these actions check the form again (never trusting the browser), send PYS only what
 * that produced, and turn PYS answers into plain words. Failures log status and code only.
 *
 * R7: an ended session or missing access comes back as a flag ({ authError } / { forbidden }).
 * The only redirect (to the new draft) is outside any try.
 */

export interface ListingActionState {
  ok?: true;
  /** PYS's view of the revision after the change (also set when a draft was saved but sending it failed). */
  revision?: RevisionView;
  error?: string;
  /** One message per form box ("reason" belongs to Reject). */
  fields?: ProductFieldErrors & { reason?: string };
  /** PYS refused for reasons the form has no box for. */
  problems?: string[];
  /** 409: someone changed it first. `error` is PYS's own sentence; the screen offers Reload. */
  conflict?: true;
  authError?: true;
  forbidden?: true;
  notFound?: true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const revisionPath = (id: unknown): string | null => (typeof id === 'string' && UUID.test(id.trim()) ? `/listings/${id.trim()}` : null);
/** productIdParamSchema: 1 to 100 characters after trimming, kept inside its own part of the path. */
const productPath = (id: unknown): string | null => {
  const clean = typeof id === 'string' ? id.trim() : '';
  return clean.length >= 1 && clean.length <= 100 ? `/products/${encodeURIComponent(clean)}` : null;
};
const goneState = (): ListingActionState => ({ notFound: true, error: LISTING_MESSAGES.gone });

function refresh(live: boolean) {
  // The shop's cached product list changes only when something goes live or comes down.
  if (live) updateTag('products');
  revalidatePath('/admin/listings', 'layout');
  revalidatePath('/admin/products', 'layout');
}

/** A PYS failure as the answer the screen shows. */
function failure(err: unknown, what: string, saved?: RevisionView): ListingActionState {
  unstable_rethrow(err);
  const keep = saved ? { revision: saved } : {};
  if (err instanceof AdminAuthError) return { authError: true, ...keep };
  if (err instanceof AdminForbiddenError) return { forbidden: true, ...keep };
  if (err instanceof AdminValidationError) {
    const { fields, other } = pysListingFields(err.fields);
    const reason = err.fields.reason ? { reason: err.fields.reason } : {};
    const all = { ...fields, ...reason };
    if (Object.keys(all).length === 0 && other.length === 0) {
      // No field list (e.g. approve refused the content): PYS's own sentence says why.
      const said = err.cause instanceof PysError ? err.cause.message.trim() : '';
      return { error: said || LISTING_MESSAGES.notSaved, ...keep };
    }
    return { ...(Object.keys(all).length > 0 ? { fields: all } : {}), ...(other.length > 0 ? { problems: other } : {}), ...keep };
  }
  if (err instanceof PysError) {
    if (err.status === 404) return { ...goneState(), ...keep };
    // PYS's own sentence ("This listing changed, review it again"), shown as it is.
    if (err.status === 409) return { conflict: true, error: err.message || LISTING_MESSAGES.changed, ...keep };
    if (err.status === 400) return { error: LISTING_MESSAGES.notSaved, ...keep };
    if (err.code === 'PHOTO_CHECK_UNAVAILABLE') return { error: LISTING_MESSAGES.photoCheck, ...keep };
  }
  console.error(`Listing ${what} in PYS failed`, err instanceof PysError ? `${err.status} ${err.code}` : err instanceof Error ? err.name : 'unknown');
  return { error: LISTING_MESSAGES.unreachable, ...keep };
}

/** The form as a payload, or the answer to give. */
function payloadOf(fd: unknown): { payload: ListingPayload } | { state: ListingActionState } {
  if (!(fd instanceof FormData)) return { state: { error: LISTING_MESSAGES.notSaved } };
  const checked = toListingPayload(fd);
  return checked.ok ? { payload: checked.payload } : { state: { fields: checked.fields } };
}

/** "Save draft" on a new listing. On success, opens the new draft (with "Draft saved."). */
export async function createListingAction(sellerId: unknown, fd: unknown): Promise<ListingActionState> {
  if (typeof sellerId !== 'string' || !UUID.test(sellerId.trim())) return { error: LISTING_MESSAGES.chooseSeller };
  const checked = payloadOf(fd);
  if ('state' in checked) return checked.state;

  let created: RevisionView;
  try {
    created = await adminRequest<RevisionView>('POST', '/listings', { sellerId: sellerId.trim(), payload: checked.payload });
  } catch (err) {
    return failure(err, 'create');
  }
  refresh(false);
  redirect(`${listingHref(created.id)}?added=1`);
}

/**
 * "Save draft" on a live product: a change draft that holds only what differs from `loaded` (the
 * details the form started from). Nothing changed: nothing is sent. On success, opens the draft.
 */
export async function createChangeDraftAction(productId: unknown, fd: unknown, loaded: unknown): Promise<ListingActionState> {
  const path = productPath(productId);
  if (!path) return goneState();
  const checked = payloadOf(fd);
  if ('state' in checked) return checked.state;
  const start = asFormValues(loaded);
  const base = start ? toListingPayload(formDataOf(start)) : null;
  if (!base?.ok) return { error: LISTING_MESSAGES.notSaved };
  const payload = diffPayload(checked.payload, base.payload);
  if (Object.keys(payload).length === 0) return { error: LISTING_MESSAGES.nothingToSave };

  let created: RevisionView;
  try {
    created = await adminRequest<RevisionView>('POST', `${path}/revisions`, { payload });
  } catch (err) {
    return failure(err, 'create change');
  }
  refresh(false);
  redirect(`${listingHref(created.id)}?added=1`);
}

/**
 * "Save draft" (and "Save and send for review") on an open draft. PATCH replaces the whole payload:
 * a new listing sends every field, a change sends what differs from `loaded` (the live details).
 * `expectedUpdatedAt` is the value the screen loaded, sent as it is. If saving worked but sending
 * did not, the saved revision comes back with the refusal.
 */
export async function saveDraftAction(
  id: unknown,
  expectedUpdatedAt: unknown,
  kind: unknown,
  fd: unknown,
  loaded: unknown,
  thenSubmit?: boolean,
): Promise<ListingActionState> {
  const path = revisionPath(id);
  if (!path) return goneState();
  if (typeof expectedUpdatedAt !== 'string' || expectedUpdatedAt === '') return { error: LISTING_MESSAGES.changed, conflict: true };
  const checked = payloadOf(fd);
  if ('state' in checked) return checked.state;

  let payload = checked.payload;
  if (kind === 'CHANGE') {
    const start = asFormValues(loaded);
    const base = start ? toListingPayload(formDataOf(start)) : null;
    if (!base?.ok) return { error: LISTING_MESSAGES.notSaved };
    payload = diffPayload(payload, base.payload);
    if (Object.keys(payload).length === 0) return { error: LISTING_MESSAGES.nothingToSave };
  } else if (kind !== 'NEW') {
    return { error: LISTING_MESSAGES.notSaved };
  }

  let saved: RevisionView;
  try {
    saved = await adminRequest<RevisionView>('PATCH', path, { payload, expectedUpdatedAt });
  } catch (err) {
    return failure(err, 'save draft');
  }
  refresh(false);
  if (!thenSubmit) return { ok: true, revision: saved };
  try {
    return { ok: true, revision: await adminRequest<RevisionView>('POST', `${path}/submit`) };
  } catch (err) {
    return failure(err, 'submit', saved);
  }
}

async function post(id: unknown, verb: 'withdraw' | 'approve' | 'reject' | 'close', body?: unknown, live = false): Promise<ListingActionState> {
  const path = revisionPath(id);
  if (!path) return goneState();
  try {
    const revision = await adminRequest<RevisionView>('POST', `${path}/${verb}`, body);
    refresh(live);
    return { ok: true, revision };
  } catch (err) {
    return failure(err, verb);
  }
}

const stamp = (v: unknown): v is string => typeof v === 'string' && v !== '';

export async function withdrawListingAction(id: unknown): Promise<ListingActionState> {
  return post(id, 'withdraw');
}

/** ESS Admin. `expectedUpdatedAt` is the value the reviewer saw: PYS refuses if the listing changed since. */
export async function approveListingAction(id: unknown, expectedUpdatedAt: unknown): Promise<ListingActionState> {
  if (!stamp(expectedUpdatedAt)) return { error: LISTING_MESSAGES.changed, conflict: true };
  return post(id, 'approve', { expectedUpdatedAt }, true);
}

async function withReason(id: unknown, verb: 'reject' | 'close', reason: unknown, expectedUpdatedAt: unknown): Promise<ListingActionState> {
  const clean = typeof reason === 'string' ? reason.trim() : '';
  if (clean === '') return { fields: { reason: verb === 'close' ? LISTING_MESSAGES.closeReason : LISTING_MESSAGES.reason } };
  if (clean.length > 500) return { fields: { reason: LISTING_MESSAGES.reasonTooLong } };
  if (!stamp(expectedUpdatedAt)) return { error: LISTING_MESSAGES.changed, conflict: true };
  return post(id, verb, { reason: clean, expectedUpdatedAt });
}

/** ESS Admin. A reason is required. */
export async function rejectListingAction(id: unknown, reason: unknown, expectedUpdatedAt: unknown): Promise<ListingActionState> {
  return withReason(id, 'reject', reason, expectedUpdatedAt);
}

/** ESS Admin (S14 R2.2b): closes a seller's unsent draft. A reason is required; PYS refuses if the draft changed since. */
export async function closeListingAction(id: unknown, reason: unknown, expectedUpdatedAt: unknown): Promise<ListingActionState> {
  return withReason(id, 'close', reason, expectedUpdatedAt);
}

/* ------------------------------------------------------------- immediate changes (no approval) */

async function immediate(method: 'PUT' | 'POST', productId: unknown, tail: string, body?: unknown): Promise<ListingActionState> {
  const path = productPath(productId);
  if (!path) return goneState();
  try {
    await adminRequest(method, `${path}/${tail}`, body);
  } catch (err) {
    return failure(err, tail);
  }
  refresh(true);
  return { ok: true };
}

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000;

export async function setStockAction(productId: unknown, stock: unknown): Promise<ListingActionState> {
  if (!whole(stock)) return { error: LISTING_MESSAGES.stock };
  return immediate('PUT', productId, 'stock', { stock });
}

export async function takeDownAction(productId: unknown): Promise<ListingActionState> {
  return immediate('POST', productId, 'take-down');
}

export async function putBackAction(productId: unknown): Promise<ListingActionState> {
  return immediate('POST', productId, 'put-back');
}

/** ESS Admin only (PYS refuses anyone else). */
export async function setDisplayOrderAction(productId: unknown, displayOrder: unknown): Promise<ListingActionState> {
  if (!whole(displayOrder)) return { error: LISTING_MESSAGES.displayOrder };
  return immediate('PUT', productId, 'display-order', { displayOrder });
}
