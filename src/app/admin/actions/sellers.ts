'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import {
  ACTION_TARGET,
  SELLER_MESSAGES,
  pysSellerFields,
  sellerHref,
  toSellerBody,
  toVerificationBody,
  type AdminSeller,
  type SellerFieldErrors,
  type StatusAction,
  needsReason,
} from '@/lib/admin/sellers';
import { PysError } from '@/lib/pys/client';

/**
 * Sellers: add, edit, record the verification, change the status. PYS checks the person's role and
 * every value itself; these actions check the form again (never trusting the browser), send PYS
 * only what that produced, and turn PYS answers into plain words. Failures log status and code only.
 *
 * R7: an ended session or missing access comes back as a flag ({ authError } / { forbidden }).
 * The only redirect (to the new seller after adding) is outside any try.
 */

export interface SellerActionState {
  ok?: true;
  /** PYS's view of the seller after the change. */
  seller?: AdminSeller;
  error?: string;
  /** One message per form box. */
  fields?: SellerFieldErrors & Partial<Record<'portalStatus' | 'checkedOn' | 'note' | 'legalNameSeen' | 'phoneConfirmedVia', string>>;
  /** PYS refused for reasons the form has no box for (e.g. what is still missing before activating). */
  problems?: string[];
  authError?: true;
  forbidden?: true;
  notFound?: true;
  /** Another seller already has this GSTIN: ask, then send again with confirmDuplicateGstin. */
  duplicateGstin?: { sellerCodes: string[] };
}

const LIST = '/admin/sellers';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sellerPath(id: unknown): string | null {
  return typeof id === 'string' && UUID.test(id.trim()) ? `/sellers/${id.trim()}` : null;
}

function requestPath(id: unknown): string | null {
  return typeof id === 'string' && UUID.test(id.trim()) ? `/sellers/from-request/${id.trim()}` : null;
}

function refresh() {
  // A seller's name and details are shown on the shop's product pages (seller disclosure).
  updateTag('products');
  revalidatePath(LIST, 'layout');
}

function sellerCodesOf(details: unknown): string[] {
  const codes = (details as { sellerCodes?: unknown } | null | undefined)?.sellerCodes;
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string').slice(0, 10) : [];
}

type What = 'add' | 'update' | 'verify' | 'status';

/** A PYS failure as the answer the screen shows. Logs status and code only. */
function failure(err: unknown, what: What, fromRequest = false): SellerActionState {
  unstable_rethrow(err);
  if (err instanceof AdminAuthError) return { authError: true };
  if (err instanceof AdminForbiddenError) return { forbidden: true };
  if (err instanceof AdminValidationError) {
    const { fields, other } = pysSellerFields(err.fields);
    const hasFields = Object.keys(fields).length > 0;
    if (!hasFields && other.length === 0) return { error: SELLER_MESSAGES.notSaved };
    return { ...(hasFields ? { fields } : {}), ...(other.length > 0 ? { problems: other } : {}) };
  }
  if (err instanceof PysError) {
    // Adding from a dealer request: PYS's own fixed sentence ("A seller was already created from this request", …).
    const said = fromRequest && typeof err.message === 'string' && err.message.trim() ? err.message.trim() : null;
    if (err.status === 404) return { notFound: true, error: said ?? SELLER_MESSAGES.gone };
    if (err.status === 409) {
      if (err.code === 'DUPLICATE_GSTIN') return { duplicateGstin: { sellerCodes: sellerCodesOf(err.details) } };
      if (err.code === 'DUPLICATE_SELLER_CODE') return { fields: { sellerCode: SELLER_MESSAGES.duplicateCode } };
      if (err.code === 'RETRYABLE_CONFLICT') return { error: SELLER_MESSAGES.changed };
      if (what === 'status' && /first-party/i.test(err.message)) return { error: SELLER_MESSAGES.firstParty };
      if (said) return { error: said };
      return { error: SELLER_MESSAGES.notAllowed };
    }
    if (err.status === 400) return { error: SELLER_MESSAGES.notSaved };
  }
  console.error(`Seller ${what} in PYS failed`, err instanceof PysError ? `${err.status} ${err.code}` : err instanceof Error ? err.name : 'unknown');
  return { error: SELLER_MESSAGES.unreachable };
}

