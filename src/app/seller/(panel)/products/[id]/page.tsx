import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductControls } from '@/components/seller/listing-controls';
import { ListingForm } from '@/components/seller/listing-form';
import { LiveDetails, ReadOnlyNotice, SellerHistory, SellerMessage, linkStyles, loadSellerPage, orNull } from '@/components/seller/listings-view';
import { formatInr } from '@/lib/format';
import { SELLER_LISTING_TEXT, SELLER_PRODUCTS_PATH, productLabels, sellerChangeHref, sellerListingHref, type ProductSummary, type SellerRevision } from '@/lib/seller/listings';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Product' };

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const decode = (id: string) => {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};

/**
 * /seller/products/<id>: the live version, stock, take down / put back, start a change (?change=1 opens the form) and
 * the approval history. PYS has no "one product" read for sellers, so the list is read and the product found in it:
 * another seller's id is simply not there (not found). The live details come with the history (each revision carries
 * the live listing). A product ESS took down has no Put back; an ESS draft in progress offers no change.
 */
export default async function SellerProductPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const id = decode((await params).id);
  const wantsChange = (await searchParams).change === '1';
  const result = await loadSellerPage(async () => {
    const [list, history] = await Promise.all([
      sellerRequest<{ products: ProductSummary[] }>('GET', '/products'),
      orNull(sellerRequest<{ revisions: SellerRevision[] }>('GET', `/products/${encodeURIComponent(id)}/history`)),
    ]);
    return { product: list.products.find((p) => p.productId === id) ?? null, revisions: history?.revisions ?? [] };
  });
  if (!result.ok) return <SellerMessage title="Product">{result.message}</SellerMessage>;
  const { product, revisions } = result.data;
  if (!product) notFound();

  const active = result.notice === null;
  const live = revisions.find((r) => r.live)?.live ?? null;
  const open = product.openRevision;
  const essDraft = open?.authorKind === 'STAFF';
  const canChange = active && !open && live !== null;
  const name = product.name ?? product.productId;

  return (
    <>
      <Link href={SELLER_PRODUCTS_PATH} className={linkStyles}>
        Your products
      </Link>
      <header>
        <h1 className="text-2xl font-bold break-words text-ink">{name}</h1>
        <p className="mt-1 text-muted tabular-nums">
          {product.price === null || product.price === 0 ? 'Price on request' : formatInr(product.price)} · {productLabels(product).join(' · ')}
        </p>
      </header>
      <ReadOnlyNotice notice={result.notice} />

      {essDraft && (
        <p role="note" className="glass rounded-[24px] p-4 font-semibold text-ink sm:p-5">
          {SELLER_LISTING_TEXT.essDraft}
        </p>
      )}
      {open && !essDraft && (
        <div className="glass flex flex-col gap-2 rounded-[24px] p-4 text-ink sm:p-5">
          <p className="font-semibold">{open.status === 'SUBMITTED' ? 'Your change is waiting for review.' : 'You have a change in progress.'}</p>
          <Link href={sellerListingHref(open.id)} className={linkStyles}>
            Open the change
          </Link>
        </div>
      )}

      {canChange && wantsChange ? (
        <section aria-labelledby="change-heading" className="flex flex-col gap-3">
          <h2 id="change-heading" className="text-lg font-bold text-ink">
            Start a change
          </h2>
          <ListingForm mode="change" productId={product.productId} live={live} sellerCode={result.me.seller.code} sellerName={result.me.seller.name} />
        </section>
      ) : (
        <>
          {active ? (
            <ProductControls productId={product.productId} stock={product.stock} isPublished={product.isPublished} takenDownBy={product.takenDownBy} />
          ) : (
            !product.isPublished && product.takenDownBy === 'STAFF' && <p className="font-semibold text-heat-text">{SELLER_LISTING_TEXT.takenDownByEss}</p>
          )}
          {canChange && (
            <div className="glass flex flex-col gap-2 rounded-[24px] p-4 text-ink sm:p-5">
              <p className="text-muted">A change is saved as a draft. Nothing changes on the website until ESS approves it.</p>
              <Link href={sellerChangeHref(product.productId)} className={linkStyles}>
                Start a change
              </Link>
            </div>
          )}
          {live && <LiveDetails live={live} />}
        </>
      )}

      <section aria-labelledby="history-heading" className="flex flex-col gap-3">
        <h2 id="history-heading" className="text-lg font-bold text-ink">
          History
        </h2>
        <SellerHistory revisions={revisions} />
      </section>
    </>
  );
}
