import 'server-only';
import { connection } from 'next/server';
import { PysError, pysRequest } from '@/lib/pys/client';
import { getSellerSession } from './session';
import { accountText, conflictText } from './messages';
import { COMPANY_TEXT } from './company';

/**
 * Calls to the PYS seller API (/api/v1/ess/seller). Each call is signed by this server AND carries
 * the signed-in seller user's session token, so PYS knows who is acting. The token is never logged.
 */

/** The seller area is switched off (SELLER_PORTAL_ENABLED on PYS). */
export class SellerDisabledError extends Error {
  constructor(options?: ErrorOptions) {
    super('The seller area is not available yet.', options);
    this.name = 'SellerDisabledError';
  }
}

/** The session is missing or PYS no longer accepts it: the caller sends the person to /seller/login. */
export class SellerAuthError extends Error {
  constructor(options?: ErrorOptions) {
    super('Please sign in again.', options);
    this.name = 'SellerAuthError';
  }
}

/**
 * PYS refused the person: `code` is PASSWORD_CHANGE_REQUIRED, ACCESS_EXPIRED or the generic 403 code. `account` is set
 * only to one of the fixed R2.1 sentences for a seller that is not active ("Your seller account is suspended." / "…is
 * not active."): any other text from PYS is dropped.
 */
export class SellerForbiddenError extends Error {
  public readonly account: string | null;
  constructor(
    public readonly code: string,
    account?: string | null,
    options?: ErrorOptions,
  ) {
    super("You don't have access to this.", options);
    this.name = 'SellerForbiddenError';
    this.account = accountText(account);
  }
}

/** PYS refused the input (422). `fields`: PYS's sentence per field ("payload.imageUrl" → "Use a photo you uploaded …"). */
export class SellerValidationError extends Error {
  /** PYS's own sentence, only when it is one of the known ones that names no field (S14 R2.4): other text is dropped. */
  public readonly summary: string | null;
  constructor(
    public readonly fields: Record<string, string>,
    options?: ErrorOptions,
    summary?: string,
  ) {
    super('Please check the highlighted details.', options);
    this.name = 'SellerValidationError';
    this.summary = summary === COMPANY_TEXT.nothing ? summary : null;
  }
}

/** One message per field, as PYS's 422 details list them. */
function fieldErrors(details: unknown): Record<string, string> {
  if (!Array.isArray(details)) return {};
  const out: Record<string, string> = {};
  for (const d of details as Array<{ field?: unknown; message?: unknown }>) {
    if (typeof d?.field === 'string' && typeof d.message === 'string') out[d.field] ??= d.message;
  }
  return out;
}

export interface SellerMe {
  name: string | null;
  email: string | null;
  role: 'OWNER' | 'MEMBER';
  seller: { id: string; code: string; name: string; status: 'PENDING_REVIEW' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED' };
  mustChangePassword: boolean;
}

type Method = Parameters<typeof pysRequest>[0];

/**
 * `path` is relative to /ess/seller, e.g. sellerRequest('GET', '/me'). A refused signature
 * (401 INVALID_SIGNATURE) or scope (403 INSUFFICIENT_SCOPE) is this server's setup, not the
 * person's session, so it stays a PysError. Errors never carry the request body.
 */
export async function sellerRequest<T>(method: Method, path: string, body?: unknown): Promise<T> {
  await connection();
  const session = await getSellerSession();
  if (!session) throw new SellerAuthError();
  try {
    return await pysRequest<T>(method, `/seller${path}`, { body, headers: { 'X-PYS-Actor-Token': session.accessToken } });
  } catch (err) {
    if (err instanceof PysError) {
      if (err.status === 503 && err.code === 'SELLER_PORTAL_DISABLED') throw new SellerDisabledError();
      if (err.status === 401 && err.code !== 'INVALID_SIGNATURE') throw new SellerAuthError();
      if (err.status === 403 && err.code !== 'INSUFFICIENT_SCOPE') throw new SellerForbiddenError(err.code, err.message);
      if (err.status === 422) throw new SellerValidationError(fieldErrors(err.details), undefined, err.message);
      // A conflict keeps only one of PYS's fixed sentences (TAKEN_DOWN_BY_ESS, "ESS is preparing a change …"); otherwise
      // keep only status and code: the original error text must not travel (it could echo input).
      if (err.status === 409) throw new PysError(409, err.code, conflictText(err.code, err.message));
      throw new PysError(err.status, err.code, 'The seller service could not complete this request.');
    }
    throw err;
  }
}
