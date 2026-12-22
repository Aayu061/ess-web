'use server';

import { updateTag } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { LISTING_MESSAGES, diffPayload, pysListingFields, toListingPayload, type ListingPayload } from '@/lib/admin/listings';
import { asFormValues, formDataOf, type ProductFieldErrors } from '@/lib/admin/product-form';
import { PysError } from '@/lib/pys/client';
import { isSellerPhoto } from '@/lib/product-photo';
import { SELLER_LISTING_TEXT, sellerListingHref, type ProductNow, type SellerRevision } from '@/lib/seller/listings';
import { NOT_AVAILABLE } from '@/lib/seller/messages';
import {
  SellerAuthError,
  SellerDisabledError,
  SellerForbiddenError,
  SellerValidationError,
  sellerRequest,
} from '@/lib/seller/pys-seller';

/**
 * The seller's listings and stock (S14 R2.2): save a draft, send it for review, withdraw, and the immediate changes
 * (stock, take down / put back), plus the photo upload link. Like the admin actions, the form is checked again here
 * and PYS gets only what that produced. A `sellerId` is never sent: PYS takes the seller from the session. Every PYS
 * refusal becomes a fixed sentence; nothing is logged (no console), so no token or listing text can reach a log.
 */

export interface SellerListingState {
  ok?: true;
  /** PYS's view of the revision after the change (also set when a draft was saved but sending it failed). */
  revision?: SellerRevision;
  /** Stock, take-down and put-back: the product as it is now. */
  product?: ProductNow;
  error?: string;
  /** One message per form box. */
  fields?: ProductFieldErrors;
  /** PYS refused for reasons the form has no box for. */
  problems?: string[];
  /** 409: `error` is the fixed sentence; the screen offers Reload. */
  conflict?: true;
  notFound?: true;
  /** The session ended: the screen sends the person to sign in again. */
  authError?: true;
  /** The first password is not set yet: the screen sends the person to the password step. */
  passwordStep?: true;
  /** The seller is not active (suspended, waiting for review, refused): reading only. */
  readOnly?: true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const revisionPath = (id: unknown): string | null => (typeof id === 'string' && UUID.test(id.trim()) ? `/listings/${id.trim()}` : null);
/** productIdParamSchema: 1 to 100 characters after trimming, kept inside its own part of the path. */
const productPath = (id: unknown): string | null => {
  const clean = typeof id === 'string' ? id.trim() : '';
  return clean.length >= 1 && clean.length <= 100 ? `/products/${encodeURIComponent(clean)}` : null;
};
const goneState = (): SellerListingState => ({ notFound: true, error: SELLER_LISTING_TEXT.gone });

/** A PYS refusal as the fixed answer the screen shows. */
function failure(err: unknown, saved?: SellerRevision): SellerListingState {
  unstable_rethrow(err);
  const keep = saved ? { revision: saved } : {};
  if (err instanceof SellerAuthError) return { authError: true, error: SELLER_LISTING_TEXT.signIn, ...keep };
  if (err instanceof SellerDisabledError) return { error: NOT_AVAILABLE, ...keep };
  if (err instanceof SellerForbiddenError) {
    if (err.code === 'PASSWORD_CHANGE_REQUIRED') return { passwordStep: true, error: SELLER_LISTING_TEXT.passwordFirst, ...keep };
    if (err.account) return { readOnly: true, error: err.account, ...keep };
    return { error: SELLER_LISTING_TEXT.noAccess, ...keep };
  }
  if (err instanceof SellerValidationError) {
    const { fields, other } = pysListingFields(err.fields);
    if (Object.keys(fields).length === 0 && other.length === 0) return { error: LISTING_MESSAGES.notSaved, ...keep };
    return { ...(Object.keys(fields).length > 0 ? { fields } : {}), ...(other.length > 0 ? { problems: other } : {}), ...keep };
  }
  if (err instanceof PysError) {
    if (err.status === 404) return { ...goneState(), ...keep };
    // sellerRequest kept only a fixed sentence (TAKEN_DOWN_BY_ESS, "ESS is preparing a change …", …).
    if (err.status === 409) return { conflict: true, error: err.message, ...keep };
    if (err.status === 400) return { error: LISTING_MESSAGES.notSaved, ...keep };
    if (err.code === 'PHOTO_CHECK_UNAVAILABLE') return { error: LISTING_MESSAGES.photoCheck, ...keep };
  }
  return { error: LISTING_MESSAGES.unreachable, ...keep };
}

/** The form as a payload (only the approval fields: never a seller, stock, display order or "shown"), or the answer. */
function payloadOf(fd: unknown): { payload: ListingPayload } | { state: SellerListingState } {
  if (!(fd instanceof FormData)) return { state: { error: LISTING_MESSAGES.notSaved } };
  const checked = toListingPayload(fd);
  return checked.ok ? { payload: checked.payload } : { state: { fields: checked.fields } };
}

/**
 * Only what differs from `loaded` (the details the form started from: the live listing). So a field the seller did not
 * touch is never sent, above all a live photo ESS chose: PYS judges every key of a seller payload, and would refuse it.
 */
function changesOnly(payload: ListingPayload, loaded: unknown): { payload: ListingPayload } | { state: SellerListingState } {
  const start = asFormValues(loaded);
  const base = start ? toListingPayload(formDataOf(start)) : null;
  if (!base?.ok) return { state: { error: LISTING_MESSAGES.notSaved } };
  const diff = diffPayload(payload, base.payload);
  return Object.keys(diff).length === 0 ? { state: { error: LISTING_MESSAGES.nothingToSave } } : { payload: diff };
}

/** "Save draft" on a new listing. On success, opens the new draft (with "Draft saved."). */
export async function createSellerListingAction(fd: unknown): Promise<SellerListingState> {
  const checked = payloadOf(fd);
  if ('state' in checked) return checked.state;
  let created: SellerRevision;
  try {
    created = await sellerRequest<SellerRevision>('POST', '/listings', { payload: checked.payload });
  } catch (err) {
    return failure(err);
  }
  redirect(`${sellerListingHref(created.id)}?added=1`);
}

/** "Save draft" on a live product: a change draft with only what the seller changed. On success, opens the draft. */
export async function createSellerChangeAction(productId: unknown, fd: unknown, loaded: unknown): Promise<SellerListingState> {
  const path = productPath(productId);
  if (!path) return goneState();
  const checked = payloadOf(fd);
  if ('state' in checked) return checked.state;
  const changed = changesOnly(checked.payload, loaded);
  if ('state' in changed) return changed.state;
  let created: SellerRevision;
  try {
    created = await sellerRequest<SellerRevision>('POST', `${path}/revisions`, { payload: changed.payload });
  } catch (err) {
    return failure(err);
  }
  redirect(`${sellerListingHref(created.id)}?added=1`);
}

/**
 * "Save draft" (and "Save and send for review") on the seller's own open draft. A new listing sends every field; a
 * change sends only what differs from `loaded` (the live details). `expectedUpdatedAt` goes back as it was loaded.
 */
export async function saveSellerDraftAction(
  id: unknown,
  expectedUpdatedAt: unknown,
  kind: unknown,
  fd: unknown,
  loaded: unknown,
  thenSubmit?: boolean,
): Promise<SellerListingState> {
  const path = revisionPath(id);
  if (!path) return goneState();
  if (typeof expectedUpdatedAt !== 'string' || expectedUpdatedAt === '') return { conflict: true, error: LISTING_MESSAGES.changed };
  const checked = payloadOf(fd);
  if ('state' in checked) return checked.state;
  let payload = checked.payload;
  if (kind === 'CHANGE') {
    const changed = changesOnly(payload, loaded);
    if ('state' in changed) return changed.state;
    payload = changed.payload;
  } else if (kind !== 'NEW') {
    return { error: LISTING_MESSAGES.notSaved };
  }

  let saved: SellerRevision;
  try {
    saved = await sellerRequest<SellerRevision>('PATCH', path, { payload, expectedUpdatedAt });
  } catch (err) {
    return failure(err);
  }
  if (!thenSubmit) return { ok: true, revision: saved };
  try {
    return { ok: true, revision: await sellerRequest<SellerRevision>('POST', `${path}/submit`) };
  } catch (err) {
    return failure(err, saved);
  }
}

export async function withdrawSellerListingAction(id: unknown): Promise<SellerListingState> {
  const path = revisionPath(id);
  if (!path) return goneState();
  try {
    return { ok: true, revision: await sellerRequest<SellerRevision>('POST', `${path}/withdraw`) };
  } catch (err) {
    return failure(err);
  }
}

/* ------------------------------------------------------------- immediate changes (no approval) */

async function immediate(method: 'PUT' | 'POST', productId: unknown, tail: string, body?: unknown): Promise<SellerListingState> {
  const path = productPath(productId);
  if (!path) return goneState();
  let product: ProductNow;
  try {
    product = await sellerRequest<ProductNow>(method, `${path}/${tail}`, body);
  } catch (err) {
    return failure(err);
  }
  // The shop's cached product list changes when stock or "shown" changes.
  updateTag('products');
  return { ok: true, product };
}

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000;

export async function setSellerStockAction(productId: unknown, stock: unknown): Promise<SellerListingState> {
  if (!whole(stock)) return { error: LISTING_MESSAGES.stock };
  return immediate('PUT', productId, 'stock', { stock });
}

export async function takeDownSellerProductAction(productId: unknown): Promise<SellerListingState> {
  return immediate('POST', productId, 'take-down');
}

export async function putBackSellerProductAction(productId: unknown): Promise<SellerListingState> {
  return immediate('POST', productId, 'put-back');
}

/* ------------------------------------------------------------- photo upload link */

const UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
const SIGNED_HOST = /^https:\/\/[a-z0-9]{20}\.supabase\.co\//;

/**
 * A one-time link that the browser uploads ONE photo to, straight into this seller's own folder (PYS chooses the path
 * from the session's seller code; nothing here can name a folder). The answer is passed on only if it points into a
 * seller folder on a Supabase host.
 */
export async function sellerPhotoUploadLinkAction(contentType: unknown, sizeBytes: unknown): Promise<{ signedUrl?: string; publicUrl?: string; error?: string }> {
  const type = typeof contentType === 'string' ? contentType.toLowerCase() : '';
  if (!UPLOAD_TYPES.has(type)) return { error: 'Use a JPEG, PNG or WebP photo.' };
  if (typeof sizeBytes !== 'number' || !Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > UPLOAD_MAX_BYTES) return { error: 'The photo must be smaller than 5 MB.' };
  try {
    const link = await sellerRequest<{ signedUrl?: unknown; publicUrl?: unknown }>('POST', '/product-photos/upload-link', { contentType: type, sizeBytes });
    if (typeof link?.signedUrl !== 'string' || !SIGNED_HOST.test(link.signedUrl) || !isSellerPhoto(link.publicUrl)) return { error: SELLER_LISTING_TEXT.uploadFailed };
    return { signedUrl: link.signedUrl, publicUrl: link.publicUrl };
  } catch (err) {
    unstable_rethrow(err);
    const state = failure(err);
    return { error: state.fields || state.problems ? 'Use a JPEG, PNG or WebP photo smaller than 5 MB.' : (state.error ?? SELLER_LISTING_TEXT.uploadFailed) };
  }
}
