import { PageNotes } from '@/components/site/footnote';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageBanner } from '@/components/site/page-banner';
import { Container } from '@/components/site/container';
import { ShopBrowser } from '@/components/shop/shop-browser';
import { BillSaver } from '@/components/shop/bill-saver';
import { ShopComingSoon } from '@/components/shop/coming-soon';
import { Skeleton } from '@/components/ui/skeleton';
import { FALLBACK_HERO, FALLBACK_IDENTITY, getProducts, getSiteBasics } from '@/lib/data';
import { SHOP_OPEN } from '@/lib/shop-mode';

export const metadata: Metadata = SHOP_OPEN
  ? {
      title: 'New ACs: split, window, cassette and tower',
      description: 'Buy new split, window, cassette and floor-standing ACs in Mumbai, Thane and Navi Mumbai. Prices include GST; the seller is shown on every AC.',
      alternates: { canonical: '/shop' },
    }
  : {
      title: 'AC Marketplace: coming soon',
      description: 'The ESS AC marketplace is coming soon: split, window, cassette and floor-standing ACs from checked sellers. Need an AC now? Call or WhatsApp ESS.',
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

/** Closed shop (src/lib/shop-mode.ts): only the business's own contact details are read, never a product. */
async function ComingSoonPage() {
  const { identity } = await getSiteBasics().catch(() => ({ identity: FALLBACK_IDENTITY, hero: FALLBACK_HERO }));
  return (
    <>
      <PageBanner
        title="AC Marketplace"
        intro="Coming soon: new ACs from checked sellers, all in one place."
        crumbs={[{ href: '/shop', label: 'AC Marketplace' }]}
      />
      <ShopComingSoon identity={identity} />
    </>
  );
}

export default async function ShopPage() {
  if (!SHOP_OPEN) return <ComingSoonPage />;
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
