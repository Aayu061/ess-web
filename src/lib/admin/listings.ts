/**
 * "Listings" (S14 F3): every product change goes through a revision that an ESS Admin approves.
 * PYS decides everything (what is allowed, what is missing, who may approve); this file mirrors its
 * shapes and rules so a screen never offers a button PYS would refuse, and turns its answers into
 * words. Listing text is always shown as plain text, never as markup (Review Focus 5).
 */
import { formatInr } from '@/lib/format';
import { parseRupees } from './money';
import { CATEGORY_OPTIONS, toProductInput, type ProductField, type ProductFieldErrors, type ProductFormValues } from './product-form';
import { photoChoiceOf } from '@/lib/product-photo';
import type { AdminSeller } from './sellers';

export type RevisionStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export type RevisionKind = 'NEW' | 'CHANGE';

/** The approval fields (PYS LISTING_APPROVAL_FIELDS), in the order screens show them. */
export const LISTING_FIELDS = [
  'name',
  'category',
  'brand',
  'modelNumber',
  'tonnage',
  'starRating',
  'price',
  'mrp',
  'isCustomQuote',
  'description',
  'coolingCapacity',
  'powerConsumption',
  'refrigerant',
  'noiseLevel',
  'dimensions',
  'keyFeatures',
  'imageUrl',
  'warranty',
  'countryOfOrigin',
  'spaceType',
  'idealFor',
  'manufacturerName',
  'manufacturerAddress',
  'consumerCare',
] as const;
export type ListingField = (typeof LISTING_FIELDS)[number];

export const FIELD_LABELS: Record<ListingField, string> = {
  name: 'Name',
  category: 'Category',
  brand: 'Brand',
  modelNumber: 'Model number',
  tonnage: 'Tonnage',
  starRating: 'Star rating',
  price: 'Price (incl. GST)',
  mrp: 'MRP',
  isCustomQuote: 'Price on request',
  description: 'Description',
  coolingCapacity: 'Cooling capacity',
  powerConsumption: 'Power use',
  refrigerant: 'Refrigerant',
  noiseLevel: 'Noise',
  dimensions: 'Size',
  keyFeatures: 'Key features',
  imageUrl: 'Photo',
  warranty: 'Warranty',
  countryOfOrigin: 'Country of origin',
  spaceType: 'Space type',
  idealFor: 'Ideal for',
  manufacturerName: 'Manufacturer or importer',
  manufacturerAddress: 'Manufacturer or importer address',
  consumerCare: 'Consumer care (phone or email)',
};

/** The proposed values: only the fields a draft changes (every given field for a new listing). */
export type ListingPayload = Partial<Record<ListingField, unknown>>;

/** The live listing: the approval fields, plus the two that change at once. */
export type LiveListing = ListingPayload & { stock: number; isPublished: boolean };

/** PYS RevisionView (every listing read and write answers with it). */
export interface RevisionView {
  id: string;
  productId: string;
  sellerId: string;
  sellerName: string | null;
  kind: RevisionKind;
  status: RevisionStatus;
  /** S14 R2.2: which side wrote the draft (only that side may edit, send or withdraw it). Absent from an older PYS: staff. */
  authorKind?: 'STAFF' | 'SELLER';
  payload: ListingPayload;
  /** APPROVED: the live values the approval replaced. Open change: the live values now. Otherwise null. */
  before: Record<string, unknown> | null;
  live: LiveListing | null;
  createdBy: string;
  createdByName: string | null;
  submittedAt: string | null;
  submittedBy: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewReason: string | null;
  /** S14 R2.2b: ESS closed this seller draft before it was sent (status WITHDRAWN). Absent from an older PYS. */
  closedByEss?: boolean;
  createdAt: string;
  /** Sent back verbatim as `expectedUpdatedAt`; never re-parsed. */
  updatedAt: string;
  baseUpdatedAt: string | null;
}

export const STATUS_LABELS: Record<RevisionStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Waiting for review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
};
export const statusLabel = (s: RevisionStatus): string => STATUS_LABELS[s] ?? s;

export const STATUS_TONE: Record<RevisionStatus, string> = {
  DRAFT: 'bg-line/60 text-ink',
  SUBMITTED: 'bg-taxi/25 text-ink',
  APPROVED: 'bg-cool/12 text-cool',
  REJECTED: 'bg-heat/12 text-heat-text',
  WITHDRAWN: 'bg-line/60 text-muted',
};

