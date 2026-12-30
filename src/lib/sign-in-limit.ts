import 'server-only';
import { headers } from 'next/headers';
import { hashConnectionIp } from '@/lib/client-ip';
import { serverEnv } from '@/lib/env';
import { PysError, pysRequest } from '@/lib/pys/client';

/**
 * S14 R2.5: PYS counts sign-in tries, per account and per visitor, BEFORE the password goes to Supabase. The seller and
 * the staff sign-in share the same counters. Without a clear yes from PYS there is no password check. The email, the
 * address and the token are never logged; PYS's own error text is never shown.
 */
type Area = 'seller' | 'admin';
/** `reason` never depends on whether the account exists: PYS does not look. */
type Refused = { ok: false; reason: 'limited' | 'unreachable' | 'off' | 'invalid'; error: string };

const UNREACHABLE: Refused = { ok: false, reason: 'unreachable', error: 'We could not reach the sign-in service. Please try again in a minute.' };
/** PYS on the free plan can need most of a minute to wake up. */
const ATTEMPT_TIMEOUT_MS = 55_000;
const SUCCESS_TIMEOUT_MS = 5_000;

const clientIpHash = async () => hashConnectionIp(await headers(), serverEnv().PYS_INTEGRATION_SECRET ?? '');

/** The answer for a refused or failed attempt. Only PYS's own "limited" answer says when to come back (Render also answers 429). */
function refusal(err: unknown): Refused {
  if (!(err instanceof PysError)) return UNREACHABLE;
  if (err.status === 429 && err.code === 'SIGN_IN_LIMITED') {
    const minutes = (err.details as { retryAfterMinutes?: unknown } | null | undefined)?.retryAfterMinutes;
    if (typeof minutes === 'number') {
      return { ok: false, reason: 'limited', error: `Too many tries. Try again in ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.` };
    }
  }
  if (err.status === 503 && err.code === 'SELLER_PORTAL_DISABLED') return { ok: false, reason: 'off', error: 'The seller area is not available yet.' };
  if (err.status === 422) return { ok: false, reason: 'invalid', error: 'Email or password is wrong.' };
  return UNREACHABLE;
}

/** Asks PYS (which counts the try) whether this person may try a password now. Sent once: a retry would count twice. */
export async function askToSignIn(area: Area, email: string): Promise<{ ok: true } | Refused> {
  try {
    const answer = await pysRequest<{ allowed?: unknown } | undefined>('POST', `/${area}/sign-in/attempt`, {
      body: { email, clientIpHash: await clientIpHash() },
      timeoutMs: ATTEMPT_TIMEOUT_MS,
      retries: 0,
    });
    return answer?.allowed === true ? { ok: true } : UNREACHABLE;
  } catch (err) {
    return refusal(err);
  }
}

/** After a good sign-in: PYS clears the tries of the token's account. Never throws; the person is signed in either way. */
export async function signInWorked(area: Area, accessToken: string): Promise<void> {
  try {
    await pysRequest('POST', `/${area}/sign-in/success`, {
      body: { clientIpHash: await clientIpHash() },
      headers: { 'X-PYS-Actor-Token': accessToken },
      timeoutMs: SUCCESS_TIMEOUT_MS,
      retries: 0,
    });
  } catch {
    // The counters run out by themselves.
  }
}