/**
 * "Add seller". On success, opens the new seller's page (with "Seller added."). `fromRequest` is the dealer request
 * (SELLER_INTEREST) the page is adding it from: it only picks the PYS route (the id is checked as a uuid and goes in
 * the address, never in the body).
 */
export async function createSellerAction(input: unknown, confirmDuplicateGstin?: boolean, fromRequest?: unknown): Promise<SellerActionState> {
  const intakePath = fromRequest === undefined ? null : requestPath(fromRequest);
  if (fromRequest !== undefined && !intakePath) return { notFound: true, error: SELLER_MESSAGES.gone };
  const checked = toSellerBody(input, 'create');
  if (!checked.ok) return { fields: checked.fields };
  const body = confirmDuplicateGstin === true ? { ...checked.body, confirmDuplicateGstin: true } : checked.body;

  let created: AdminSeller;
  try {
    created = await adminRequest<AdminSeller>('POST', intakePath ?? '/sellers', body);
  } catch (err) {
    return failure(err, 'add', intakePath !== null);
  }
  refresh();
  redirect(`${sellerHref(created.id)}?added=1`);
}

/** "Save changes". The form sends only the fields that changed; each one is checked again here. */
export async function updateSellerAction(id: unknown, input: unknown, confirmDuplicateGstin?: boolean): Promise<SellerActionState> {
  const path = sellerPath(id);
  if (!path) return { notFound: true, error: SELLER_MESSAGES.gone };
  const checked = toSellerBody(input, 'update');
  if (!checked.ok) return { fields: checked.fields };
  if (Object.keys(checked.body).length === 0) return { error: SELLER_MESSAGES.nothingToSave };
  const body = confirmDuplicateGstin === true ? { ...checked.body, confirmDuplicateGstin: true } : checked.body;

  try {
    const seller = await adminRequest<AdminSeller>('PATCH', path, body);
    refresh();
    return { ok: true, seller };
  } catch (err) {
    return failure(err, 'update');
  }
}

/** "Record verification" (ESS Admin; PYS refuses anyone else). */
export async function recordVerificationAction(id: unknown, input: unknown): Promise<SellerActionState> {
  const path = sellerPath(id);
  if (!path) return { notFound: true, error: SELLER_MESSAGES.gone };
  const checked = toVerificationBody(input);
  if (!checked.ok) return { fields: checked.fields };

  try {
    const seller = await adminRequest<AdminSeller>('POST', `${path}/verification`, checked.body);
    refresh();
    return { ok: true, seller };
  } catch (err) {
    return failure(err, 'verify');
  }
}

/** Activate, reject, suspend, reactivate or reopen (ESS Admin; PYS refuses anyone else). */
export async function changeSellerStatusAction(id: unknown, action: unknown, reason?: unknown): Promise<SellerActionState> {
  const path = sellerPath(id);
  if (!path) return { notFound: true, error: SELLER_MESSAGES.gone };
  if (typeof action !== 'string' || !Object.hasOwn(ACTION_TARGET, action)) return { error: SELLER_MESSAGES.notSaved };
  const act = action as StatusAction;
  const clean = typeof reason === 'string' ? reason.trim() : '';
  if (needsReason(act) && clean === '') return { fields: { reason: SELLER_MESSAGES.reason } };
  if (clean.length > 500) return { fields: { reason: 'Keep the reason to 500 characters or fewer.' } };

  try {
    const seller = await adminRequest<AdminSeller>('POST', `${path}/status`, clean ? { to: ACTION_TARGET[act], reason: clean } : { to: ACTION_TARGET[act] });
    refresh();
    return { ok: true, seller };
  } catch (err) {
    return failure(err, 'status');
  }
}
