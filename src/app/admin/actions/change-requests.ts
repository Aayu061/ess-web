'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { CHANGE_REQUEST_CONFLICTS, CHANGE_REQUEST_TEXT } from '@/lib/admin/change-requests';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import { SELLER_MESSAGES, missingLabel } from '@/lib/admin/sellers';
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

function sellerCodesOf(details: unknown): string[] {
  const codes = (details as { sellerCodes?: unknown } | null | undefined)?.sellerCodes;
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string').slice(0, 10) : [];
}

function failure(err: unknown, what: 'apply' | 'reject'): ChangeRequestActionState {
  unstable_rethrow(err);
  if (err instanceof AdminAuthError) return { authError: true };
  if (err instanceof AdminForbiddenError) return { forbidden: true };
  if (err instanceof AdminValidationError) {
    if (err.fields.reason) return { fields: { reason: CHANGE_REQUEST_TEXT.reason } };
    // At apply PYS names the seller's missing details by their plain names (e.g. agreementAcceptedOn).
    const missing = Object.entries(err.fields).map(([field, message]) => {
      const name = field.replace(/^changes\./, '');
      const label = missingLabel(name);
      return label === name ? message : label;
    });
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
    return failure(err, 'apply');
  }
  // A seller's details are shown on the shop's product pages (seller disclosure).
  updateTag('products');
  revalidatePath(LIST, 'layout');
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
