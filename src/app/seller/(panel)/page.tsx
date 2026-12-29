import type { Metadata } from 'next';
import { redirect, unstable_rethrow } from 'next/navigation';
import { Alert } from '@/components/admin/alert';
import { SellerHomeView } from '@/components/seller/home-view';
import { SELLER_ACTIVITY_PATH } from '@/lib/seller/activity';
import { SELLER_COMPANY_PATH } from '@/lib/seller/company';
import type { SellerEnquiryPage } from '@/lib/seller/enquiries';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { NOT_AVAILABLE, SELLER_NOT_ACTIVE, SELLER_SUSPENDED } from '@/lib/seller/messages';
import { getSellerInsights } from '@/lib/seller/insights';
import { SELLER_MESSAGES_PATH, type SellerNotificationPage } from '@/lib/seller/messages-page';
import { getSellerOverview } from '@/lib/seller/overview';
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

/** A message view: the page still has its one heading. */
function MessageView({ children }: { children: string }) {
  return (
    <>
      <h1 className="text-2xl font-bold text-ink">Seller area</h1>
      <div className="p-card p-2">
        <Alert>{children}</Alert>
      </div>
    </>
  );
}

/** A list read for Home: null on any failure, so its panel says it could not load. A redirect (and Next's own signals) goes on. */
async function orNull<T>(path: string): Promise<T | null> {
  try {
    return await sellerRequest<T>('GET', path);
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

export default async function SellerHomePage() {
  const result = await load();
  if ('redirectTo' in result) redirect(result.redirectTo);
  if ('message' in result) return <MessageView>{result.message}</MessageView>;

  const { me } = result;
  if (me.mustChangePassword) redirect(SELLER_PASSWORD_STEP);
  // A seller that is not ACTIVE (suspended, waiting for review, refused): the banner and the pages it can read, no numbers.
  if (me.seller.status !== 'ACTIVE') {
    return (
      <>
        <MessageView>{me.seller.status === 'SUSPENDED' ? SELLER_SUSPENDED : SELLER_NOT_ACTIVE}</MessageView>
        <ul className="flex flex-wrap gap-x-6">
          {[
            { href: SELLER_MESSAGES_PATH, label: 'Messages' },
            { href: SELLER_ACTIVITY_PATH, label: 'Activity' },
            { href: SELLER_COMPANY_PATH, label: 'Company details' },
          ].map((l) => (
            <li key={l.href}>
              <a href={l.href} className="p-link-page inline-flex min-h-11 items-center">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const [overview, insights, waiting, messages] = await Promise.all([
    getSellerOverview(),
    getSellerInsights(),
    orNull<SellerEnquiryPage>('/enquiries?tab=waiting&page=1'),
    orNull<SellerNotificationPage>('/notifications?page=1'),
  ]);

  return (
    <div className="p-seller-home">
      <header className="mb-4">
        <h1 className="text-[clamp(28px,4vw,40px)] font-bold wrap-anywhere text-ink">Hello, {me.seller.name}</h1>
        <p className="mt-1 text-muted">
          {me.seller.code}. You are signed in as {me.role === 'OWNER' ? 'owner' : 'member'}.
        </p>
      </header>
      <SellerHomeView overview={overview} insights={insights} waiting={waiting?.enquiries ?? null} messages={messages?.messages ?? null} />
    </div>
  );
}
