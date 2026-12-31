'use server';

import { redirect } from 'next/navigation';
import { SECOND_STEP_PAGE, safeAdminNext, secondStepUrl } from '@/lib/admin/gate';
import { qrPicture } from '@/lib/admin/second-step';
import { createSupabaseServer } from '@/lib/admin/supabase-server';

/** Never log the code or the key. */
export interface SetUpState {
  error?: string;
  setUp?: { picture: string; key: string };
}
export interface CodeState {
  error?: string;
}

const TRY_AGAIN = 'We could not check the code. Please try again in a minute.';
const NOT_STARTED = 'We could not start the set-up. Please try again in a minute.';
const SIGN_IN = `/admin/login?${new URLSearchParams({ expired: '1', next: SECOND_STEP_PAGE })}`;

/** The signed-in person's authenticator apps (asked fresh), or null when Supabase gives no answer. */
async function open() {
  const supabase = await createSupabaseServer();
  if (!supabase) redirect(SIGN_IN);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(SIGN_IN);
  const { data, error } = await supabase.auth.mfa.listFactors();
  return { mfa: supabase.auth.mfa, apps: error ? null : data.all.filter((f) => f.factor_type === 'totp') };
}

/** Starts afresh: a set-up that was never finished is removed first. */
export async function startSecondStep(_prev: SetUpState, formData: FormData): Promise<SetUpState> {
  const { mfa, apps } = await open();
  if (!apps) return { error: NOT_STARTED };
  // Finished meanwhile in another tab: the page looks again.
  if (apps.some((f) => f.status === 'verified')) redirect(secondStepUrl(safeAdminNext(formData.get('next'))));
  for (const old of apps) {
    const { error } = await mfa.unenroll({ factorId: old.id });
    if (error) return { error: NOT_STARTED };
  }
  const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'Place Your Service' });
  if (error) return { error: NOT_STARTED };
  return { setUp: { picture: qrPicture(data.totp.qr_code), key: data.totp.secret } };
}

/** Always checked against the account's own app, never one named by the page. */
export async function checkSecondStep(_prev: CodeState, formData: FormData): Promise<CodeState> {
  const code = String(formData.get('code') ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return { error: 'Type the 6 numbers from the app.' };
  const { mfa, apps } = await open();
  if (!apps) return { error: TRY_AGAIN };
  const next = safeAdminNext(formData.get('next'));
  const app = apps.find((f) => f.status === 'verified') ?? apps[0];
  if (!app) redirect(secondStepUrl(next)); // removed after a lost phone: the page offers the set-up

  let { error } = await mfa.challengeAndVerify({ factorId: app.id, code });
  // Question and answer left this server from two different addresses: one more go.
  if (error?.code === 'mfa_ip_address_mismatch') ({ error } = await mfa.challengeAndVerify({ factorId: app.id, code }));
  if (error) {
    if (error.code === 'mfa_verification_failed') return { error: 'This code is not right. Wait for the next code and try again.' };
    if (error.status === 429) return { error: 'Too many tries. Please wait a minute and try again.' };
    return { error: TRY_AGAIN };
  }
  redirect(next ?? '/admin');
}
