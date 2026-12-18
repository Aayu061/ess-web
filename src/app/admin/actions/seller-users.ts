'use server';

import { unstable_rethrow } from 'next/navigation';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import {
  SELLER_USER_MESSAGES,
  toSellerUserInviteBody,
  type SellerUserFieldErrors,
  type SellerUserLinkAnswer,
  type SellerUserView,
} from '@/lib/admin/sellers';
import { PysError } from '@/lib/pys/client';

/**
 * Seller users (S14 R2.1): invite, reissue access, revoke. ESS Admin only; PYS checks the role and
 * every rule itself and these actions show its fixed refusal sentences (409) as given.
 *
 * Secrets: the one-time link is part of the answer to the browser only. It is never put in an
 * address, a cookie, cached page data or a log, and nothing here is logged at all (no console).
 * The answer is never cached: adminRequest asks PYS with no-store.
 */

export interface SellerUserActionState {
  ok?: true;
  /** PYS's view of the user after the change (the role here is the stored one, not what was typed). */
  user?: SellerUserView;
  /** Invite and reissue only. */
  link?: { url: string; expiresAt: string };
  error?: string;
  fields?: SellerUserFieldErrors;
  authError?: true;
  forbidden?: true;
  notFound?: true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v.trim());

function failure(err: unknown): SellerUserActionState {
  unstable_rethrow(err);
  if (err instanceof AdminAuthError) return { authError: true };
  if (err instanceof AdminForbiddenError) return { forbidden: true };
  if (err instanceof AdminValidationError) return { error: SELLER_USER_MESSAGES.notSaved };
  if (err instanceof PysError) {
    if (err.status === 404) return { notFound: true, error: SELLER_USER_MESSAGES.gone };
    // PYS's own fixed sentence ("This seller already has 3 users.", "This email belongs to PYS or ESS staff …").
    if (err.status === 409) return { error: typeof err.message === 'string' && err.message.trim() ? err.message.trim() : SELLER_USER_MESSAGES.notAllowed };
    if (err.status === 400) return { error: SELLER_USER_MESSAGES.notSaved };
    // PYS's own sentence for a failed step ("Could not make the link. Try Reissue access again.") is safe to show.
    if (err.status === 500 && typeof err.message === 'string' && err.message.trim() && !/^PYS answered/.test(err.message)) return { error: err.message.trim() };
  }
  return { error: SELLER_USER_MESSAGES.unreachable };
}

function linkState(answer: SellerUserLinkAnswer): SellerUserActionState {
  return { ok: true, user: answer.user, link: { url: answer.setPasswordLink, expiresAt: answer.expiresAt } };
}

export async function inviteSellerUser(sellerId: unknown, form: unknown): Promise<SellerUserActionState> {
  if (!isId(sellerId)) return { notFound: true, error: SELLER_USER_MESSAGES.gone };
  const checked = toSellerUserInviteBody(form);
  if (!checked.ok) return { fields: checked.fields };
  try {
    return linkState(await adminRequest<SellerUserLinkAnswer>('POST', `/sellers/${sellerId.trim()}/users`, checked.body));
  } catch (err) {
    return failure(err);
  }
}

export async function reissueSellerAccess(sellerId: unknown, userId: unknown): Promise<SellerUserActionState> {
  if (!isId(sellerId) || !isId(userId)) return { notFound: true, error: SELLER_USER_MESSAGES.gone };
  try {
    return linkState(await adminRequest<SellerUserLinkAnswer>('POST', `/sellers/${sellerId.trim()}/users/${userId.trim()}/reissue`));
  } catch (err) {
    return failure(err);
  }
}

export async function revokeSellerUser(sellerId: unknown, userId: unknown): Promise<SellerUserActionState> {
  if (!isId(sellerId) || !isId(userId)) return { notFound: true, error: SELLER_USER_MESSAGES.gone };
  try {
    const answer = await adminRequest<{ user: SellerUserView }>('DELETE', `/sellers/${sellerId.trim()}/users/${userId.trim()}`);
    return { ok: true, user: answer.user };
  } catch (err) {
    return failure(err);
  }
}
