import 'server-only';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CircleCheck, Clock } from 'lucide-react';
import { Alert } from '@/components/admin/alert';
import { ChangeTable, ListingStatusBadge } from '@/components/admin/listing-review';
import { PhotoThumb } from '@/components/admin/photo-thumb';
import { LISTING_FIELDS, changedFields, decisionWord, fieldLabel, formatValue, type LiveListing } from '@/lib/admin/listings';
import { cn } from '@/lib/cn';
import { formatDate, formatInr } from '@/lib/format';
import { PysError } from '@/lib/pys/client';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { ESS_TEAM, SELLER_LISTING_TEXT, authorName, productLabels, readOnlyNotice, sellerListingHref, sellerProductHref, type AuthorKind, type ProductSummary, type SellerRevision } from '@/lib/seller/listings';
import { NOT_AVAILABLE } from '@/lib/seller/messages';
import { SellerAuthError, SellerDisabledError, SellerForbiddenError, sellerRequest, type SellerMe } from '@/lib/seller/pys-seller';

/**
 * The seller's product and listing screens (S14 R2.2), rendered per request on the server. Every read goes through
 * sellerRequest (the seller comes from the session on PYS); nothing is cached. Listing text is always shown as text.
 */

/** For the read-only notice on the pages that are not about products (S14 R2.4). */
export const READ_ONLY_PAGE = 'You can read this page, but you cannot change anything.';

/** A link inside a card. */
export const linkStyles = 'inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline';
/** A link straight on the background: ink, underlined (see the text rule in app/portal.css). */
export const pageLinkStyles = 'p-link-page inline-flex min-h-11 min-w-11 items-center';

/* ------------------------------------------------------------- loading */

export type SellerLoad<T> = { ok: true; me: SellerMe; data: T; notice: string | null } | { ok: false; message: string };

const NOT_LOADED = 'We could not load this page. Please try again in a minute.';

/** A refusal while reading: a message, or where to send the person (sign-in again, the password step). */
function readFailure(err: unknown): { message: string } | { to: string } {
  if (err instanceof SellerDisabledError) return { message: NOT_AVAILABLE };
  if (err instanceof SellerAuthError) return { to: `${SELLER_LOGIN_PATH}?expired=1` };
  if (err instanceof SellerForbiddenError) {
    if (err.code === 'PASSWORD_CHANGE_REQUIRED') return { to: SELLER_PASSWORD_STEP };
    if (err.code === 'ACCESS_EXPIRED') return { message: 'Your first-access link has expired. Ask ESS to send a new one.' };
    return { message: SELLER_LISTING_TEXT.noAccess };
  }
  return { message: NOT_LOADED };
}

/**
 * Who is signed in (GET /me), then the page's own read. A seller that is not ACTIVE still reads (PYS answers GET with
 * 200) and gets the R2.1 notice; a first password still to choose goes to the password step. The redirects happen
 * outside any try, so Next can carry them out.
 */
export async function loadSellerPage<T>(read: () => Promise<T>): Promise<SellerLoad<T>> {
  let result: SellerLoad<T> | { to: string };
  try {
    const me = await sellerRequest<SellerMe>('GET', '/me');
    if (me.mustChangePassword) result = { to: SELLER_PASSWORD_STEP };
    else result = { ok: true, me, data: await read(), notice: readOnlyNotice(me.seller.status) };
  } catch (err) {
    const failed = readFailure(err);
    result = 'to' in failed ? failed : { ok: false, message: failed.message };
  }
  if ('to' in result) redirect(result.to);
  return result;
}

/** A read that may answer 404 (another seller's id, or gone): null instead. */
export async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    if (err instanceof PysError && err.status === 404) return null;
    throw err;
  }
}

/** A message in place of the page: the page still has its one heading. */
export function SellerMessage({ title, children }: { title: string; children: string }) {
  return (
    <>
      <h1 className="text-2xl font-bold text-ink">{title}</h1>
      <Alert>{children}</Alert>
    </>
  );
}

/** The R2.1 notice for a seller that is not active: the page is read-only. */
export function ReadOnlyNotice({ notice, rest = 'You can look at your products, but not change them.' }: { notice: string | null; rest?: string }) {
  if (!notice) return null;
  return (
    <p role="note" className="rounded-2xl bg-heat/10 px-4 py-3 text-sm font-semibold text-heat-text [.portal_&]:bg-(--card-solid)">
      <span>{notice}</span> {rest}
    </p>
  );
}

/* ------------------------------------------------------------- products list */