export const LISTING_MESSAGES = {
  checkFields: 'Please check the highlighted details.',
  notSent: 'This listing is not ready to send for review.',
  nothingToSave: 'Nothing to save. Change something first.',
  photoForReview: 'Upload a photo before sending for review',
  chooseSeller: 'Choose the seller this product belongs to.',
  reason: 'A reason is needed to reject a listing.',
  closeReason: 'A reason is needed to close a draft.',
  reasonTooLong: 'Keep the reason to 500 characters or fewer.',
  changed: 'This listing changed, review it again.',
  notSaved: 'PYS could not save this. Please check it and try again.',
  gone: 'This listing is no longer in PYS. Go back to the list.',
  unreachable: "We couldn't reach PYS. It may be waking up — try again in a minute.",
  signIn: 'Please sign in again.',
  forbidden: "You don't have access to this.",
  stock: 'Enter a whole number from 0 to 1,00,000.',
  displayOrder: 'Enter a whole number from 0 to 1,00,000.',
  saved: 'Draft saved.',
  submitted: 'Sent for review.',
  withdrawn: 'Withdrawn.',
  approved: 'Approved. The change is live.',
  rejected: 'Rejected.',
  closed: 'Closed. The seller sees the reason and can start again.',
  photoCheck: 'The photo could not be checked just now. Please try again.',
  openDraft: 'This product already has a change waiting. Open it to continue.',
  sellerSent: 'Sent by the seller. You can approve or reject it.',
  sellerDraft: 'The seller has not sent this draft for review yet.',
  sellerDraftClose: 'If it was left behind, you can close it. The draft and its history are kept, and the seller sees your reason.',
} as const;

/** S14 R2.2: who took a hidden product down, as the admin product page says it. */
export const TAKEN_DOWN_LABEL: Record<'STAFF' | 'SELLER', string> = {
  STAFF: 'Taken down by ESS',
  SELLER: 'Taken down by the seller',
};

/** The decision ESS took, for "… by <name> on <date>"; null when nobody at ESS decided. */
export function decisionWord(rev: Pick<RevisionView, 'status' | 'closedByEss' | 'reviewedAt'>): 'Approved' | 'Rejected' | 'Closed' | null {
  if (!rev.reviewedAt) return null;
  if (rev.status === 'APPROVED') return 'Approved';
  if (rev.status === 'REJECTED') return 'Rejected';
  return rev.closedByEss ? 'Closed' : null;
}

/* ------------------------------------------------------------- what each person may do */

export type ListingAction = 'edit' | 'submit' | 'withdraw' | 'approve' | 'reject' | 'close';

/**
 * What this person may do to this revision, in the order the screen shows them. Mirrors PYS:
 * a DRAFT can be edited, sent or withdrawn (ESS Staff or Admin); a SUBMITTED one can be withdrawn
 * (Staff or Admin) and only an ESS Admin approves or rejects. A finished revision offers nothing.
 * S14 R2.2: a draft the seller wrote belongs to the seller: staff never edit, send or withdraw it;
 * once it is sent, an ESS Admin approves or rejects it. R2.2b: before that, an ESS Admin may close it with a reason.
 */
export function listingActions(rev: Pick<RevisionView, 'status' | 'authorKind'>, roles: readonly string[]): ListingAction[] {
  const admin = roles.includes('ESS_ADMIN');
  const staff = admin || roles.includes('ESS_STAFF');
  if (!staff) return [];
  if (rev.authorKind === 'SELLER') {
    if (!admin) return [];
    return rev.status === 'SUBMITTED' ? ['approve', 'reject'] : rev.status === 'DRAFT' ? ['close'] : [];
  }
  if (rev.status === 'DRAFT') return ['edit', 'submit', 'withdraw'];
  if (rev.status === 'SUBMITTED') return admin ? ['withdraw', 'approve', 'reject'] : ['withdraw'];
  return [];
}

/* ------------------------------------------------------------- before and after */

const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The fields the proposal changes, in screen order (known fields first, then any key PYS added
 * later, so a new field is never hidden from a reviewer). With no `before` (a new listing) every
 * field that has a value counts.
 */
export function changedFields(before: Record<string, unknown> | null | undefined, after: ListingPayload | null | undefined): string[] {
  const a = (after ?? {}) as Record<string, unknown>;
  const known = LISTING_FIELDS.filter((f) => Object.hasOwn(a, f));
  const extra = Object.keys(a).filter((k) => !(LISTING_FIELDS as readonly string[]).includes(k));
  return [...known, ...extra].filter((k) => (before ? !same(before[k], a[k]) : !isEmpty(a[k])));
}

export const fieldLabel = (key: string): string => (FIELD_LABELS as Record<string, string>)[key] ?? key;

