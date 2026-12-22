/**
 * The seller's listings and stock (S14 R2.2), client-safe: PYS's answer shapes for /ess/seller, the fixed texts the
 * seller screens show, and what a seller may do. PYS decides everything (the seller always comes from the session,
 * another seller's id is 404); these rules only keep a screen from offering a button PYS would refuse.
 */
import type { RevisionStatus, RevisionView } from '@/lib/admin/listings';
import { ESS_DRAFT, SELLER_NOT_ACTIVE, SELLER_SUSPENDED, TAKEN_DOWN_BY_ESS } from './messages';
import type { SellerMe } from './pys-seller';

export type AuthorKind = 'STAFF' | 'SELLER';

/** PYS ProductSummary (GET /seller/products): one live product of this seller, taken-down ones included. */
export interface ProductSummary {
  productId: string;
  name: string | null;
  price: number | null;
  stock: number;
  isPublished: boolean;
  takenDownBy: AuthorKind | null;
  openRevision: { id: string; status: 'DRAFT' | 'SUBMITTED'; authorKind: AuthorKind } | null;
  lastRejection: { reason: string | null; at: string } | null;
  /** S14 R2.2b: the latest review, if ESS closed the seller's unsent draft. Absent from an older PYS. */
  lastClosed?: { id: string; reason: string | null; at: string } | null;
}

/** PYS RevisionView in seller scope: staff names already arrive as "ESS team". */
export type SellerRevision = RevisionView & { authorKind: AuthorKind };

/** The answer of stock, take-down and put-back (PYS writeNow). */
export interface ProductNow {
  productId: string;
  stock: number;
  isPublished: boolean;
  takenDownBy: AuthorKind | null;
}

/** What a seller sees instead of an ESS staff person's name. */
export const ESS_TEAM = 'ESS team';

export const SELLER_LISTING_TEXT = {
  live: 'Live',
  takenDown: 'Taken down',
  changeWaiting: 'Change waiting',
  draftNotSent: 'Draft not sent',
  essDraftLabel: 'ESS is preparing a change',
  closedLabel: 'Draft closed by ESS',
  closedDraft: 'ESS closed your draft. It was not sent for review, and nothing changed on the website.',
  reused: 'These are the details of your earlier listing. Saving makes a new draft; the earlier listing stays as it is.',
  notOnWebsite: 'Not on the website',
  rejected: 'Rejected',
  takenDownByEss: 'Taken down by ESS. Contact ESS to show it again.',
  takenDownConflict: TAKEN_DOWN_BY_ESS,
  essDraft: ESS_DRAFT,
  photoHint: 'Upload a JPEG, PNG or WebP photo up to 5 MB. Only a photo you upload here can be approved.',
  gone: "We couldn't find this listing. It may have been removed.",
  signIn: 'Please sign in again.',
  passwordFirst: 'Please set your password first.',
  noAccess: 'This account has no access to the seller area.',
  uploadFailed: 'The upload could not be prepared. Please try again.',
  takenDownDone: 'Taken down. It is no longer on the website.',
  putBackDone: 'Put back. It is on the website again.',
  stockSaved: 'Stock saved.',
} as const;

/**
 * The labels of one product row: live or taken down, then what is open ("Change waiting" only once it was sent), or the
 * last decision with its reason.
 */
export function productLabels(p: Pick<ProductSummary, 'isPublished' | 'openRevision' | 'lastRejection' | 'lastClosed'>): string[] {
  const out: string[] = [p.isPublished ? SELLER_LISTING_TEXT.live : SELLER_LISTING_TEXT.takenDown];
  const withReason = (label: string, reason: string | null) => (reason ? `${label}: ${reason}` : label);
  if (p.openRevision?.status === 'SUBMITTED') out.push(SELLER_LISTING_TEXT.changeWaiting);
  else if (p.openRevision) out.push(p.openRevision.authorKind === 'STAFF' ? SELLER_LISTING_TEXT.essDraftLabel : SELLER_LISTING_TEXT.draftNotSent);
  else if (p.lastClosed) out.push(withReason(SELLER_LISTING_TEXT.closedLabel, p.lastClosed.reason));
  else if (p.lastRejection) out.push(withReason(SELLER_LISTING_TEXT.rejected, p.lastRejection.reason));
  return out;
}

