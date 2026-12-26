'use server';

import { unstable_rethrow } from 'next/navigation';
import { SELLER_LISTING_TEXT } from '@/lib/seller/listings';
import { NOT_AVAILABLE } from '@/lib/seller/messages';
import { SellerAuthError, SellerDisabledError, SellerForbiddenError, sellerRequest } from '@/lib/seller/pys-seller';

/** Marking the seller's messages as read (S14 R2.4). The seller comes from the session only; nothing is logged. */

export interface SellerMarkState {
  ok?: true;
  error?: string;
  authError?: true;
  passwordStep?: true;
  /** The seller is not active: nothing can be changed. */
  readOnly?: true;
}

const FAILED = 'We could not mark this as read. Please try again in a minute.';
const isId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(id);

async function mark(path: string, body?: unknown): Promise<SellerMarkState> {
  try {
    await sellerRequest('POST', path, body);
    return { ok: true };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof SellerAuthError) return { authError: true, error: SELLER_LISTING_TEXT.signIn };
    if (err instanceof SellerDisabledError) return { error: NOT_AVAILABLE };
    if (err instanceof SellerForbiddenError) {
      if (err.code === 'PASSWORD_CHANGE_REQUIRED') return { passwordStep: true, error: SELLER_LISTING_TEXT.passwordFirst };
      if (err.account) return { readOnly: true, error: err.account };
      return { error: SELLER_LISTING_TEXT.noAccess };
    }
    return { error: FAILED };
  }
}

/** "Mark this page as read": exactly the unread messages that were on the page, 1 to 20. */
export async function markMessagesRead(ids: string[]): Promise<SellerMarkState> {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 20 || !ids.every(isId)) return { error: FAILED };
  return mark('/notifications/read', { ids });
}

export async function markMessageRead(id: string): Promise<SellerMarkState> {
  if (!isId(id)) return { error: FAILED };
  return mark(`/notifications/${id}/read`);
}
