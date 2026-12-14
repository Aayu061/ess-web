import type { SellerDisclosure as Seller } from '@/lib/pys/types';

/**
 * The stock line on an AC's page. For an outside seller's AC, ESS does not promise to know when it is back; it
 * checks with the seller (launch wording pass M7).
 */
export function stockText(inStock: boolean, seller: Pick<Seller, 'isFirstParty'>): string {
  if (inStock) return 'In stock';
  return seller.isFirstParty ? 'Out of stock: ask us when it is back' : 'Out of stock: ask us and we will check with the seller';
}

/** Returns line when the seller gave no policy: an outside seller's returns are the seller's, not ESS's (M7). */
function defaultReturns(seller: Pick<Seller, 'isFirstParty'>): string {
  return seller.isFirstParty ? "Returns: ask us before you buy; we will explain the brand's policy." : 'Returns: ask the seller before you buy; we can help you reach them.';
}

/**
 * Who sells this AC, as the Consumer Protection (E-Commerce) Rules 2020 require: name, address,
 * GSTIN, contact, grievance officer and return policy. Missing details are simply left out.
 */
export function SellerDisclosure({ seller }: { seller: Seller }) {
  const g = seller.grievanceOfficer;
  const rows: Array<[string, string | null]> = [
    ['Registered name', seller.legalName !== seller.name ? seller.legalName : null],
    ['Address', seller.address],
    ['GSTIN', seller.gstin],
    ['Phone', seller.phone],
    ['Email', seller.email],
  ];
  const grievance = [g.name, g.email, g.phone].filter(Boolean).join(' · ');

  return (
    <section aria-labelledby="sold-by" className="glass rounded-3xl p-6 text-ink">
      <h2 id="sold-by" className="text-2xl">
        Sold by
      </h2>
      <p className="mt-2 text-lg font-bold">{seller.name}</p>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="tabular break-words">{v}</dd>
            </div>
          ))}
        {grievance && (
          <div className="contents">
            <dt className="text-muted">Grievance officer</dt>
            <dd className="break-words">{grievance}</dd>
          </div>
        )}
      </dl>
      <p className="mt-4 text-sm">{seller.returnPolicy ?? defaultReturns(seller)}</p>
    </section>
  );
}
