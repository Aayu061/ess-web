import { loadAdmin } from '@/lib/admin/guard';
import { adminRequest } from '@/lib/admin/pys-admin';
import { ENQUIRY_TABS, enquiriesHref, enquiriesPath, enquirySellerParam, enquiryTab, normalizeEnquiry, enquiryTabParam, tabCounts } from '@/lib/admin/enquiries';
import type { AdminSeller } from '@/lib/admin/sellers';
import { Field, Select } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import type { RawEnquiryLine } from '@/lib/admin/types';
import { EnquiryList } from './enquiry-row';
import { PysUnreachable } from './pys-link';
import { StatusTabs } from './status-tabs';

type SearchParams = Record<string, string | string[] | undefined>;

/** Which seller's lines to show (GET, so the choice is in the address and can be reloaded). */
function SellerFilter({ sellers, tab, seller }: { sellers: readonly AdminSeller[]; tab: string; seller: string | null }) {
  return (
    <form method="get" action="/admin/enquiries" className="p-card mb-5 mt-6 flex flex-wrap items-end gap-4 rounded-[24px] p-4 text-ink">
      <input type="hidden" name="tab" value={tab} />
      <Field label="Vendor">
        {({ id }) => (
          <Select id={id} name="seller" defaultValue={seller ?? ''}>
            <option value="">All vendors</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Button type="submit" variant="glass" size="sm">
        Show
      </Button>
    </form>
  );
}

/**
 * The AC enquiries screen below its heading (rendered per request, inside <Suspense>). The tab is
 * in the address (?tab=waiting|sent|closed, and ?seller=<id> to show one seller); every other link is built from it alone.
 */
export async function EnquiriesScreen({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const tab = enquiryTabParam(params.tab);
  const seller = enquirySellerParam(params.seller);
  const [result, sellers] = await Promise.all([
    loadAdmin(adminRequest<{ enquiries: RawEnquiryLine[] }>('GET', enquiriesPath(seller))),
    // Only for the filter: if the list cannot be read the lines still show, without it.
    loadAdmin(adminRequest<{ sellers: AdminSeller[] }>('GET', '/sellers')),
  ]);
  if (!result.ok) return <PysUnreachable retryHref={enquiriesHref(tab, seller)} />;

  const lines = result.data.enquiries.map(normalizeEnquiry);
  const counts = tabCounts(lines);
  const current = ENQUIRY_TABS.find((t) => t.key === tab) ?? ENQUIRY_TABS[0];
  return (
    <>
      {sellers.ok && <SellerFilter sellers={sellers.data.sellers} tab={tab} seller={seller} />}
      <StatusTabs
        label="AC enquiry status"
        current={tab}
        tabs={ENQUIRY_TABS.map((t) => ({ key: t.key, label: t.label, count: counts[t.key], href: enquiriesHref(t.key, seller) }))}
      />
      <div className="mt-6">
        {/* A new tab starts with no notes from the last one. */}
        <EnquiryList key={tab} lines={lines.filter((line) => enquiryTab(line.status) === tab)} emptyText={current.empty} />
      </div>
    </>
  );
}
