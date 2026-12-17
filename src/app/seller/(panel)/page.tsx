import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/admin/alert';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { NOT_AVAILABLE } from '@/lib/seller/messages';
import { SellerAuthError, SellerDisabledError, SellerForbiddenError, sellerRequest, type SellerMe } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Home' };

type Result = { me: SellerMe } | { message: string } | { redirectTo: string };

async function load(): Promise<Result> {
  try {
    return { me: await sellerRequest<SellerMe>('GET', '/me') };
  } catch (err) {
    if (err instanceof SellerDisabledError) return { message: NOT_AVAILABLE };
    if (err instanceof SellerAuthError) return { redirectTo: `${SELLER_LOGIN_PATH}?expired=1` };
    if (err instanceof SellerForbiddenError) {
      if (err.code === 'PASSWORD_CHANGE_REQUIRED') return { redirectTo: SELLER_PASSWORD_STEP };
      if (err.code === 'ACCESS_EXPIRED') return { message: 'Your first-access link has expired. Ask ESS to send a new one.' };
      return { message: 'This account has no access to the seller area.' };
    }
    return { message: 'We could not load your account. Please try again in a minute.' };
  }
}

export default async function SellerHomePage() {
  const result = await load();
  if ('redirectTo' in result) redirect(result.redirectTo);
  if ('message' in result) return <Alert>{result.message}</Alert>;

  const { me } = result;
  if (me.mustChangePassword) redirect(SELLER_PASSWORD_STEP);
  // A suspended seller sees the banner and nothing else.
  if (me.seller.status === 'SUSPENDED') return <Alert>Your seller account is suspended.</Alert>;

  return (
    <>
      <header>
        <p className="text-sm font-semibold text-muted">{me.seller.code}</p>
        <h1 className="text-2xl font-bold text-ink">{me.seller.name}</h1>
        <p className="mt-1 text-muted">You are signed in as {me.role === 'OWNER' ? 'owner' : 'member'}.</p>
      </header>
      <p className="text-ink">More tools for sellers are coming soon.</p>
    </>
  );
}
