'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { CHANGE_REQUEST_ALREADY_DECIDED, CHANGE_REQUEST_CONFLICTS, CHANGE_REQUEST_TEXT } from '@/lib/admin/change-requests';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import { MISSING_LABELS, SELLER_MESSAGES, missingLabel, sellerCodesOf } from '@/lib/admin/sellers';
import { PysError } from '@/lib/pys/client';

/**
 * ESS Admin applies or rejects a seller's change request (S14 R2.4). PYS checks the role and every rule itself; these
 * actions check the input again and turn PYS answers into words. Failures log status and code only.
 */

export interface ChangeRequestActionState {
  ok?: true;
  error?: string;
  /** The request or the seller changed meanwhile: the screen offers Reload. */
  conflict?: true;
  /** What the seller would be left without; nothing was applied. */
  missing?: string[];
  fields?: { reason?: string };
  /** Another seller already has this GSTIN: ask, then apply again with confirmDuplicateGstin. */
  duplicateGstin?: { sellerCodes: string[] };
  authError?: true;
  forbidden?: true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST = '/admin/sellers';

const requestPath = (id: unknown): string | null => (typeof id === 'string' && UUID.test(id) ? `/change-requests/${id}` : null);
const gone = (): ChangeRequestActionState => ({ conflict: true, error: CHANGE_REQUEST_TEXT.gone });

function refresh() {
  // A seller's details are shown on the shop's product pages (seller disclosure).
  updateTag('products');
  revalidatePath(LIST, 'layout');
}

function failure(err: unknown, what: 'apply' | 'reject'): ChangeRequestActionState {
  unstable_rethrow(err);
  if (err instanceof AdminAuthError) return { authError: true };
  if (err instanceof AdminForbiddenError) return { forbidden: true };
  if (err instanceof AdminValidationError) {
    if (err.fields.reason) return { fields: { reason: CHANGE_REQUEST_TEXT.reason } };
    // At apply PYS names the seller's missing details by their plain names (e.g. agreementAcceptedOn).
    // Only names we have our own words for: PYS's text for anything else is never shown.
    const missing = Object.keys(err.fields)
      .map((field) => field.replace(/^changes\./, ''))
      .filter((name) => Object.hasOwn(MISSING_LABELS, name))
      .map(missingLabel);
    return what === 'apply' && missing.length > 0 ? { missing } : { error: SELLER_MESSAGES.notSaved };
  }
  if (err instanceof PysError) {
    if (err.status === 404) return gone();
    if (err.status === 409) {
      if (err.code === 'DUPLICATE_GSTIN') return { duplicateGstin: { sellerCodes: sellerCodesOf(err.details) } };
      const said = err.message.trim();
      return { conflict: true, error: CHANGE_REQUEST_CONFLICTS.includes(said) ? said : CHANGE_REQUEST_TEXT.changed };
    }
  }
  console.error(`Change request ${what} in PYS failed`, err instanceof PysError ? `${err.status} ${err.code}` : err instanceof Error ? err.name : 'unknown');
  return { error: SELLER_MESSAGES.unreachable };
}

export async function applyChangeRequestAction(id: unknown, confirmDuplicateGstin?: boolean): Promise<ChangeRequestActionState> {
  const path = requestPath(id);
  if (!path) return gone();
  try {
    await adminRequest('POST', `${path}/apply`, confirmDuplicateGstin === true ? { confirmDuplicateGstin: true } : {});
  } catch (err) {
    const state = failure(err, 'apply');
    // PYS may have saved the change with the answer lost: then "unreachable" now, or "already decided" on the retry.
    if (state.error === SELLER_MESSAGES.unreachable || state.error === CHANGE_REQUEST_ALREADY_DECIDED) refresh();
    return state;
  }
  refresh();
  return { ok: true };
}

export async function rejectChangeRequestAction(id: unknown, reason: unknown): Promise<ChangeRequestActionState> {
  const path = requestPath(id);
  if (!path) return gone();
  const clean = typeof reason === 'string' ? reason.trim() : '';
  if (!clean) return { fields: { reason: CHANGE_REQUEST_TEXT.reason } };
  if (clean.length > 500) return { fields: { reason: CHANGE_REQUEST_TEXT.reasonLong } };
  try {
    await adminRequest('POST', `${path}/reject`, { reason: clean });
  } catch (err) {
    return failure(err, 'reject');
  }
  revalidatePath(LIST, 'layout');
  return { ok: true };
}
