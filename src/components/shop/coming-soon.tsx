import Link from 'next/link';
import { BadgeCheck, LayoutGrid, MessageSquareText, Phone, Store } from 'lucide-react';
import { Container } from '@/components/site/container';
import { WhatsAppIcon } from '@/components/site/whatsapp-icon';
import { ProductArt } from '@/components/shop/product-art';
import { buttonStyles } from '@/components/ui/button';
import type { AcKind } from '@/lib/ac-kind';
import { cn } from '@/lib/cn';
import type { BusinessIdentity } from '@/lib/pys/types';
import { NEW_AC_TOPIC } from '@/lib/shop-mode';

/** The four AC types, drawn (never a product photo): the marketplace's shelves, waiting to be filled. */
export const AC_TYPES: ReadonlyArray<{ kind: AcKind; label: string }> = [
  { kind: 'split', label: 'Split' },
  { kind: 'window', label: 'Window' },
  { kind: 'cassette', label: 'Cassette' },
  { kind: 'tower', label: 'Floor-standing' },
];

const COMING = [
  {
    icon: LayoutGrid,
    title: 'Every type of AC',
    text: 'Split, window, cassette and floor-standing ACs for homes, shops and offices.',
  },
  {
    icon: BadgeCheck,
    title: 'Checked sellers',
    text: "ESS checks every seller and every listing before it goes live. The seller's name is shown on every AC.",
  },
  {
    icon: MessageSquareText,
    title: 'One enquiry, real prices',
    text: "Ask about several ACs at once. We check your enquiry, then the seller sends you a price. You don't pay online.",
  },
] as const;

export const NEW_AC_CONTACT_HREF = `/contact?topic=${NEW_AC_TOPIC}`;

function contactLinks(identity: Pick<BusinessIdentity, 'phone' | 'whatsapp'>) {
  return {
    tel: `tel:${identity.phone.replace(/[^+\d]/g, '')}`,
    wa: `https://wa.me/${(identity.whatsapp ?? identity.phone).replace(/\D/g, '')}`,
  };
}

/** One AC-type tile: the drawing in a glass card with a "Soon" chip. */
export function AcTypeTileSoon({ kind, label, className }: { kind: AcKind; label: string; className?: string }) {
  return (
    <div className={cn('glass relative overflow-hidden rounded-3xl text-ink', className)}>
      <ProductArt product={{ name: kind, imageUrl: null }} sizes="(max-width: 760px) 40vw, 20vw" className="aspect-[3/2]" />
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <span className="font-bold">{label}</span>
        <span className="rounded-full bg-cool/12 px-2.5 py-1 text-xs font-bold tracking-wide text-cool uppercase">Soon</span>
      </div>
    </div>
  );
}

/**
 * /shop while the AC marketplace is closed (src/lib/shop-mode.ts): what is coming, how to buy an AC today, and the
 * dealer interest link. Uses only the business's own contact details; no product data is read.
 */
