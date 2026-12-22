import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ListingForm } from '@/components/seller/listing-form';
import { ReadOnlyNotice, SellerMessage, linkStyles, loadSellerPage, orNull } from '@/components/seller/listings-view';
import { SELLER_PRODUCTS_PATH, canReuse, isRevisionId, type SellerRevision } from '@/lib/seller/listings';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'New listing' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

/** /seller/listings/new: a new listing, saved as a draft (ESS approves it). A seller that is not active gets no form. */
export default async function SellerNewListingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // ?from=<listing id>: "Use these details in a new draft", from a finished new listing of this seller
  const { from } = await searchParams;
  if (from !== undefined && !isRevisionId(from)) notFound();
  const result = await loadSellerPage(() => (from ? orNull(sellerRequest<SellerRevision>('GET', `/listings/${from}`)) : Promise.resolve(null)));
  if (!result.ok) return <SellerMessage title="New listing">{result.message}</SellerMessage>;
  const earlier = result.data;
  if (from && result.notice === null && !(earlier && earlier.kind === 'NEW' && canReuse(earlier, true))) notFound();
  return (
    <>
      <Link href={SELLER_PRODUCTS_PATH} className={linkStyles}>
        Your products
      </Link>
      <h1 className="text-2xl font-bold text-ink">New listing</h1>
      {result.notice ? <ReadOnlyNotice notice={result.notice} /> : <ListingForm mode="create" reuse={earlier?.payload} sellerCode={result.me.seller.code} sellerName={result.me.seller.name} />}
    </>
  );
}
