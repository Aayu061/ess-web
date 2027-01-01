import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadAdmin } from '@/lib/admin/guard';
import { LISTING_TABS, listingHref, listingTab, historyHref, type RevisionView } from '@/lib/admin/listings';
import { isEssAdmin } from '@/lib/admin/nav';
import { adminRequest, getMe } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import { formatDate } from '@/lib/format';
import { ListingHistory } from './listing-history';
import { ListingReview, ListingStatusBadge } from './listing-review';
import { ProductForm } from './product-form';
import { PysUnreachable } from './pys-link';
import { StatusTabs } from './status-tabs';

const LIST = '/admin/listings';
const linkStyles = 'inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline';
/* On the bare page a link is ink with an underline (app/portal.css). */
const pageLink = 'p-link-page inline-flex min-h-11 items-center';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SearchParams = Record<string, string | string[] | undefined>;

const decode = (id: string) => {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};

/** What a revision is called on screen: the proposed name, else the live one, else the product id. */
const titleOf = (rev: RevisionView): string => {
  const proposed = rev.payload.name;
  if (typeof proposed === 'string' && proposed.trim()) return proposed;
  const current = rev.live?.name;
  return typeof current === 'string' && current.trim() ? current : rev.productId;
};

/** ?page= as PYS counts it (0 = newest); anything that is not a whole number from 0 up is the first page. */
const pageOf = (raw: string | string[] | undefined): number => {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v !== undefined && /^\d{1,6}$/.test(v) ? Number(v) : 0;
};

/**
 * The Listings list below its heading: Waiting for review / Drafts / Rejected, kept in the address (?tab=). PYS sends
 * 100 per page, newest first; Newer / Older move between pages (?page=), so nothing is ever cut off.
 */
export async function ListingsScreen({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const tab = listingTab(params.tab);
  const page = pageOf(params.page);
  const status = LISTING_TABS.find((t) => t.key === tab)!.status;
  const tabHref = tab === 'review' ? LIST : `${LIST}?tab=${tab}`;
  const pageHref = (n: number) => (n === 0 ? tabHref : `${tabHref}${tab === 'review' ? '?' : '&'}page=${n}`);
  const result = await loadAdmin(
    adminRequest<{ revisions: RevisionView[]; hasMore?: boolean }>('GET', `/listings?status=${status}${page > 0 ? `&page=${page}` : ''}`),
    pageHref(page),
  );
  if (!result.ok) return <PysUnreachable retryHref={pageHref(page)} />;
  const revisions = result.data.revisions;
  const hasMore = result.data.hasMore === true;
  return (
    <div className="flex flex-col gap-5">
      <StatusTabs
        label="Listings"
        current={tab}
        tabs={LISTING_TABS.map((t) => ({ key: t.key, label: t.label, href: t.key === 'review' ? LIST : `${LIST}?tab=${t.key}` }))}
      />
      {revisions.length === 0 ? (
        <div className="p-card rounded-[24px] p-6 text-ink">
          <p className="text-lg font-bold">Nothing here.</p>
          <p className="mt-1 text-muted">New listings and changes appear here as staff draft and send them.</p>
        </div>
      ) : (
        <ul aria-label="Listings" className="p-card flex flex-col rounded-[24px] text-ink">
          {revisions.map((rev) => (
            <li key={rev.id} className="flex flex-col gap-1 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Link href={listingHref(rev.id)} className={`${linkStyles} min-w-0 flex-1 basis-56 break-words`}>
                  {titleOf(rev)}
                </Link>
                <ListingStatusBadge status={rev.status} closed={rev.closedByEss} />
              </div>
              <p className="text-sm break-words text-muted">
                {rev.kind === 'NEW' ? 'New listing' : 'Change'} · {rev.sellerName ?? 'Unknown vendor'} · by {rev.createdByName ?? 'unknown'} · {formatDate(rev.updatedAt) ?? rev.updatedAt}
              </p>
            </li>
          ))}
        </ul>
      )}
      {(page > 0 || hasMore) && (
        <nav aria-label="Listing pages" className="flex flex-wrap items-center justify-between gap-3 text-ink">
          {page > 0 ? (
            <Link href={pageHref(page - 1)} className={pageLink}>
              Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted">Page {page + 1}</span>
          {hasMore ? (
            <Link href={pageHref(page + 1)} className={pageLink}>
              Older
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}

/**
 * /admin/listings/<id>: a draft opens its form (edit, send, withdraw); anything else opens the
 * review with before / after. Loaded per request; an unknown id shows the admin "not found".
 */
export async function ListingDetailScreen({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<SearchParams> }) {
  const id = decode((await params).id);
  if (!UUID.test(id)) notFound();
  const page = listingHref(id);
  const added = searchParams ? (await searchParams).added === '1' : false;

  const me = await loadAdmin(getMe(), page);
  if (!me.ok) return <PysUnreachable retryHref={page} />;
  const result = await loadAdmin(
    adminRequest<RevisionView>('GET', `/listings/${id}`).catch((err: unknown) => {
      if (err instanceof PysError && err.status === 404) return null;
      throw err;
    }),
    page,
  );
  if (!result.ok) return <PysUnreachable retryHref={page} />;
  if (!result.data) notFound();
  const rev = result.data;
  const roles = isEssAdmin(me.data.roles) ? ['ESS_ADMIN'] : me.data.roles;
  // A draft the seller wrote is never edited by staff (S14 R2.2): it shows as a review (approve or reject once sent).
  const draft = rev.status === 'DRAFT' && roles.length > 0 && rev.authorKind !== 'SELLER';

  return (
    <>
      <h1 className="text-[clamp(26px,3.6vw,36px)] font-bold break-words text-ink">{titleOf(rev)}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
        <ListingStatusBadge status={rev.status} closed={rev.closedByEss} />
        <span>Vendor: {rev.sellerName ?? 'Unknown'}</span>
        {rev.kind === 'CHANGE' && (
          <Link href={historyHref(rev.productId)} className={pageLink}>
            History
          </Link>
        )}
      </div>
      <div className="mt-6">{draft ? <ProductForm mode="draft" revision={rev} added={added} /> : <ListingReview revision={rev} roles={roles} />}</div>
    </>
  );
}

/** /admin/products/<id>/history: every change to one product, newest first. */
export async function ProductHistoryScreen({ params }: { params: Promise<{ id: string }> }) {
  const id = decode((await params).id);
  const page = historyHref(id);
  const result = await loadAdmin(adminRequest<{ revisions: RevisionView[] }>('GET', `/products/${encodeURIComponent(id)}/history`), page);
  if (!result.ok) return <PysUnreachable retryHref={page} />;
  const revisions = result.data.revisions;
  const name = revisions.map((r) => r.live?.name).find((n): n is string => typeof n === 'string' && n.trim() !== '') ?? id;
  return (
    <>
      <h1 className="text-[clamp(26px,3.6vw,36px)] font-bold break-words text-ink">History of {name}</h1>
      <p className="mt-2 text-muted">Every change that was drafted, sent, approved or rejected, newest first.</p>
      <div className="mt-6">
        <ListingHistory revisions={revisions} />
      </div>
    </>
  );
}
