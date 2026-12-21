import type { Metadata } from 'next';
import { ButtonLink } from '@/components/ui/button';
import { ReadOnlyNotice, SellerMessage, SellerNewListings, SellerProductsTable, loadSellerPage } from '@/components/seller/listings-view';
import { SELLER_NEW_LISTING_PATH, type ProductSummary, type SellerRevision } from '@/lib/seller/listings';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Products' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

const HIDDEN_NEW: ReadonlyArray<SellerRevision['status']> = ['APPROVED', 'WITHDRAWN'];

/**
 * /seller/products: the seller's live products (taken-down ones too) with price, stock and status, and the new
 * listings that are not live yet. Read per request; a seller that is not active sees the same list, read-only.
 */
export default async function SellerProductsPage() {
  const result = await loadSellerPage(async () => {
    const [products, listings] = await Promise.all([
      sellerRequest<{ products: ProductSummary[] }>('GET', '/products'),
      sellerRequest<{ revisions: SellerRevision[] }>('GET', '/listings?page=0'),
    ]);
    return { products: products.products, fresh: listings.revisions.filter((r) => r.kind === 'NEW' && !HIDDEN_NEW.includes(r.status)) };
  });
  if (!result.ok) return <SellerMessage title="Your products">{result.message}</SellerMessage>;
  const { products, fresh } = result.data;
  const active = result.notice === null;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">Your products</h1>
        {active && (
          <ButtonLink href={SELLER_NEW_LISTING_PATH} size="sm">
            Start a new listing
          </ButtonLink>
        )}
      </header>
      <ReadOnlyNotice notice={result.notice} />
      {products.length > 0 ? (
        <SellerProductsTable products={products} />
      ) : (
        <div className="glass rounded-[24px] p-6 text-ink">
          <p className="text-lg font-bold">No live products yet</p>
          <p className="mt-1 text-muted">A listing shows here once ESS approves it.</p>
        </div>
      )}
      {fresh.length > 0 && (
        <section aria-labelledby="new-heading" className="flex flex-col gap-3">
          <h2 id="new-heading" className="text-lg font-bold text-ink">
            New listings
          </h2>
          <SellerNewListings revisions={fresh} />
        </section>
      )}
    </>
  );
}
