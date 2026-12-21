import type { Metadata } from 'next';
import Link from 'next/link';
import { ListingForm } from '@/components/seller/listing-form';
import { ReadOnlyNotice, SellerMessage, linkStyles, loadSellerPage } from '@/components/seller/listings-view';
import { SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';

export const metadata: Metadata = { title: 'New listing' };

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
