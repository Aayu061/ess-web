import type { Product, SellerDisclosure } from '@/lib/pys/types';

/**
 * S14 R1 (Task 9): what a seller is shown about an enquiry, and which sellers an enquiry names.
 * The list of shared items lives in PYS (handover.ts); ESS-web reads only the email flag from the content block
 * `marketplace.handover` so the consent wording and the real copy text can never disagree.
 */

export const HANDOVER_BLOCK_KEY = 'marketplace.handover';

/**
 * Whether the consent must name the customer's email as shared. Only a well-formed block that says
 * `includeEmail: false` leaves it out; a missing, unreadable or malformed block names it (naming too much in a
 * consent is safe, naming too little is not).
 */
export function handoverIncludesEmail(block: unknown): boolean {
  if (!block || typeof block !== 'object') return true;
  const b = block as { version?: unknown; body?: unknown };
  if (typeof b.version !== 'number' || !b.body || typeof b.body !== 'object') return true;
  return (b.body as { includeEmail?: unknown }).includeEmail === false ? false : true;
}

export type ConsentSeller = Pick<SellerDisclosure, 'code' | 'name' | 'isFirstParty'>;

/**
 * The sellers of the ACs still in the enquiry: ESS first, then by name, once per seller code.
 * Lines whose product is not in the list (no longer sold) name nobody.
 */
export function consentSellers(lines: ReadonlyArray<{ ref: string }>, products: ReadonlyArray<Product>): ConsentSeller[] {
  const byCode = new Map<string, ConsentSeller>();
  for (const l of lines) {
    const s = products.find((p) => p.id === l.ref)?.seller;
    if (s && !byCode.has(s.code)) byCode.set(s.code, { code: s.code, name: s.name, isFirstParty: s.isFirstParty });
  }
  return [...byCode.values()].sort((a, b) => Number(b.isFirstParty) - Number(a.isFirstParty) || a.name.localeCompare(b.name));
}
