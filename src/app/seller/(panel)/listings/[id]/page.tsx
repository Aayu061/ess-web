import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ListingStatusBadge } from '@/components/admin/listing-review';
import { buttonStyles } from '@/components/ui/button';
import { WithdrawButton } from '@/components/seller/listing-controls';
import { ListingForm } from '@/components/seller/listing-form';
import { ClosedNotice, ListingSummary, ReadOnlyNotice, SellerMessage, loadSellerPage, orNull, pageLinkStyles } from '@/components/seller/listings-view';
import { SELLER_LISTING_TEXT, SELLER_PRODUCTS_PATH, canReuse, isOpen, isRevisionId, sellerListingActions, sellerProductHref, sellerReuseHref, type SellerRevision } from '@/lib/seller/listings';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Listing' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const titleOf = (rev: SellerRevision) => {
  const name = rev.payload.name ?? rev.live?.name;
  return typeof name === 'string' && name.trim() ? name : rev.kind === 'NEW' ? 'New listing' : 'Change';
};

/**
 * /seller/listings/<id>: the seller's own draft opens its form (save, send for review, withdraw); a listing waiting for
 * review shows what changes and Withdraw; anything else, and any ESS draft, is read-only. Another seller's id is 404.
 */
export default async function SellerListingPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const id = (await params).id;
  if (!isRevisionId(id)) notFound();
  const added = (await searchParams).added === '1';
  const result = await loadSellerPage(() => orNull(sellerRequest<SellerRevision>('GET', `/listings/${id}`)));
  if (!result.ok) return <SellerMessage title="Listing">{result.message}</SellerMessage>;
  const rev = result.data;
  if (!rev) notFound();

  const actions = sellerListingActions(rev, result.notice === null);
  const essDraft = rev.authorKind === 'STAFF' && isOpen(rev.status);

  return (
    <>
      <a href={rev.kind === 'CHANGE' ? sellerProductHref(rev.productId) : SELLER_PRODUCTS_PATH} className={`self-start ${pageLinkStyles}`}>
        {rev.kind === 'CHANGE' ? 'Back to the product' : 'Your products'}
      </a>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold wrap-anywhere text-ink">{titleOf(rev)}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
          <ListingStatusBadge status={rev.status} closed={rev.closedByEss} />
          <span>{rev.kind === 'NEW' ? 'New listing' : 'Change to a live product'}</span>
        </div>
      </header>
      <ReadOnlyNotice notice={result.notice} />
      {essDraft && (
        <p role="note" className="p-card rounded-[24px] p-4 font-semibold text-ink sm:p-5">
          {SELLER_LISTING_TEXT.essDraft}
        </p>
      )}
      {rev.closedByEss && <ClosedNotice reason={rev.reviewReason} />}
      {actions.includes('edit') ? (
        <ListingForm mode="draft" revision={rev} added={added} sellerCode={result.me.seller.code} sellerName={result.me.seller.name} />
      ) : (
        <>
          <ListingSummary revision={rev} />
          {actions.includes('withdraw') && <WithdrawButton id={rev.id} />}
          {canReuse(rev, result.notice === null) && (
            <div>
              <a href={sellerReuseHref(rev)} className={buttonStyles({ size: 'sm' })}>
                Use these details in a new draft
              </a>
            </div>
          )}
        </>
      )}
    </>
  );
}
