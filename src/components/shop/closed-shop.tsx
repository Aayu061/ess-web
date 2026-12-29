import Link from 'next/link';
import { Phone } from 'lucide-react';
import { Container } from '@/components/site/container';
import { WhatsAppIcon } from '@/components/site/whatsapp-icon';
import { AcModelList } from '@/components/shop/ac-model-list';
import { buttonStyles } from '@/components/ui/button';
import type { AcModel } from '@/lib/ac-models';
import type { BusinessIdentity } from '@/lib/pys/types';
import { NEW_AC_CONTACT_HREF } from '@/lib/shop-mode';

/**
 * /shop while the AC marketplace is closed (src/lib/shop-mode.ts): the AC models ESS can get, each with "Ask for a
 * price", and how to reach ESS. Uses only the business's own contact details; no product data is read.
 */
export function ClosedShop({ identity, models }: { identity: Pick<BusinessIdentity, 'phone' | 'whatsapp'>; models: readonly AcModel[] }) {
  const tel = `tel:${identity.phone.replace(/[^+\d]/g, '')}`;
  const wa = `https://wa.me/${(identity.whatsapp ?? identity.phone).replace(/\D/g, '')}`;
  return (
    <Container className="py-8 sm:py-12">
      <AcModelList models={models} />
      <p className="mt-6 max-w-[70ch] text-muted">
        We confirm the price and whether the AC is available when we reply. Star rating as given by the brand; please check the label.
      </p>

      <section aria-labelledby="now-heading" className="glass-strong mt-8 flex flex-wrap items-center justify-between gap-6 rounded-[30px] p-6 text-ink sm:p-8">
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
    </Container>
  );
}
