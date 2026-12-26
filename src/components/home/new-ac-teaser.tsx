import Link from 'next/link';
import { Container } from '@/components/site/container';
import { AC_TYPES, AcTypeTileSoon, NEW_AC_CONTACT_HREF } from '@/components/shop/coming-soon';
import { buttonStyles } from '@/components/ui/button';

/**
 * Home, in place of "New ACs for every space" while the AC shop is closed (src/lib/shop-mode.ts): the four AC types
 * as drawings with a "Soon" chip, and the way to ask about an AC today. No product, price or seller is shown.
 */
export function MarketplaceTeaser() {
  return (
    <section aria-labelledby="marketplace-heading" className="reveal py-8 sm:py-12">
      <Container>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold tracking-[0.14em] text-cool uppercase">Coming soon</p>
            <h2 id="marketplace-heading" className="mt-2 text-[clamp(30px,3.6vw,48px)]">
              The ESS AC Marketplace
            </h2>
            <p className="mt-2 max-w-[60ch] text-lg text-muted">
              Split, window, cassette and floor-standing ACs from checked sellers, all in one place. Need an AC now? We can help you choose one today.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/shop" className={buttonStyles({ variant: 'glass' })}>
              See what&apos;s coming
            </Link>
            <Link href={NEW_AC_CONTACT_HREF} className={buttonStyles()}>
              Ask about a new AC
            </Link>
          </div>
        </div>

        <ul aria-label="AC types coming to the marketplace" className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {AC_TYPES.map((t) => (
            <li key={t.kind}>
              <AcTypeTileSoon kind={t.kind} label={t.label} className="h-full" />
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