/** A stored value as text (rendered as a React text node; line breaks kept by CSS, never markup). */
export function formatValue(key: string, value: unknown): string {
  if (isEmpty(value)) return 'Not set';
  if ((key === 'price' || key === 'mrp') && typeof value === 'number') return formatInr(value);
  if (key === 'category') return CATEGORY_OPTIONS.find((c) => c.value === value)?.label ?? String(value);
  if (key === 'spaceType' && value === 'all') return 'All spaces';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map((v) => String(v)).join('\n');
  return typeof value === 'string' || typeof value === 'number' ? String(value) : JSON.stringify(value);
}

/* ------------------------------------------------------------- what sending for review needs */

/** PYS's own sentences for what a listing needs before it goes for review (submitIssues), so the browser says the same. */
export const SUBMIT_MESSAGES = {
  mrp: 'Enter the MRP',
  mrpRange: 'MRP must be a number from 1 to 1,00,00,000',
  starRating: 'Enter the star rating',
  manufacturerName: 'Enter the manufacturer or importer',
  manufacturerAddress: 'Enter the manufacturer or importer address',
  consumerCare: 'Enter the consumer care phone or email',
} as const;

/**
 * What a draft still lacks before it may be sent for review (saving a draft never needs these). MRP:
 * empty or 0 is "Enter the MRP"; anything else that is not 1 to 1,00,00,000 gets PYS's range sentence.
 */
export function submitMissing(v: Pick<ProductFormValues, 'mrp' | 'starRating' | 'manufacturerName' | 'manufacturerAddress' | 'consumerCare'>): ProductFieldErrors {
  const out: ProductFieldErrors = {};
  const mrp = (v.mrp ?? '').trim();
  if (!mrp || Number(mrp.replace(/[₹,\s]|rs\.?|inr|\/-/gi, '')) === 0) out.mrp = SUBMIT_MESSAGES.mrp;
  else if (parseRupees(mrp) === null) out.mrp = SUBMIT_MESSAGES.mrpRange;
  for (const k of ['starRating', 'manufacturerName', 'manufacturerAddress', 'consumerCare'] as const) {
    if (!(v[k] ?? '').trim()) out[k] = SUBMIT_MESSAGES[k];
  }
  return out;
}

/* ------------------------------------------------------------- the draft form */

/** The form's starting values for a listing (live product, or live product with a draft's changes on top). */
export function listingFormValues(src: Record<string, unknown>): ProductFormValues {
  const text = (k: string) => (typeof src[k] === 'string' ? (src[k] as string) : '');
  const amount = (k: string) => (typeof src[k] === 'number' ? String(src[k]) : '');
  const category = text('category');
  return {
    id: '',
    name: text('name'),
    category: category || 'residential',
    brand: text('brand'),
    modelNumber: text('modelNumber'),
    tonnage: text('tonnage'),
    starRating: text('starRating'),
    price: src.isCustomQuote === true ? '' : amount('price'),
    mrp: amount('mrp'),
    stock: '',
    displayOrder: '',
    description: text('description'),
    keyFeatures: Array.isArray(src.keyFeatures) ? src.keyFeatures.map(String).join('\n') : '',
    warranty: text('warranty'),
    coolingCapacity: text('coolingCapacity'),
    powerConsumption: text('powerConsumption'),
    refrigerant: text('refrigerant'),
    noiseLevel: text('noiseLevel'),
    dimensions: text('dimensions'),
    countryOfOrigin: text('countryOfOrigin'),
    manufacturerName: text('manufacturerName'),
    manufacturerAddress: text('manufacturerAddress'),
    consumerCare: text('consumerCare'),
    photo: photoChoiceOf(typeof src.imageUrl === 'string' ? src.imageUrl : null) ?? '',
    shown: true,
  };
}

/** What a draft shows as its starting values: the live listing (a change) with the draft's fields on top. */
export function draftFormValues(rev: Pick<RevisionView, 'kind' | 'payload' | 'live'>): ProductFormValues {
  return listingFormValues({ ...(rev.kind === 'CHANGE' ? (rev.live ?? {}) : {}), ...rev.payload });
}