export function ShopComingSoon({ identity }: { identity: Pick<BusinessIdentity, 'phone' | 'whatsapp'> }) {
  const { tel, wa } = contactLinks(identity);
  return (
    <Container className="space-y-6 py-8 sm:space-y-8 sm:py-12">
      {/* Hero: the promise, the main way to ask, and the four AC types. */}
      <section aria-labelledby="soon-heading" className="glass-strong grid gap-8 rounded-[30px] p-6 text-ink sm:p-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
        <div>
          <p className="text-sm font-bold tracking-[0.14em] text-cool uppercase">ESS AC Marketplace · Coming soon</p>
          <h2 id="soon-heading" className="mt-3 text-[clamp(30px,4.2vw,54px)] leading-[1.05]">
            A better way to buy a new AC is on its way.
          </h2>
          <p className="mt-4 max-w-[52ch] text-[clamp(16px,1.3vw,19px)] text-muted">
            Compare split, window, cassette and floor-standing ACs from checked sellers, all in one place. We&apos;re getting it ready now.
          </p>
          {/* data-page-cta (here and on the two boxes below): the floating contact buttons stay out of the way while
              the page's own buttons are on screen (floating-contact.tsx). */}
          <div data-page-cta className="mt-6 flex flex-wrap gap-3 max-[760px]:flex-col">
            <Link href={NEW_AC_CONTACT_HREF} className={buttonStyles({ size: 'lg' })}>
              Ask us about a new AC
            </Link>
            <a href={wa} target="_blank" rel="noopener noreferrer" className={buttonStyles({ variant: 'glass', size: 'lg' })}>
              <WhatsAppIcon className="size-5" />
              WhatsApp us
            </a>
          </div>
          <p className="mt-4 text-muted">
            Or call{' '}
            <a href={tel} className="tabular font-semibold text-ink hover:text-cool">
              {identity.phone}
            </a>
          </p>
        </div>
        <ul aria-label="AC types coming to the marketplace" className="grid grid-cols-2 gap-4 max-[760px]:-mx-1 max-[760px]:flex max-[760px]:snap-x max-[760px]:overflow-x-auto max-[760px]:px-1 max-[760px]:pb-2">
          {AC_TYPES.map((t, i) => (
            <li key={t.kind} className={cn('soon-tile max-[760px]:w-[42vw] max-[760px]:shrink-0 max-[760px]:snap-start', i % 2 === 1 && 'lg:translate-y-6')} style={{ animationDelay: `${i * 0.6}s` }}>
              <AcTypeTileSoon kind={t.kind} label={t.label} />
            </li>
          ))}
        </ul>
      </section>

      {/* What's coming. data-float-aside: on phones the floating contact buttons step aside while these cards are on
          screen, so they never pass over the card headings or text (floating-contact.tsx). */}
      <section data-float-aside aria-labelledby="coming-heading" className="reveal">
        <h2 id="coming-heading" className="sr-only">
          What&apos;s coming
        </h2>
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {COMING.map(({ icon: Icon, title, text }) => (
            <li key={title} className="glass rounded-3xl p-6 text-ink">
              <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-cool/12 text-cool">
                <Icon aria-hidden="true" size={22} />
              </span>
              <h3 className="mt-4 text-xl">{title}</h3>
              <p className="mt-2 text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Buying today: ESS still sells and fits ACs. */}
      <section data-page-cta aria-labelledby="now-heading" className="reveal glass-strong flex flex-wrap items-center justify-between gap-6 rounded-[30px] p-6 text-ink sm:p-8">
        <div className="max-w-[54ch]">
          <h2 id="now-heading" className="text-[clamp(24px,2.6vw,34px)]">
            Need an AC now?
          </h2>
          <p className="mt-2 text-muted">Our team can help you choose an AC today, and fit it too.</p>
          <p className="mt-3 text-sm text-muted">
            Already have an AC?{' '}
            <Link href="/book" className="font-semibold text-cool hover:underline">
              Book a service
            </Link>{' '}
            ·{' '}
            <Link href="/amc" className="font-semibold text-cool hover:underline">
              See AMC plans
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-3 max-[760px]:w-full max-[760px]:flex-col">
          <a href={tel} className={buttonStyles({ size: 'md' })}>
            <Phone aria-hidden="true" size={18} />
            Call us
          </a>
          <a href={wa} target="_blank" rel="noopener noreferrer" className={buttonStyles({ variant: 'glass', size: 'md' })}>
            <WhatsAppIcon className="size-5" />
            WhatsApp
          </a>
          <Link href={NEW_AC_CONTACT_HREF} className={buttonStyles({ variant: 'glass', size: 'md' })}>
            Send a message
          </Link>
        </div>
      </section>

      {/* Dealers: the existing interest form on /sell (no seller accounts in this release). */}
      <section data-page-cta aria-labelledby="sell-heading" className="reveal glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6 text-ink">
        <div className="flex items-start gap-3">
          <Store aria-hidden="true" size={22} className="mt-1 shrink-0 text-cool" />
          <div>
            <h2 id="sell-heading" className="text-xl">
              Sell ACs?
            </h2>
            <p className="mt-1 text-muted">Dealers and brands can register interest now.</p>
          </div>
        </div>
        <Link href="/sell" className={cn(buttonStyles({ variant: 'glass', size: 'md' }), 'max-[760px]:w-full')}>
          Register your interest
        </Link>
      </section>
    </Container>
  );
}
