import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/admin/alert';
import { SellerCard, SellerPasswordForm, WelcomeLinkForm } from '@/components/seller/seller-forms';
import { SELLER_LOGIN_PATH } from '@/lib/seller/gate';
import { LINK_PROBLEM, TOKEN_HASH_PATTERN } from '@/lib/seller/messages';
import { getSellerSession } from '@/lib/seller/session';
import { sellerRequest, type SellerMe } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Welcome' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The invite link lands here (?token_hash=…&type=recovery). Only these two values are read, on the server; any other
 * parameter (next, redirect, redirect_to…) is ignored. The link is checked when the person taps Continue (see
 * WelcomeLinkForm); after that they are on ?step=password, an address with no token in it.
 *
 * The password step is only for a FIRST password: PYS /me must say one is still due. Anyone else (password already
 * set, link expired, area switched off, any error) goes to /seller, which shows them the right page or message.
 */
export default async function SellerWelcomePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;

  if (first(params.step) === 'password') {
    if (!(await getSellerSession())) redirect(SELLER_LOGIN_PATH);
    let firstPasswordDue = false;
    try {
      firstPasswordDue = (await sellerRequest<SellerMe>('GET', '/me')).mustChangePassword === true;
    } catch {
      firstPasswordDue = false;
    }
    if (!firstPasswordDue) redirect('/seller');
    return (
      <SellerCard title="Choose your password" intro="You will use it to sign in from now on.">
        <SellerPasswordForm />
      </SellerCard>
    );
  }

  const tokenHash = first(params.token_hash);
  if (tokenHash === undefined) {
    return (
      <SellerCard title="Welcome" intro="Open the link ESS sent you to set up your account.">
        <Link href={SELLER_LOGIN_PATH} className="inline-flex min-h-11 items-center text-cool underline-offset-4 hover:underline">
          Already set up? Sign in
        </Link>
      </SellerCard>
    );
  }
  if (!TOKEN_HASH_PATTERN.test(tokenHash) || first(params.type) !== 'recovery') {
    return (
      <SellerCard title="Welcome">
        <Alert>{LINK_PROBLEM}</Alert>
      </SellerCard>
    );
  }
  return (
    <SellerCard title="Welcome to the ESS seller area" intro="Tap Continue to choose your password.">
      <WelcomeLinkForm tokenHash={tokenHash} />
    </SellerCard>
  );
}
