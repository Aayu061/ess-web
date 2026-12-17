import 'server-only';
import { connection } from 'next/server';
import { PysError, pysRequest } from '@/lib/pys/client';
import { getSellerSession } from './session';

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

/** PYS refused the person: `code` is PASSWORD_CHANGE_REQUIRED, ACCESS_EXPIRED or the generic 403 code. */
export class SellerForbiddenError extends Error {
  constructor(
    public readonly code: string,
    options?: ErrorOptions,
  ) {
    super("You don't have access to this.", options);
    this.name = 'SellerForbiddenError';
  }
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
      if (err.status === 403 && err.code !== 'INSUFFICIENT_SCOPE') throw new SellerForbiddenError(err.code);
      // Keep only status and code: the original error text must not travel (it could echo input).
      throw new PysError(err.status, err.code, 'The seller service could not complete this request.');
    }
    throw err;
  }
}