function Labels({ labels }: { labels: string[] }) {
  return (
    <span className="flex flex-wrap gap-2">
      {labels.map((l) => (
        <span
          key={l}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-sm font-semibold break-words',
            l === SELLER_LISTING_TEXT.live
              ? 'bg-cool/12 text-cool [.portal_&]:bg-(--card-solid)'
              : l === SELLER_LISTING_TEXT.changeWaiting
                ? 'bg-taxi/25 text-ink'
                : l === SELLER_LISTING_TEXT.draftNotSent || l === SELLER_LISTING_TEXT.essDraftLabel
                  ? 'bg-line/60 text-ink'
                  : 'bg-heat/12 text-heat-text [.portal_&]:bg-(--card-solid)',
          )}
        >
          {l === SELLER_LISTING_TEXT.live && <CircleCheck aria-hidden="true" size={15} className="shrink-0" />}
          {l === SELLER_LISTING_TEXT.changeWaiting && <Clock aria-hidden="true" size={15} className="shrink-0" />}
          {l}
        </span>
      ))}
    </span>
  );
}

const price = (p: number | null) => (p === null || p === 0 ? 'Price on request' : formatInr(p));

/** Small label in front of a value, only on phones (the table header says it on wide screens). */
function CellLabel({ children }: { children: string }) {
  return <span className="mr-2 text-sm text-muted @2xl:hidden">{children}</span>;
}

const cell = 'align-middle @max-2xl:block @2xl:px-4 @2xl:py-3';

