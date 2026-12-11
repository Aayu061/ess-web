import type { Product } from '@/lib/pys/types';

export interface SellerOption {
  code: string;
  name: string;
}

/** The sellers in this list, ESS first, then the others by name. The select's value is the code; its label is the name. */
export function sellerOptions(products: Pick<Product, 'seller'>[]): SellerOption[] {
  const seen = new Map<string, { code: string; name: string; first: boolean }>();
  for (const { seller } of products) if (!seen.has(seller.code)) seen.set(seller.code, { code: seller.code, name: seller.name, first: seller.isFirstParty });
  return [...seen.values()]
    .sort((a, b) => Number(b.first) - Number(a.first) || a.name.localeCompare(b.name))
    .map(({ code, name }) => ({ code, name }));
}

export function filterBySeller<T extends Pick<Product, 'seller'>>(products: T[], code: string | null): T[] {
  return code ? products.filter((p) => p.seller.code === code) : products;
}

/** ?seller= value → a code that exists in the list; a stale or unknown code means no filter, so the shop is never empty by a dead link. */
export function parseSeller(raw: string | null, options: SellerOption[]): string | null {
  const v = raw?.trim().toLowerCase();
  return v ? (options.find((o) => o.code.toLowerCase() === v)?.code ?? null) : null;
}
