import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SellerDetailScreen } from '@/components/admin/sellers-view';
import { loadAdmin } from '@/lib/admin/guard';
import { isEssAdmin } from '@/lib/admin/nav';
import { adminRequest, getMe } from '@/lib/admin/pys-admin';
import { canInviteSellerUser, sellerHref, type AdminSeller, type SellerUserView } from '@/lib/admin/sellers';
import { SellerUserLinkProvider, SellerUsers } from './seller-users';

export const metadata: Metadata = { title: 'Seller' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The seller's users, for ESS Admin only (PYS refuses everyone else). Read per request, never cached.
 * Only the list is read here: an invite or reissue link exists only in the browser after the button is pressed.
 */
async function SellerUsersSection({ params }: { params: Params }) {
  const raw = (await params).id;
  const id = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();
  if (!UUID.test(id)) return null;
  const page = sellerHref(id);
  const me = await loadAdmin(getMe(), page);
  // PYS not reachable on a refresh: keep the section (and an on-screen link) in place and say the list did not load.
  if (!me.ok) {
    return (
      <div className="mt-6 max-w-4xl">
        <SellerUsers sellerId={id} users={[]} canInvite={false} loadFailed />
      </div>
    );
  }
  if (!isEssAdmin(me.data.roles)) return null;
  const result = await loadAdmin(
    Promise.all([adminRequest<AdminSeller>('GET', `/sellers/${id}`), adminRequest<{ users: SellerUserView[] }>('GET', `/sellers/${id}/users`)]),
    page,
  );
  // The same element in the same place whether or not the list loaded: after an invite or reissue the page refreshes,
  // and a failed refresh must not unmount SellerUsers (the one-time link lives in its state).
  if (!result.ok) {
    return (
      <div className="mt-6 max-w-4xl">
        <SellerUsers sellerId={id} users={[]} canInvite={false} loadFailed />
      </div>
    );
  }
  const [seller, { users }] = result.data;
  return (
    <div className="mt-6 max-w-4xl">
      <SellerUsers sellerId={id} users={users} canInvite={canInviteSellerUser(seller, me.data.roles, users)} />
    </div>
  );
}

/**
 * /admin/sellers/<id>: one seller, read per request inside <Suspense>; an unknown id shows the admin "not found".
 * F-1: the one-time invite / reissue link is held by SellerUserLinkProvider OUTSIDE the <Suspense>, so the refresh after
 * an invite (which renders the Seller users section again) cannot take the link off the screen before Done.
 */
export default function AdminSellerPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <>
      <Link href="/admin/sellers" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All sellers
      </Link>
      <SellerUserLinkProvider>
        <Suspense
          fallback={
            <p role="status" className="text-muted">
              Loading the seller…
            </p>
          }
        >
          <SellerDetailScreen params={params} searchParams={searchParams} />
          <SellerUsersSection params={params} />
        </Suspense>
      </SellerUserLinkProvider>
    </>
  );
}
