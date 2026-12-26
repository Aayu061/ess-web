import { PageNotes } from '@/components/site/footnote';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageBanner } from '@/components/site/page-banner';
import { Container } from '@/components/site/container';
import { ShopBrowser } from '@/components/shop/shop-browser';
import { BillSaver } from '@/components/shop/bill-saver';
import { ClosedShop } from '@/components/shop/closed-shop';
import { Skeleton } from '@/components/ui/skeleton';
import { FALLBACK_HERO, FALLBACK_IDENTITY, getProducts, getPublicAcModels, getSiteBasics } from '@/lib/data';
import { SHOP_OPEN } from '@/lib/shop-mode';

export const metadata: Metadata = SHOP_OPEN
  ? {
      title: 'New ACs: split, window, cassette and tower',
      description: 'Buy new split, window, cassette and floor-standing ACs in Mumbai, Thane and Navi Mumbai. Prices include GST; the seller is shown on every AC.',
      alternates: { canonical: '/shop' },
    }
  : {
      title: 'New ACs',
      description: 'New split and window ACs in Mumbai, Thane and Navi Mumbai. Choose a model and ask us for a price. We sell it, deliver it and install it.',
      alternates: { canonical: '/shop' },
    };

function GridSkeleton() {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-96 rounded-3xl" />
      ))}
    </div>
  );
}

/** Closed shop (src/lib/shop-mode.ts): only the business's own contact details and AC list are read, never a product. */
async function ModelListPage() {
  const [{ identity }, models] = await Promise.all([
    getSiteBasics().catch(() => ({ identity: FALLBACK_IDENTITY, hero: FALLBACK_HERO })),
    getPublicAcModels(),
  ]);
  return (
    <>
      <PageBanner
        title="New ACs"
        intro="Choose a model and ask us for a price. We sell it, deliver it and install it."
        crumbs={[{ href: '/shop', label: 'New ACs' }]}
      />
      <ClosedShop identity={identity} models={models} />
    </>
  );
}

export default async function ShopPage() {
  if (!SHOP_OPEN) return <ModelListPage />;
  const products = await getProducts();
  return (
    <>
      <PageBanner
        title="New ACs"
        intro="Prices include GST. Sold by Extreme Sales & Services unless shown otherwise."
        crumbs={[{ href: '/shop', label: 'Shop ACs' }]}
      />
      <Container className="py-8 sm:py-12">
        <Suspense fallback={<GridSkeleton />}>
          <ShopBrowser products={products} />
        </Suspense>
        <BillSaver />
      </Container>
      <PageNotes ids={['acPrice']} />
    </>
  );
}