/** The R2.1 notice for a seller that is not active (read-only), or null when it is active. */
export function readOnlyNotice(status: SellerMe['seller']['status']): string | null {
  if (status === 'ACTIVE') return null;
  return status === 'SUSPENDED' ? SELLER_SUSPENDED : SELLER_NOT_ACTIVE;
}

export type SellerListingAction = 'edit' | 'submit' | 'withdraw';

/**
 * What this seller may do to a revision. Only the authoring side may edit, send or withdraw it: an ESS draft offers
 * nothing. A non-active seller may only look.
 */
export function sellerListingActions(rev: Pick<SellerRevision, 'status' | 'authorKind'>, active: boolean): SellerListingAction[] {
  if (!active || rev.authorKind !== 'SELLER') return [];
  if (rev.status === 'DRAFT') return ['edit', 'submit', 'withdraw'];
  if (rev.status === 'SUBMITTED') return ['withdraw'];
  return [];
}

/**
 * "Use these details in a new draft": a finished listing the seller wrote (rejected, withdrawn, or closed by ESS). A new
 * draft is made; the finished one never changes. A change needs its product to still exist.
 */
export function canReuse(rev: Pick<SellerRevision, 'status' | 'authorKind' | 'kind' | 'live'>, active: boolean): boolean {
  if (!active || rev.authorKind !== 'SELLER' || (rev.status !== 'REJECTED' && rev.status !== 'WITHDRAWN')) return false;
  return rev.kind === 'NEW' || rev.live !== null;
}

const OPEN: readonly RevisionStatus[] = ['DRAFT', 'SUBMITTED'];
export const isOpen = (status: RevisionStatus) => OPEN.includes(status);

/** Who wrote a revision, as the seller sees it: ESS staff are always "ESS team", never a name. */
export function authorName(rev: Pick<SellerRevision, 'authorKind' | 'createdByName'>): string {
  return rev.authorKind === 'STAFF' ? ESS_TEAM : (rev.createdByName ?? 'your team');
}

/* ------------------------------------------------------------- addresses */

export const SELLER_PRODUCTS_PATH = '/seller/products';
export const SELLER_NEW_LISTING_PATH = '/seller/listings/new';
export const sellerProductHref = (id: string) => `${SELLER_PRODUCTS_PATH}/${encodeURIComponent(id)}`;
export const sellerChangeHref = (id: string) => `${sellerProductHref(id)}?change=1`;
export const sellerListingHref = (id: string) => `/seller/listings/${encodeURIComponent(id)}`;
/** The form filled with a finished listing's details: the new-listing form, or a change on its product. */
export const sellerReuseHref = (rev: Pick<SellerRevision, 'id' | 'kind' | 'productId'>) =>
  rev.kind === 'NEW' ? `${SELLER_NEW_LISTING_PATH}?from=${encodeURIComponent(rev.id)}` : `${sellerChangeHref(rev.productId)}&from=${encodeURIComponent(rev.id)}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isRevisionId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** ?page= as PYS counts it (0 = first); anything that is not a whole number from 0 up is the first page. */
export const pageNumber = (v: string | string[] | undefined): number => (typeof v === 'string' && /^\d{1,5}$/.test(v) ? Number(v) : 0);

/** /seller/products with its two lists on the given pages (`page`: live products, `new`: new listings). */
export function sellerProductsHref(page: number, newPage: number): string {
  const q = [page > 0 ? `page=${page}` : '', newPage > 0 ? `new=${newPage}` : ''].filter(Boolean).join('&');
  return q ? `${SELLER_PRODUCTS_PATH}?${q}` : SELLER_PRODUCTS_PATH;
}
