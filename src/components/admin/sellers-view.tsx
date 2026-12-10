import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ButtonLink } from '@/components/ui/button';
import { loadAdmin } from '@/lib/admin/guard';
import { isEssAdmin } from '@/lib/admin/nav';
import { adminRequest, getMe } from '@/lib/admin/pys-admin';
import { sellerActions, sellerHref, sellerStatusLabel, type AdminSeller, type SellerStatus } from '@/lib/admin/sellers';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { PysError } from '@/lib/pys/client';
import { PysUnreachable } from './pys-link';
import { SellerForm } from './seller-form';
import { SellerStatusActions, SellerVerificationForm } from './seller-verification-form';

const LIST = '/admin/sellers';
const linkStyles = 'inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_TONE: Record<SellerStatus, string> = {
  ACTIVE: 'bg-cool/12 text-cool',
  PENDING_REVIEW: 'bg-taxi/25 text-ink',
  SUSPENDED: 'bg-heat/12 text-heat-text',
  REJECTED: 'bg-heat/12 text-heat-text',
};

/**
 * Status and, separately, the re-check flag: an overdue re-check never changes the status shown
 * (PYS keeps the seller in its status; the flag only asks for another check).
 */
function SellerBadges({ seller }: { seller: AdminSeller }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className={cn('rounded-full px-3 py-0.5 text-sm font-semibold', STATUS_TONE[seller.status])}>{sellerStatusLabel(seller.status)}</span>
      {seller.reverifyOverdue && <span className="rounded-full bg-heat/12 px-3 py-0.5 text-sm font-semibold text-heat-text">Re-check overdue</span>}
      {seller.isFirstParty && <span className="rounded-full bg-cool/12 px-3 py-0.5 text-sm font-semibold text-cool">ESS (first party)</span>}
    </span>
  );
}

/** The Sellers list below its heading (rendered per request, inside <Suspense>). All text is rendered as text. */
export async function SellersScreen() {
  const result = await loadAdmin(adminRequest<{ sellers: AdminSeller[] }>('GET', '/sellers'), LIST);
  if (!result.ok) return <PysUnreachable retryHref={LIST} />;
  const sellers = result.data.sellers;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted tabular-nums">
          {sellers.length} {sellers.length === 1 ? 'seller' : 'sellers'} · {sellers.filter((s) => s.status === 'PENDING_REVIEW').length} pending review
        </p>
        <ButtonLink href="/admin/sellers/new" size="sm">
          Add a seller
        </ButtonLink>
      </div>
      {sellers.length === 0 ? (
        <div className="glass rounded-[24px] p-6 text-ink">
          <p className="text-lg font-bold">No sellers yet</p>
          <p className="mt-1 text-muted">Add a seller to start listing its products.</p>
        </div>
      ) : (
        <ul aria-label="Sellers" className="glass flex flex-col rounded-[24px] text-ink">
          {sellers.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Link href={sellerHref(s.id)} className={cn(linkStyles, 'min-w-0 flex-1 basis-56 break-words')}>
                  {s.name}
                </Link>
                <SellerBadges seller={s} />
              </div>
              <p className="text-sm break-words text-muted">
                <span translate="no">{s.code}</span>
                {s.gstin ? <span translate="no"> · GSTIN {s.gstin}</span> : ' · No GSTIN yet'}
                {' · '}
                {s.productCounts.live} live, {s.productCounts.pending} waiting for approval
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="break-words whitespace-pre-line">{value || <span className="text-muted">Not given</span>}</dd>
    </div>
  );
}

function verificationSummary(v: unknown): string | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  const parts = [
    typeof r.checkedOn === 'string' ? `Checked on ${formatDate(r.checkedOn) ?? r.checkedOn}` : null,
    typeof r.legalNameSeen === 'string' ? `Legal name seen: ${r.legalNameSeen}` : null,
    typeof r.phoneConfirmedVia === 'string' ? `Phone confirmed: ${r.phoneConfirmedVia}` : null,
    typeof r.note === 'string' && r.note ? `Note: ${r.note}` : null,
    typeof r.recordedByName === 'string' && r.recordedByName.trim() ? `by ${r.recordedByName.trim()}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** One seller's page: summary, status actions, verification and the edit form, as far as this person's role allows. */
export function SellerDetailView({ seller, roles, added = false }: { seller: AdminSeller; roles: readonly string[]; added?: boolean }) {
  const actions = sellerActions(seller, roles);
  const verified = seller.verifiedAt ? formatDate(seller.verifiedAt) : null;
  return (
    <>
      <h1 className="text-[clamp(26px,3.6vw,36px)] font-bold break-words text-ink">{seller.name}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
        <span className="tabular-nums" translate="no">
          Seller code: {seller.code}
        </span>
        <SellerBadges seller={seller} />
        <span className="tabular-nums">
          {seller.productCounts.live} live, {seller.productCounts.pending} waiting for approval
        </span>
      </div>
      {added && (
        <p role="status" className="mt-4 font-semibold text-cool">
          Seller added. Fill in what is still missing, record the verification, then activate it.
        </p>
      )}
      {seller.statusReason && <p className="mt-3 break-words text-ink">Reason: {seller.statusReason}</p>}
      <p className="mt-3 text-muted">
        {verified ? `Verified on ${verified}.` : 'Not verified yet.'}
        {seller.reverifyDueOn ? ` Re-check due ${formatDate(seller.reverifyDueOn)}.` : ''}
        {verificationSummary(seller.verification) ? ` ${verificationSummary(seller.verification)}` : ''}
      </p>
      <div className="mt-6 flex max-w-4xl flex-col gap-6">
        <SellerStatusActions seller={seller} roles={roles} />
        {actions.includes('verify') && <SellerVerificationForm seller={seller} />}
        {actions.includes('edit') ? (
          <SellerForm mode="edit" seller={seller} />
        ) : (
          <dl className="glass grid gap-4 rounded-[24px] p-4 text-ink sm:grid-cols-2 sm:p-5">
            <Detail label="Legal name" value={seller.legalName} />
            <Detail label="Trade name" value={seller.tradeName} />
            <Detail label="GSTIN" value={seller.gstin} />
            <Detail label="Agreement accepted on" value={formatDate(seller.agreementAcceptedOn)} />
            <Detail label="Phone" value={seller.phone} />
            <Detail label="Email" value={seller.email} />
            <Detail label="Address" value={seller.address} />
            <Detail label="Grievance officer" value={[seller.grievanceOfficer.name, seller.grievanceOfficer.email, seller.grievanceOfficer.phone].filter(Boolean).join(' · ')} />
            <Detail label="Return policy" value={seller.returnPolicy} />
          </dl>
        )}
      </div>
    </>
  );
}

/** /admin/sellers/<id>: loaded per request, inside <Suspense>. An unknown id shows the admin "not found". */
export async function SellerDetailScreen({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await params).id;
  const id = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();
  if (!UUID.test(id)) notFound();
  const page = sellerHref(id);
  const added = searchParams ? (await searchParams).added === '1' : false;

  const me = await loadAdmin(getMe(), page);
  if (!me.ok) return <PysUnreachable retryHref={page} />;
  const result = await loadAdmin(
    adminRequest<AdminSeller>('GET', `/sellers/${id}`).catch((err: unknown) => {
      if (err instanceof PysError && err.status === 404) return null;
      throw err;
    }),
    page,
  );
  if (!result.ok) return <PysUnreachable retryHref={page} />;
  if (!result.data) notFound();
  return <SellerDetailView seller={result.data} roles={isEssAdmin(me.data.roles) ? ['ESS_ADMIN'] : me.data.roles} added={added} />;
}
