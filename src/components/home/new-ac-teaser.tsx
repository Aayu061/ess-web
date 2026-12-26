import Link from 'next/link';
import { Container } from '@/components/site/container';
import { ProductArt } from '@/components/shop/product-art';
import { buttonStyles } from '@/components/ui/button';

/** The types in the model list (src/data/ac-models.json), drawn: never a product photo. */
const TYPES = [
  { kind: 'split', label: 'Split' },
  { kind: 'window', label: 'Window' },
] as const;

/**
 * Home, in place of "New ACs for every space" while the AC shop is closed (src/lib/shop-mode.ts): the way to the AC
 * model list on /shop. No product, price or supplier is shown.
 */
export function NewAcTeaser() {
  return (
    <section aria-labelledby="new-acs-heading" className="reveal py-8 sm:py-12">
      <Container>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="new-acs-heading" className="text-[clamp(30px,3.6vw,48px)]">
              New ACs
            </h2>
            <p className="mt-2 max-w-[60ch] text-lg text-muted">Choose a model and ask us for a price. We sell it, deliver it and install it.</p>
          </div>
          <Link href="/shop" className={buttonStyles()}>
            Choose a model
          </Link>
        </div>

        <ul aria-label="AC types in our list" className="mt-6 grid grid-cols-2 gap-4 lg:max-w-[760px]">
          {TYPES.map((t) => (
            <li key={t.kind} className="glass overflow-hidden rounded-3xl text-ink">
              <div aria-hidden="true">
                <ProductArt product={{ name: t.kind, imageUrl: null }} sizes="(max-width: 760px) 45vw, 380px" className="aspect-[3/2]" />
              </div>
              <p className="px-4 py-3 font-bold">{t.label}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
