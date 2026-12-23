import type { Metadata } from 'next';
import { redirect, unstable_rethrow } from 'next/navigation';
import { Alert } from '@/components/admin/alert';
import { linkStyles } from '@/components/seller/listings-view';
import { ButtonLink } from '@/components/ui/button';
import { SELLER_ENQUIRIES_PATH, waitingEnquiriesText, type SellerOverview } from '@/lib/seller/enquiries';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';
import { NOT_AVAILABLE, SELLER_NOT_ACTIVE, SELLER_SUSPENDED } from '@/lib/seller/messages';
import { SellerAuthError, SellerDisabledError, SellerForbiddenError, sellerRequest, type SellerMe } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Home' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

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

/** The line about waiting enquiries, or null: Home works without it (an older PYS, or a passing failure). */
async function enquiriesLine(): Promise<string | null> {
  try {
    const counts = (await sellerRequest<Partial<SellerOverview> | null>('GET', '/overview'))?.enquiries;
    return counts && typeof counts.waiting === 'number' ? waitingEnquiriesText(counts) : null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

/** A message view: the page still has its one heading. */
function MessageView({ children }: { children: string }) {
  return (
    <>
      <h1 className="text-2xl font-bold text-ink">Seller area</h1>
      <Alert>{children}</Alert>
    </>
  );
}

export default async function SellerHomePage() {
  const result = await load();
  if ('redirectTo' in result) redirect(result.redirectTo);
  if ('message' in result) return <MessageView>{result.message}</MessageView>;

  const { me } = result;
  if (me.mustChangePassword) redirect(SELLER_PASSWORD_STEP);
  // A seller that is not ACTIVE (suspended, waiting for review, refused) sees the banner and nothing else.
  if (me.seller.status !== 'ACTIVE') {
    return <MessageView>{me.seller.status === 'SUSPENDED' ? SELLER_SUSPENDED : SELLER_NOT_ACTIVE}</MessageView>;
  }

  const waiting = await enquiriesLine();

  return (
    <>
      <header>
        <p className="text-sm font-semibold text-muted">{me.seller.code}</p>
        <h1 className="text-2xl font-bold text-ink">{me.seller.name}</h1>
        <p className="mt-1 text-muted">You are signed in as {me.role === 'OWNER' ? 'owner' : 'member'}.</p>
      </header>
      <p className="text-ink">Add listings, change your products, and keep your stock up to date.</p>
      {waiting && (
        <p>
          {/* A full page load, as every way into the enquiries (components/seller/fresh-document). */}
          <a href={SELLER_ENQUIRIES_PATH} className={linkStyles}>
            {waiting}
          </a>
        </p>
      )}
      <div>
        <ButtonLink href={SELLER_PRODUCTS_PATH} size="sm">
          Your products
        </ButtonLink>
      </div>
    </>
  );
}
