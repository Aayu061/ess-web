import type { Metadata } from 'next';
import { CompanyForm } from '@/components/seller/company-form';
import { READ_ONLY_PAGE, ReadOnlyNotice, SellerMessage, loadSellerPage } from '@/components/seller/listings-view';
import { COMPANY_FIELDS, COMPANY_TEXT, type CompanyView } from '@/lib/seller/company';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Company' };

export const instant = false;

/**
 * /seller/company: the details ESS holds about this seller. The owner of an active seller can ask ESS to change them;
 * one request can wait at a time.
 */
export default async function SellerCompanyPage() {
  const result = await loadSellerPage(() => sellerRequest<CompanyView>('GET', '/company'));
  if (!result.ok) return <SellerMessage title="Company details">{result.message}</SellerMessage>;
  const { company, canRequest, pending } = result.data;
  const owner = result.me.role === 'OWNER';

  return (
    <>
      <h1 className="text-2xl font-bold text-ink">Company details</h1>
      <ReadOnlyNotice notice={result.notice} rest={READ_ONLY_PAGE} />
      {/* Side by side when there is room; with no form to show, the details take the whole width. */}
      <div className="flex flex-wrap items-start gap-4">
        <div className="@container flex min-w-0 flex-[1_1_28rem] flex-col gap-3">
          <dl className="p-card grid gap-x-6 gap-y-1 rounded-[24px] p-4 text-ink @md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] @md:gap-y-3 sm:p-5">
            {COMPANY_FIELDS.map((f) => (
              <div key={f.key} className="contents">
                <dt className="font-semibold @max-md:mt-2">{f.label}</dt>
                <dd className="whitespace-pre-line wrap-anywhere">{company[f.key] || 'Not set'}</dd>
              </div>
            ))}
          </dl>
          {!owner && <p className="text-ink">{COMPANY_TEXT.ownerOnly}</p>}
        </div>
        <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-4 empty:hidden">
          <CompanyForm company={company} pending={pending} canRequest={owner && canRequest && result.notice === null} />
        </div>
      </div>
    </>
  );
}