export function SellerProductsTable({ products }: { products: readonly ProductSummary[] }) {
  return (
    <div className="@container">
      <div className="p-card rounded-[24px] p-2 @max-2xl:contents">
        <table aria-label="Your products" className="w-full text-left text-ink @max-2xl:block">
          <thead className="@max-2xl:sr-only">
            <tr className="text-sm text-muted">
              {['Product', 'Price', 'Stock', 'Status'].map((h) => (
                <th key={h} scope="col" className="px-4 py-3 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="@max-2xl:block">
            {products.map((p) => (
              <tr key={p.productId} className="border-line @max-2xl:mb-3 @max-2xl:block @max-2xl:rounded-[24px] @max-2xl:border @max-2xl:bg-surface/85 @max-2xl:p-4 @2xl:border-t">
                <td className={cell}>
                  <a href={sellerProductHref(p.productId)} className={cn(linkStyles, 'wrap-anywhere')}>
                    {p.name ?? p.productId}
                  </a>
                </td>
                <td className={cn(cell, 'whitespace-nowrap tabular-nums @max-2xl:mt-1')}>
                  <CellLabel>Price</CellLabel>
                  {price(p.price)}
                </td>
                <td className={cn(cell, 'tabular-nums @max-2xl:mt-1')}>
                  <CellLabel>Stock</CellLabel>
                  {p.stock}
                </td>
                <td className={cn(cell, '@max-2xl:mt-2')}>
                  <Labels labels={productLabels(p)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Moves between the pages of a list; nothing when there is only one. `back` and `next` are the link words. */
export function Pager({ label, page, hasMore, href, back = 'Previous', next = 'Next', fullLoad = false }: { label: string; page: number; hasMore: boolean; href: (page: number) => string; back?: string; next?: string; fullLoad?: boolean }) {
  const Anchor = fullLoad ? 'a' : Link;
  if (page === 0 && !hasMore) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3 text-ink">
      {page > 0 ? (
        <Anchor href={href(page - 1)} className={pageLinkStyles}>
          {back}
        </Anchor>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted">Page {page + 1}</span>
      {hasMore ? (
        <Anchor href={href(page + 1)} className={pageLinkStyles}>
          {next}
        </Anchor>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** ESS closed this seller's unsent draft: what happened and why. */
export function ClosedNotice({ reason, children }: { reason: string | null; children?: ReactNode }) {
  return (
    <div role="note" className="p-card flex flex-col gap-2 rounded-[24px] p-4 text-ink sm:p-5">
      <p className="font-semibold">{SELLER_LISTING_TEXT.closedDraft}</p>
      {reason && <p className="break-words">Reason: {reason}</p>}
      {children}
    </div>
  );
}

/** New listings that are not live (drafts, waiting for review, rejected, withdrawn, closed by ESS). */
export function SellerNewListings({ revisions }: { revisions: readonly SellerRevision[] }) {
  return (
    <div className="@container">
      <ul aria-label="New listings" className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 @3xl:grid-cols-[repeat(2,minmax(0,1fr))]">
        {revisions.map((rev) => {
          const name = typeof rev.payload.name === 'string' && rev.payload.name.trim() ? rev.payload.name : 'New listing';
          return (
            <li key={rev.id} className="p-card flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[24px] p-4 text-ink">
              <a href={sellerListingHref(rev.id)} className={cn(linkStyles, 'break-words')}>
                {name}
              </a>
              <ListingStatusBadge status={rev.status} closed={rev.closedByEss} />
              {(rev.status === 'REJECTED' || rev.closedByEss) && rev.reviewReason && <span className="break-words text-muted">Reason: {rev.reviewReason}</span>}
              {rev.authorKind === 'STAFF' && rev.status === 'DRAFT' && <span className="text-muted">{SELLER_LISTING_TEXT.essDraft}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------- one product */

/** The product's details: every approval field that has a value. Taken down, the heading says so and says by whom. */
export function LiveDetails({ live, isPublished, takenDownBy }: { live: LiveListing; isPublished: boolean; takenDownBy: AuthorKind | null }) {
  const values = live as Record<string, unknown>;
  const shown = LISTING_FIELDS.filter((f) => f !== 'isCustomQuote' && !(f === 'price' && live.isCustomQuote === true) && formatValue(f, values[f]) !== 'Not set');
  return (
    <section aria-labelledby="live-heading" className="p-card @container rounded-[24px] p-4 text-ink sm:p-5">
      <h2 id="live-heading" className="text-lg font-bold">
        {isPublished ? 'On the website now' : SELLER_LISTING_TEXT.notOnWebsite}
      </h2>
      {!isPublished && (
        <p className="mt-1 text-muted">
          {takenDownBy === 'SELLER' ? 'You took this product down.' : 'ESS took this product down.'} Customers cannot see it. These are its approved details.
        </p>
      )}
      <dl className="mt-3 grid gap-x-6 gap-y-3 @md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] @4xl:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,12rem)_minmax(0,1fr)]">
        {live.isCustomQuote === true && (
          <>
            <dt className="font-semibold">{fieldLabel('price')}</dt>
            <dd className="break-words">Price on request</dd>
          </>
        )}
        {shown.map((f) => (
          <div key={f} className="contents">
            <dt className="font-semibold">{fieldLabel(f)}</dt>
            <dd className="break-words whitespace-pre-line">
              {f === 'imageUrl' && typeof values[f] === 'string' ? <PhotoThumb value={values[f]} alt="Product photo" /> : formatValue(f, values[f])}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const when = (v: string | null) => (v ? (formatDate(v) ?? v) : null);

/**
 * Every revision of one product, newest first: who drafted it (ESS staff are always "ESS team"), when it was sent,
 * the decision (always by "ESS team") with the reason, and what it changed.
 */
export function SellerHistory({ revisions }: { revisions: readonly SellerRevision[] }) {
  if (revisions.length === 0) {
    return (
      <div className="p-card rounded-[24px] p-4 text-ink sm:p-5">
        <p className="text-muted">No changes have been made to this product yet.</p>
      </div>
    );
  }
  return (
    <ul aria-label="History" className="flex flex-col gap-4">
      {revisions.map((rev) => {
        const fields = changedFields(rev.kind === 'NEW' ? null : rev.before, rev.payload);
        const decision = decisionWord(rev);
        return (
          <li key={rev.id} className="p-card flex min-w-0 flex-col gap-3 rounded-[24px] p-4 text-ink sm:p-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ListingStatusBadge status={rev.status} closed={rev.closedByEss} />
              <span className="font-semibold">{rev.kind === 'NEW' ? 'New listing' : 'Change'}</span>
              {rev.authorKind === 'SELLER' && (
                <a href={sellerListingHref(rev.id)} className={cn(linkStyles, 'min-w-11')}>
                  Open
                </a>
              )}
            </div>
            <p className="text-sm break-words text-muted">
              Drafted by {authorName(rev)} on {when(rev.createdAt)}
              {rev.submittedAt ? ` · Sent for review on ${when(rev.submittedAt)}` : ''}
              {decision ? ` · ${decision} by ${ESS_TEAM} on ${when(rev.reviewedAt)}` : ''}
            </p>
            {rev.reviewReason && <p className="break-words">Reason: {rev.reviewReason}</p>}
            {fields.length > 0 && <ChangeTable forSeller label="Fields" fields={fields} before={rev.kind === 'NEW' ? null : rev.before} after={rev.payload} noBefore={rev.kind === 'NEW' ? 'New listing' : 'Not recorded'} />}
          </li>
        );
      })}
    </ul>
  );
}

/** A listing the seller can only look at (waiting for review, finished, or ESS's own draft): who, when, what changes. */
export function ListingSummary({ revision: rev }: { revision: SellerRevision }) {
  const fields = changedFields(rev.kind === 'NEW' ? null : rev.before, rev.payload);
  const decision = decisionWord(rev);
  return (
    <div className="flex flex-col gap-5">
      <div className="p-card flex flex-col gap-2 rounded-[24px] p-4 text-ink sm:p-5">
        <p className="text-sm break-words text-muted">
          Drafted by {authorName(rev)} on {when(rev.createdAt)}
          {rev.submittedAt ? ` · Sent for review on ${when(rev.submittedAt)}` : ''}
          {decision ? ` · ${decision} by ${ESS_TEAM} on ${when(rev.reviewedAt)}` : ''}
        </p>
        {rev.reviewReason && !rev.closedByEss && <p className="break-words">Reason: {rev.reviewReason}</p>}
      </div>
      <section aria-label="Changes" className="p-card rounded-[24px] p-2 text-ink sm:p-3">
        {fields.length > 0 ? (
          <ChangeTable forSeller fields={fields} before={rev.kind === 'NEW' ? null : rev.before} after={rev.payload} noBefore={rev.kind === 'NEW' ? 'New listing' : 'Not recorded'} />
        ) : (
          <p className="p-3 text-muted">Nothing is different from the live listing.</p>
        )}
      </section>
    </div>
  );
}
