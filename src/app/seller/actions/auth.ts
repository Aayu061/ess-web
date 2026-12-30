'use server';

import { RedirectType, redirect } from 'next/navigation';
import { createSupabaseServer } from '@/lib/admin/supabase-server';
import { SELLER_PASSWORD_SAVED_LOGIN, SELLER_PASSWORD_STEP, safeSellerNext } from '@/lib/seller/gate';
import { SellerAuthError, SellerDisabledError, SellerForbiddenError, sellerRequest } from '@/lib/seller/pys-seller';
import { LINK_PROBLEM, NOT_SET_UP, PASSWORD_ALREADY_SET, TOKEN_HASH_PATTERN, passwordProblem } from '@/lib/seller/messages';
import { PysError } from '@/lib/pys/client';
import { askToSignIn, signInWorked } from '@/lib/sign-in-limit';

// Nothing here logs or rethrows what a person typed or what the invite link held: no console
// calls, fixed messages only (checked by a test).

export interface SellerFormState {
  error?: string;
}

const text = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === 'string' ? v : '';
};

/**
 * Opens the one-time invite link: verifies it with Supabase (which starts the seller user's session) and moves on to
 * "choose a password" on an address with no token in it. Anything wrong with the link (bad shape, other type, already
 * used, expired) gets the same message, and a bad shape never reaches Supabase. Any next / redirect parameter is ignored.
 */
export async function verifyWelcomeLink(_prev: SellerFormState, formData: FormData): Promise<SellerFormState> {
  const tokenHash = text(formData, 'token_hash');
  if (!TOKEN_HASH_PATTERN.test(tokenHash) || text(formData, 'type') !== 'recovery') return { error: LINK_PROBLEM };
  const supabase = await createSupabaseServer();
  if (!supabase) return { error: NOT_SET_UP };
  let failed = false;
  try {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
    failed = Boolean(error) || !data?.session;
  } catch {
    failed = true;
  }
  if (failed) return { error: LINK_PROBLEM };
  // replace, not push: the spent token's address does not stay one Back step away.
  redirect(SELLER_PASSWORD_STEP, RedirectType.replace);
}

export async function sellerSignIn(_prev: SellerFormState, formData: FormData): Promise<SellerFormState> {
  const email = text(formData, 'email').trim();
  const password = text(formData, 'password');
  if (!email || !password) return { error: 'Enter your email and password.' };
  const supabase = await createSupabaseServer();
  if (!supabase) return { error: NOT_SET_UP };

  // PYS counts the try first; without its yes the password is not checked.
  const asked = await askToSignIn('seller', email);
  if (!asked.ok) return { error: asked.error };

  let data: { user: unknown; session?: { access_token: string } | null } | null = null;
  let error: unknown = null;
  try {
    ({ data, error } = await supabase.auth.signInWithPassword({ email, password }));
  } catch {
    // A thrown error (network) is treated like "could not reach the service" (status 0).
    error = { status: 0 };
  }
  if (error || !data?.user) {
    // Never say whether the email has an account.
    const status = (error as { status?: number } | null)?.status ?? 400;
    if (status === 429) return { error: 'Too many tries. Please wait a few minutes and try again.' };
    if (status === 0 || status >= 500) return { error: 'We could not reach the sign-in service. Please try again in a minute.' };
    return { error: 'Email or password is wrong.' };
  }
  if (data.session) await signInWorked('seller', data.session.access_token);
  // Where they go next is decided by /seller (PYS says whether a first password is still due).
  redirect(safeSellerNext(text(formData, 'next')) ?? '/seller');
}

/** The first password goes to PYS (never supabase.auth.updateUser: the "must change" flag is in PYS's own table). */
export async function setSellerPassword(_prev: SellerFormState, formData: FormData): Promise<SellerFormState> {
  const password = text(formData, 'password');
  const confirm = text(formData, 'confirm');
  const problem = passwordProblem(password);
  if (problem) return { error: problem };
  if (password !== confirm) return { error: 'The two passwords do not match.' };

  let outcome: 'ok' | 'sign-in' | 'disabled' | 'expired' | 'already' | 'rejected' | 'failed' = 'ok';
  try {
    await sellerRequest('POST', '/password', { password });
  } catch (err) {
    if (err instanceof SellerAuthError) outcome = 'sign-in';
    else if (err instanceof SellerDisabledError) outcome = 'disabled';
    else if (err instanceof SellerForbiddenError) outcome = err.code === 'ACCESS_EXPIRED' ? 'expired' : 'failed';
    else if (err instanceof PysError && err.status === 409 && err.code === 'PASSWORD_ALREADY_SET') outcome = 'already';
    else if ((err as { status?: number } | null)?.status === 400) outcome = 'rejected';
    else outcome = 'failed';
  }
  if (outcome === 'sign-in') redirect('/seller/login?expired=1');
  if (outcome === 'disabled') return { error: 'The seller area is not available yet.' };
  if (outcome === 'expired') return { error: 'Your first-access link has expired. Ask ESS to send a new one.' };
  if (outcome === 'already') return { error: PASSWORD_ALREADY_SET };
  if (outcome === 'rejected') return { error: 'Please choose a different password. Use 10 to 72 characters, not all the same.' };
  if (outcome === 'failed') return { error: 'We could not save your password. Please try again in a minute.' };
  // Saving the password ends the seller's session (Supabase does this on purpose), so signing in again is the next step;
  // the sign-in page shows "Your password is saved. Please sign in." for this fixed flag. replace: the spent password
  // step does not stay one Back step away.
  redirect(SELLER_PASSWORD_SAVED_LOGIN, RedirectType.replace);
}
