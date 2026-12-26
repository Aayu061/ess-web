import { lowestTotal } from '@/lib/format';
import type { CatalogAmcPlan, PriceBreakup } from '@/lib/pys/types';

/** What an AMC card on the home page shows. */
export interface AmcCard {
  code: string;
  name: string;
  visitsPerYear: number;
  covers: string[];
  /** Lowest yearly price incl. GST across AC types; null = no rate published. */
  fromTotal: number | null;
}

export function amcCard(plan: CatalogAmcPlan): AmcCard {
  const covers = [
    plan.hasGasCharging ? 'Gas charging' : null,
    plan.hasSpareParts ? 'Spare parts' : null,
    plan.hasUnlimitedComplaints ? 'Unlimited complaints' : null,
  ].filter((c): c is string => Boolean(c));
  return {
    code: plan.code,
    name: plan.name,
    visitsPerYear: plan.visitsPerYear,
    covers,
    fromTotal: lowestTotal(Object.values(plan.rates)),
  };
}

/**
 * The parts of a plan's summary that its visit count and ticks do not already say. A part is left out only when it
 * repeats them word for word ("4 Services", "Unlimited Complaints", "Gas Charging Included"); anything with more in
 * it ("Unlimited Normal Complaints (…)", "Capacitor") stays as written.
 */
export function amcExtraCover(plan: CatalogAmcPlan): string {
  const said = new Set(amcCard(plan).covers.map((c) => c.toLowerCase()));
  const visits = new RegExp(`^${plan.visitsPerYear}( scheduled)? (services|visits)( / visits)?( per year| a year)?$`, 'i');
  const repeats = (part: string) => visits.test(part) || said.has(part.toLowerCase().replace(/ included$/, ''));
  return (plan.coverageSummary ?? '')
    .split(/\s*,\s*/)
    .map((item) => {
      // "&" may join two claims ("4 Services & …") or belong to a name ("Nuts & bolts"): only a repeat is cut off.
      const parts = item.split(/\s+&\s+/);
      const kept = parts.filter((part) => !repeats(part));
      return kept.length === parts.length ? item : kept.join(' & ');
    })
    .filter(Boolean)
    .join(', ');
}

/** Lowest yearly AMC price across all plans (for "from ₹… a year"), or null if none is published. */
export function lowestAmc(cards: AmcCard[]): number | null {
  const prices = cards.map((c) => c.fromTotal).filter((n): n is number => n !== null);
  return prices.length ? Math.min(...prices) : null;
}

/**
 * Three plans that show the range on the home page (the AMC page lists them all): the cheapest,
 * the cheapest that includes spare parts, the cheapest that includes gas charging. Gaps are
 * filled with the next cheapest; plans without a price are left out.
 */
export function amcHighlights(cards: AmcCard[]): AmcCard[] {
  const priced = cards.filter((c) => c.fromTotal !== null).sort((a, b) => a.fromTotal! - b.fromTotal!);
  const picked: AmcCard[] = [];
  const take = (c: AmcCard | undefined) => {
    if (c && !picked.includes(c)) picked.push(c);
  };
  take(priced[0]);
  take(priced.find((c) => c.covers.includes('Spare parts') && !picked.includes(c)));
  take(priced.find((c) => c.covers.includes('Gas charging') && !picked.includes(c)));
  for (const c of priced) {
    if (picked.length >= 3) break;
    take(c);
  }
  return picked.slice(0, 3);
}

/** The four sizes on the AMC rate card (PYS: small = 0.75–1.0 ton, large = 1.5–2.2 ton). */
export const AMC_SIZES = [
  { key: 'splitSmall', type: 'SPLIT', label: 'Split · up to 1 ton', tonnages: [0.75, 1] },
  { key: 'splitLarge', type: 'SPLIT', label: 'Split · 1.5–2 ton', tonnages: [1.5, 2] },
  { key: 'windowSmall', type: 'WINDOW', label: 'Window · up to 1 ton', tonnages: [0.75, 1] },
  { key: 'windowLarge', type: 'WINDOW', label: 'Window · 1.5–2 ton', tonnages: [1.5, 2] },
] as const;
export type AmcSizeKey = (typeof AMC_SIZES)[number]['key'];

/** A plan's yearly price for one AC size; a flat rate applies to every AC (same rule as PYS). */
export function amcRateFor(plan: CatalogAmcPlan, size: AmcSizeKey): PriceBreakup | null {
  return plan.rates.flat ?? plan.rates[size] ?? null;
}
