import { PageNotes } from '@/components/site/footnote';
import type { Metadata } from 'next';
import { Hero } from '@/components/home/hero/hero';
import { XraySection } from '@/components/home/xray-section';
import { AmcSection } from '@/components/home/amc-section';
import { AcTypesSection } from '@/components/home/ac-types-section';
import { NewAcTeaser } from '@/components/home/new-ac-teaser';
import { BookSteps } from '@/components/home/book-steps';
import { ContactArea } from '@/components/home/contact-area';
import { WhyEss } from '@/components/home/why-ess';
import { JsonLd } from '@/components/site/json-ld';
import { serverEnv } from '@/lib/env';
import { localBusinessLd } from '@/lib/seo';
import { acTypeTiles } from '@/lib/ac-kind';
import { amcCard } from '@/lib/amc';
import type { PickerService } from '@/lib/answer';
import { getCatalog, getHeroCard, getProducts, getPublicAcModels, getSiteBasics, FALLBACK_HERO, FALLBACK_IDENTITY } from '@/lib/data';
import { SHOP_OPEN } from '@/lib/shop-mode';

export const metadata: Metadata = { alternates: { canonical: '/' } };

/**
 * Home, "Mumbai Glass" (design doc §5–6): the room photo where the ESS AC switches on, then the
 * AC X-ray (services and prices), why ESS, an AMC introduction and the AC types (full lists live on
 * /amc and /shop), booking steps and contact. Every price
 * comes live from PYS; nothing here promises times or guarantees the business has not confirmed.
 */
export default async function HomePage() {
  const [catalog, products, basics, heroCard, acModels] = await Promise.all([
    getCatalog(),
    // Closed AC shop (src/lib/shop-mode.ts): no product is read for the home page.
    SHOP_OPEN ? getProducts().catch(() => []) : Promise.resolve([]),
    getSiteBasics().catch(() => ({ hero: FALLBACK_HERO, identity: FALLBACK_IDENTITY })),
    getHeroCard(),
    SHOP_OPEN ? Promise.resolve([]) : getPublicAcModels(),
  ]);
  const { hero, identity } = basics;

  const services: PickerService[] = catalog.services
    .filter((s) => s.isPublic && s.isActive)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map(({ code, name, shortDescription, pricingModel, price, category }) => ({ code, name, shortDescription, pricingModel, price, category }));

  return (
    <>
      <JsonLd data={localBusinessLd(identity, serverEnv().SITE_URL)} />
      <Hero hero={hero} identity={identity} services={services} card={heroCard} />
      <XraySection services={services} />
      <WhyEss warrantyDays={identity.warrantyDays} />
      <AmcSection plans={catalog.amcPlans.map(amcCard)} />
      {SHOP_OPEN ? <AcTypesSection tiles={acTypeTiles(products)} /> : <NewAcTeaser models={acModels} />}
      <BookSteps warrantyDays={identity.warrantyDays} />
      <ContactArea identity={identity} />
      <PageNotes ids={['warranty', 'amc']} />
    </>
  );
}
