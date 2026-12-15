import { PageNotes } from '@/components/site/footnote';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageBanner } from '@/components/site/page-banner';
import { Container } from '@/components/site/container';
import { EnquiryFlow } from '@/components/enquiry/enquiry-flow';
import { Skeleton } from '@/components/ui/skeleton';
import { redirect } from 'next/navigation';
import { FALLBACK_HERO, FALLBACK_IDENTITY, getContentBlocks, getProducts, getSiteBasics } from '@/lib/data';
import { HANDOVER_BLOCK_KEY, handoverIncludesEmail } from '@/lib/handover';
import { SHOP_OPEN } from '@/lib/shop-mode';

export const metadata: Metadata = {
  title: 'Your AC enquiry',
  description: 'Ask for prices on several new ACs in one enquiry. The seller confirms the final price and stock.',
  robots: { index: false },
  alternates: { canonical: '/enquiry' },
};

export default async function EnquiryPage() {
  // Closed shop: the AC enquiry list has nothing to list (next.config.ts redirects first; this is the second line).
  if (!SHOP_OPEN) redirect('/shop');
  const [products, basics, handover] = await Promise.all([
    getProducts()
      .then((list) => ({ list, known: true }))
      .catch(() => ({ list: [], known: false })),
    getSiteBasics().catch(() => ({ identity: FALLBACK_IDENTITY, hero: FALLBACK_HERO })),
    // What the sellers are told comes from PYS; if it cannot be read, the consent names the email as shared.
    getContentBlocks([HANDOVER_BLOCK_KEY]).then((b) => b[HANDOVER_BLOCK_KEY]).catch(() => undefined),
  ]);
  return (
    <>
      <PageBanner
        title="Your AC enquiry"
        intro="Ask about several ACs at once. We check your enquiry, then the seller sends you a price."
        crumbs={[{ href: '/shop', label: 'Shop ACs' }, { href: '/enquiry', label: 'Enquiry' }]}
      />
      <Container className="max-w-[880px] py-8 sm:py-12">
        <Suspense fallback={<Skeleton className="h-96 rounded-[30px]" />}>
          <EnquiryFlow products={products.list} productsKnown={products.known} phone={basics.identity.phone} shareEmail={handoverIncludesEmail(handover)} />
        </Suspense>
      </Container>
      <PageNotes ids={['acPrice']} />
    </>
  );
}
