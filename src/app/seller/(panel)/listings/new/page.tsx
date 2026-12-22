import type { Metadata } from 'next';
import Link from 'next/link';
import { ListingForm } from '@/components/seller/listing-form';
import { ReadOnlyNotice, SellerMessage, linkStyles, loadSellerPage } from '@/components/seller/listings-view';
import { SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';

export const metadata: Metadata = { title: 'New listing' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

/** /seller/listings/new: a new listing, saved as a draft (ESS approves it). A seller that is not active gets no form. */
export default async function SellerNewListingPage() {
  const result = await loadSellerPage(async () => null);
  if (!result.ok) return <SellerMessage title="New listing">{result.message}</SellerMessage>;
  return (
    <>
      <Link href={SELLER_PRODUCTS_PATH} className={linkStyles}>
        Your products
      </Link>
      <h1 className="text-2xl font-bold text-ink">New listing</h1>
      {result.notice ? <ReadOnlyNotice notice={result.notice} /> : <ListingForm mode="create" sellerCode={result.me.seller.code} sellerName={result.me.seller.name} />}
    </>
  );
}