/** The form (checked the way PYS checks it) as a draft payload: only the 24 approval fields. */
export function toListingPayload(fd: FormData): { ok: true; payload: ListingPayload } | { ok: false; fields: ProductFieldErrors } {
  const r = toProductInput(fd, 'update');
  if (!r.ok) return r;
  const i = r.input;
  const payload: ListingPayload = {
    name: i.name,
    category: i.category,
    brand: i.brand,
    modelNumber: i.modelNumber,
    tonnage: i.tonnage,
    starRating: i.starRating,
    mrp: i.mrp,
    // PYS takes no empty price: "Price on request" is its own flag, sent with price 0 so the stored price
    // is cleared too (the shop treats 0 as "no price").
    price: i.price ?? 0,
    isCustomQuote: i.price === null,
    description: i.description,
    coolingCapacity: i.coolingCapacity,
    powerConsumption: i.powerConsumption,
    refrigerant: i.refrigerant,
    noiseLevel: i.noiseLevel,
    dimensions: i.dimensions,
    keyFeatures: i.keyFeatures,
    imageUrl: i.imageUrl,
    warranty: i.warranty,
    countryOfOrigin: i.countryOfOrigin,
    manufacturerName: i.manufacturerName,
    manufacturerAddress: i.manufacturerAddress,
    consumerCare: i.consumerCare,
  };
  return { ok: true, payload };
}

/** Only the fields of `next` that differ from `base` (a change draft never repeats what is already live). Price and MRP go together. */
export function diffPayload(next: ListingPayload, base: ListingPayload): ListingPayload {
  const out: ListingPayload = {};
  for (const k of Object.keys(next) as ListingField[]) {
    if (JSON.stringify(next[k] ?? null) !== JSON.stringify(base[k] ?? null)) out[k] = next[k];
  }
  if ('price' in out || 'mrp' in out || 'isCustomQuote' in out) {
    if (next.price !== undefined) out.price = next.price;
    out.mrp = next.mrp;
    out.isCustomQuote = next.isCustomQuote;
  }
  return out;
}

/** PYS 422 field names ("name", "payload.name") → the form box that shows the message. */
const FORM_FIELD: Record<string, ProductField> = {
  name: 'name',
  category: 'category',
  brand: 'brand',
  modelNumber: 'modelNumber',
  tonnage: 'tonnage',
  starRating: 'starRating',
  price: 'price',
  mrp: 'mrp',
  isCustomQuote: 'price',
  description: 'description',
  coolingCapacity: 'coolingCapacity',
  powerConsumption: 'powerConsumption',
  refrigerant: 'refrigerant',
  noiseLevel: 'noiseLevel',
  dimensions: 'dimensions',
  keyFeatures: 'keyFeatures',
  imageUrl: 'photo',
  warranty: 'warranty',
  countryOfOrigin: 'countryOfOrigin',
  manufacturerName: 'manufacturerName',
  manufacturerAddress: 'manufacturerAddress',
  consumerCare: 'consumerCare',
};

/**
 * PYS's messages (plain sentences like "Enter the brand") by form box. Names the form has no box
 * for (e.g. `payload`, a seller) come back in `other`, as sentences.
 */
export function pysListingFields(map: Record<string, string>): { fields: ProductFieldErrors; other: string[] } {
  const fields: ProductFieldErrors = {};
  const other: string[] = [];
  for (const [raw, message] of Object.entries(map)) {
    const name = raw.replace(/^payload\./, '').split('.')[0];
    const target = FORM_FIELD[name];
    if (target) fields[target] ??= message;
    else other.push(message);
  }
  return { fields, other };
}

/* ------------------------------------------------------------- addresses */

export const listingHref = (id: string) => `/admin/listings/${encodeURIComponent(id)}`;
export const historyHref = (productId: string) => `/admin/products/${encodeURIComponent(productId)}/history`;

export type ListingTab = 'review' | 'drafts' | 'rejected';
export const LISTING_TABS: ReadonlyArray<{ key: ListingTab; label: string; status: RevisionStatus }> = [
  { key: 'review', label: 'Waiting for review', status: 'SUBMITTED' },
  { key: 'drafts', label: 'Drafts', status: 'DRAFT' },
  { key: 'rejected', label: 'Rejected', status: 'REJECTED' },
];

export function listingTab(raw: string | string[] | undefined): ListingTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return LISTING_TABS.find((t) => t.key === v)?.key ?? 'review';
}

/* ------------------------------------------------------------- the seller picker (new listings) */

export interface SellerOption {
  id: string;
  name: string;
  code: string;
  status: AdminSeller['status'];
}

/** Sellers a new listing may be drafted for: ACTIVE and PENDING_REVIEW (approval is the real gate). */
export function sellerOptions(sellers: readonly Pick<AdminSeller, 'id' | 'name' | 'code' | 'status'>[]): SellerOption[] {
  return sellers
    .filter((s) => s.status === 'ACTIVE' || s.status === 'PENDING_REVIEW')
    .map(({ id, name, code, status }) => ({ id, name, code, status }));
}
