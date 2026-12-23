import type { Metadata } from 'next';
import { StatusTabs } from '@/components/admin/status-tabs';
import { SellerEnquiryList } from '@/components/seller/enquiry-card';
import { Pager, SellerMessage, loadSellerPage } from '@/components/seller/listings-view';
import { ENQUIRIES_HEADING_ID, SELLER_ENQUIRY_TABS, sellerEnquiriesHref, type SellerEnquiryPage } from '@/lib/seller/enquiries';
import { SELLER_NOT_ACTIVE, SELLER_SUSPENDED_DETAILS } from '@/lib/seller/messages';
import { SellerForbiddenError, sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Enquiries' };

/** Rendered per request, like /seller/products (N-1): there is no instant shell to show. */
export const instant = false;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * /seller/enquiries: the enquiries ESS passed to this seller, one tab at a time (?tab=, ?page= from 1; the address never
 * holds anything about a customer). A seller that is not ACTIVE gets one sentence and no customer data.
 */
export default async function SellerEnquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const tab = SELLER_ENQUIRY_TABS.find((t) => t.key === first(search.tab)) ?? SELLER_ENQUIRY_TABS[0];
  const asked = first(search.page) ?? '';
  const page = /^\d{1,4}$/.test(asked) && Number(asked) >= 1 ? Number(asked) : 1;

  const result = await loadSellerPage(async () => {
    try {
      return await sellerRequest<SellerEnquiryPage>('GET', `/enquiries?tab=${tab.key}&page=${page}`);
    } catch (err) {
      // PYS refuses a seller that is not active (403), with its own fixed sentence.
      if (err instanceof SellerForbiddenError && err.account) return { refused: err.account };
      throw err;
    }
  });
  if (!result.ok) return <SellerMessage title="Your enquiries">{result.message}</SellerMessage>;
  const { status } = result.me.seller;
  if (status !== 'ACTIVE') return <SellerMessage title="Your enquiries">{status === 'SUSPENDED' ? SELLER_SUSPENDED_DETAILS : SELLER_NOT_ACTIVE}</SellerMessage>;
  const { data } = result;
  if ('refused' in data) return <SellerMessage title="Your enquiries">{data.refused}</SellerMessage>;

  return (
    <>
      <h1 id={ENQUIRIES_HEADING_ID} tabIndex={-1} className="self-start text-2xl font-bold text-ink">
        Your enquiries
      </h1>
      <StatusTabs fullLoad label="Enquiry status" current={tab.key} tabs={SELLER_ENQUIRY_TABS.map((t) => ({ key: t.key, label: t.label, href: sellerEnquiriesHref(t.key) }))} />
      {/* A new tab or page starts with no message from the last one. */}
      <SellerEnquiryList
        key={`${tab.key}-${page}`}
        lines={data.enquiries}
        emptyText={page > 1 ? 'There are no enquiries on this page.' : tab.empty}
      />
      <Pager fullLoad label="Enquiry pages" page={page - 1} hasMore={data.hasMore === true} href={(n) => sellerEnquiriesHref(tab.key, n + 1)} />
    </>
  );
}
