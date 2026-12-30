import type { Metadata } from 'next';
import { buttonStyles } from '@/components/ui/button';
import { Pager, ReadOnlyNotice, SellerMessage, SellerNewListings, SellerProductsTable, loadSellerPage } from '@/components/seller/listings-view';
import { SELLER_NEW_LISTING_PATH, pageNumber, sellerProductsHref, type ProductSummary, type SellerRevision } from '@/lib/seller/listings';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Products' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

/**
 * /seller/products: the seller's live products (taken-down ones too) with price, stock and status, and the new
 * listings that are not live. PYS sends both lists in pages (?page= and ?new=), so nothing is cut off. Read per request;
 * a seller that is not active sees the same lists, read-only.
 */
export default async function SellerProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const page = pageNumber(search.page);
  const newPage = pageNumber(search.new);
  const result = await loadSellerPage(async () => {
    const [products, listings] = await Promise.all([
      sellerRequest<{ products: ProductSummary[]; hasMore?: boolean }>('GET', `/products?page=${page}`),
      sellerRequest<{ revisions: SellerRevision[]; hasMore?: boolean }>('GET', `/listings?view=new&page=${newPage}`),
    ]);
    return {
      products: products.products,
      moreProducts: products.hasMore === true,
      // PYS filters (view=new); checked again so an older PYS never shows a live listing here
      fresh: listings.revisions.filter((r) => r.kind === 'NEW' && r.status !== 'APPROVED'),
      moreNew: listings.hasMore === true,
    };
  });
  if (!result.ok) return <SellerMessage title="Your products">{result.message}</SellerMessage>;
  const { products, moreProducts, fresh, moreNew } = result.data;
  const active = result.notice === null;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">Your products</h1>
        {active && (
          <a href={SELLER_NEW_LISTING_PATH} className={buttonStyles({ size: 'sm' })}>
            Start a new listing
          </a>
        )}
      </header>
      <ReadOnlyNotice notice={result.notice} />
      {products.length > 0 ? (
        <SellerProductsTable products={products} />
      ) : page > 0 ? (
        <p className="text-muted">There are no products on this page.</p>
      ) : (
        <div className="p-card rounded-[24px] p-6 text-ink">
          <p className="text-lg font-bold">No live products yet</p>
          <p className="mt-1 text-muted">A listing shows here once ESS approves it.</p>
        </div>
      )}
      <Pager fullLoad label="Product pages" page={page} hasMore={moreProducts} href={(n) => sellerProductsHref(n, newPage)} />
      {(fresh.length > 0 || newPage > 0) && (
        <section aria-labelledby="new-heading" className="flex flex-col gap-3">
          <h2 id="new-heading" className="text-lg font-bold text-ink">
            New listings
          </h2>
          {fresh.length > 0 ? <SellerNewListings revisions={fresh} /> : <p className="text-muted">There are no new listings on this page.</p>}
          <Pager fullLoad label="New listing pages" page={newPage} hasMore={moreNew} href={(n) => sellerProductsHref(page, n)} back="Newer" next="Older" />
        </section>
      )}
    </>
  );
}
