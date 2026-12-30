/**
 * Shapes of the PYS ESS admin API (/api/v1/ess/admin), mirrored from PYS
 * (server/src/middleware/essActor.ts, server/src/services/essAdmin.service.ts).
 */

import type { SellerDisclosure } from '@/lib/pys/types';

export type EssRole = 'ESS_ADMIN' | 'ESS_STAFF';

/** The signed-in person (GET /me). A PYS Admin always has ESS_ADMIN in `roles`. */
export interface AdminMe {
  roles: EssRole[];
  isPysAdmin: boolean;
  name: string | null;
  email: string | null;
}

/** GET /overview (essAdminService.overview). */
export interface AdminOverview {
  requests: { pendingReview: number; last24Hours: number; sellerInterestPending: number };
  products: { total: number; published: number };
  content: { blocksWithUnpublishedChanges: number };
  /** Open AC enquiry lines past their deadline (S14 F6-17). Absent from an older PYS. */
  enquiries?: { overdue: number; escalate: number };
  /** Sellers' change requests waiting for ESS Admin (S14 R2.4). Absent from an older PYS. */
  changeRequests?: number;
}

/**
 * One website request in GET /leads (PYS IntakeDto). Only the fields the site reads are listed;
 * PYS sends more (address, AC details, lines …).
 */
export interface AdminLead {
  id: string;
  intakeNumber: string;
  trackingCode: string;
  kind: string;
  status: string;
  contact: { name: string; phone: string; email: string | null };
  createdAt: string;
}

/** GET /leads: one page, newest first (oldest first when filtered to "waiting for approval"). */
export interface AdminLeadsPage {
  items: AdminLead[];
  total: number;
  page: number;
  pageSize: number;
}

export type EnquiryLineStatus = 'QUOTE_PENDING' | 'QUOTED' | 'FULFILLED' | 'CANCELLED';
export type EnquiryDueFlag = 'ON_TIME' | 'OVERDUE' | 'ESCALATE';
export type EnquiryCloseReason = 'SELLER_NO_RESPONSE' | 'CUSTOMER_NOT_INTERESTED' | 'OTHER';

/**
 * One AC line in GET /enquiries ({ enquiries: [...] }, newest first), as PYS EnquiryLine.
 * Prices are rupees per AC, GST included. `customer` is shown only on the AC enquiries screen.
 */
export interface AdminEnquiryLine {
  lineId: string;
  intakeNumber: string;
  trackingCode: string;
  receivedAt: string;
  productId: string | null;
  productName: string;
  quantity: number;
  notes: string | null;
  status: EnquiryLineStatus;
  listedPrice: number | null;
  quote: { total: number; note: string | null; at: string | null } | null;
  quotedVia: 'STAFF' | 'SELLER' | null;
  /** The seller this line is for (any seller; ESS is first-party). Absent from an older PYS during a deploy or rollback. */
  seller?: { id: string; code: string; name: string; isFirstParty: boolean; status: string };
  /** When ESS marked the details as sent to the seller; null until then. */
  sellerNotifiedAt: string | null;
  /**
   * S14 R2.3: AUTO = shown in the seller's own account by itself, STAFF = sent by hand. Absent from an older PYS, which
   * also refuses expectedQuotedAt on a staff price: normalizeEnquiry must leave it absent.
   */
  sellerNotifiedVia?: 'STAFF' | 'AUTO' | null;
  /** Approval time while waiting for a price, price time once priced; null when closed. */
  waitingSince: string | null;
  /** Deadlines, India time ("2026-12-14T13:00:00+05:30"). */
  due: { handoverDueAt: string | null; priceDueAt: string | null; escalateAt: string | null; flag: EnquiryDueFlag | null };
  closeReason: EnquiryCloseReason | null;
  /** The chase note while the line is open; the close note after. */
  closeNote: string | null;
  /**
   * S14 R2.4: when staff removed the customer from the seller's view; null when they have not. Absent from an older PYS,
   * which cannot remove it either.
   */
  customerRemovedAt?: string | null;
  customer: {
    name: string;
    phone: string;
    email: string | null;
    area: string | null;
    city: string | null;
    pincode: string | null;
    message: string | null;
  };
}

/** Fields an older PYS (before the marketplace release) does not send. */
type NewEnquiryKeys = 'quotedVia' | 'seller' | 'sellerNotifiedAt' | 'waitingSince' | 'due' | 'closeReason' | 'closeNote';

/** One line as it may arrive over the wire: possibly without the marketplace fields. */
export type RawEnquiryLine = Omit<AdminEnquiryLine, NewEnquiryKeys> & Partial<Pick<AdminEnquiryLine, NewEnquiryKeys>>;

/**
 * One website text block in GET /content ({ blocks: [...] }, by key), as PYS essAdminService
 * listContent. `publishedVersion` 0 and `publishedAt` null = never published. `adminOnly`: business
 * and legal blocks, which only an ESS Admin can change.
 */
export interface AdminContentSummary {
  key: string;
  publishedVersion: number;
  publishedAt: string | null;
  draftUpdatedAt: string | null;
  hasUnpublishedChanges: boolean;
  adminOnly: boolean;
}

/**
 * GET /content/:key, and the answer of PUT /content/:key (save draft) and POST
 * /content/:key/publish, as PYS essAdminService getContent. Publishing copies `draft` to
 * `published` and adds one to the version. A key PYS has never stored is 404.
 */
export interface AdminContentBlock {
  key: string;
  draft: unknown;
  published: unknown | null;
  publishedVersion: number;
  publishedAt: string | null;
  draftUpdatedAt: string | null;
  adminOnly: boolean;
  history: Array<{ version: number; publishedAt: string }>;
}

/**
 * One product in GET /products ({ products: [...] }, in shop order) and the answer of
 * (PYS no longer has POST /products or PATCH /products/:id: changes go through listings.) As PYS essAdminService mapAdminProduct. Prices are rupees,
 * GST included (null = price on request). `isPublished` false = hidden from the website.
 * `imageUrl` is a full address (see lib/product-photo.ts).
 */
export interface AdminProduct {
  id: string;
  name: string;
  category: string;
  brand: string | null;
  modelNumber: string | null;
  tonnage: string | null;
  starRating: string | null;
  price: number | null;
  mrp: number | null;
  stock: number;
  inStock: boolean;
  isCustomQuote: boolean;
  description: string | null;
  coolingCapacity: string | null;
  powerConsumption: string | null;
  refrigerant: string | null;
  noiseLevel: string | null;
  dimensions: string | null;
  warranty: string | null;
  keyFeatures: string[];
  imageUrl: string | null;
  spaceType: string | null;
  idealFor: string | null;
  countryOfOrigin: string | null;
  manufacturerName: string | null;
  manufacturerAddress: string | null;
  consumerCare: string | null;
  isPublished: boolean;
  displayOrder: number;
  seller: SellerDisclosure | null;
  updatedAt: string | null;
  /** The product's open change (DRAFT or SUBMITTED), if any: at most one. */
  pendingRevision?: { id: string; status: string } | null;
  /** S14 R2.2: who took the product down (null when shown, or not sent by an older PYS). */
  takenDownBy?: 'STAFF' | 'SELLER' | null;
}

/**
 * GET /catalog-display, and the answer of PATCH /catalog-display, as PYS essAdminService
 * getCatalogDisplay: every service and AMC plan (also those switched off in PYS), each list in
 * display order. `isPublic` false = hidden from the website; `isActive` false = switched off in PYS
 * (never on the website). AMC `code` is the public code (the plan code when there is none).
 */
export interface AdminDisplayService {
  code: string;
  name: string;
  category: string;
  isPublic: boolean;
  isActive: boolean;
  displayOrder: number;
}
export interface AdminDisplayPlan extends AdminDisplayService {
  planCode: string;
}
export interface AdminCatalogDisplay {
  services: AdminDisplayService[];
  amcPlans: AdminDisplayPlan[];
}

/** One service in GET /prices (PYS essAdminService price list). `basePrice`/`total`: null = price after inspection. */
export interface AdminServicePrice {
  code: string;
  name: string;
  category: string;
  pricingModel: 'FIXED' | 'FROM' | 'QUOTE_AFTER_DIAGNOSIS' | (string & {});
  basePrice: number | null;
  gstRatePercent: number;
  total: number | null;
  /** On the public website only when both are true; otherwise the row is shown as "Not on the website". */
  isPublic: boolean;
  isActive: boolean;
  /** Passed back to PYS exactly as received (PATCH expectedUpdatedAt); never through Date. */
  updatedAt: string;
}

/** Yearly AMC rates before GST; null = that size is not offered. */
export interface AdminPlanRates {
  splitSmall: number | null;
  splitLarge: number | null;
  windowSmall: number | null;
  windowLarge: number | null;
  flat: number | null;
}

/** One AMC plan in GET /prices. */
export interface AdminPlanPrice {
  code: string;
  planCode: string;
  name: string;
  category: string;
  pricingModel: 'TIERED_TONNAGE' | 'FLAT_PER_UNIT' | (string & {});
  rates: AdminPlanRates;
  gstRatePercent: number;
  isPublic: boolean;
  isActive: boolean;
  updatedAt: string;
}

/** GET /prices (ESS Staff and ESS Admin). */
export interface AdminPrices {
  services: AdminServicePrice[];
  amcPlans: AdminPlanPrice[];
}

/** One change in PATCH /catalog-display { items } (PYS catalogDisplayPatchSchema, strict). */
export interface DisplayPatchItem {
  type: 'SERVICE' | 'AMC';
  code: string;
  isPublic?: boolean;
  displayOrder?: number;
}

/**
 * One pincode prefix in GET /service-areas ({ areas: [...] }, by prefix), and in the answers of
 * PUT /service-areas and DELETE /service-areas/:prefix, as PYS essAdminService listAreas. The
 * public pincode check uses the longest matching prefix; `isActive` false there = not covered.
 */
export interface AdminServiceArea {
  pincodePrefix: string;
  label: string;
  isActive: boolean;
  notes: string | null;
  updatedAt: string | null;
}

/**
 * One active ESS role in GET /users ({ users: [...] }, oldest first), and in the answers of
 * POST /users and DELETE /users/:id, as PYS essAdminService listUsers. A person with both roles
 * has two rows. PYS Admins are ESS Admins without a row here (unless also given one).
 */
export interface AdminUser {
  grantId: string;
  role: EssRole;
  grantedAt: string;
  profileId: string;
  name: string | null;
  email: string | null;
}

/** POST /users body (PYS roleGrantSchema, strict). */
export interface RoleGrantInput {
  email: string;
  fullName?: string;
  role: EssRole;
}

/** PUT /service-areas body (PYS serviceAreaSchema, strict). */
export interface ServiceAreaInput {
  pincodePrefix: string;
  label: string;
  isActive: boolean;
  notes: string | null;
}

/** One request in GET /change-requests, as PYS StaffChangeRequestView (S14 R2.4). ESS Admin only. */
export interface AdminChangeRequest {
  id: string;
  status: 'PENDING' | 'APPLIED' | 'REJECTED';
  /** `from`: when the request was sent; `to`: asked for; `current`: on the seller now. null = empty. */
  changes: Array<{ field: string; from: string | null; to: string | null; current: string | null }>;
  at: string;
  decidedAt: string | null;
  reason: string | null;
  seller: { id: string; code: string; name: string; status: string };
  /** Open requests only; always false once decided. */
  clearsVerification: boolean;
}

export interface AdminChangeRequestPage {
  requests: AdminChangeRequest[];
  page: number;
  hasMore: boolean;
}

export interface KindCounts {
  service: number;
  newAc: number;
  amc: number;
  message: number;
}

/** GET /insights: the numbers of the new Overview. Absent from an older PYS. */
export interface AdminInsights {
  /** 30 India days, oldest first; the counts in `requests` are one for each. */
  days: string[];
  requests: { service: number[]; newAc: number[] };
  kinds: { week: KindCounts; month: KindCounts };
  week: { now: number; before: number };
  needPrice: { total: number; late: number };
  steps: { asked: number; sentToSeller: number; priced: number; sold: number };
  topProducts: { id: string; name: string; photoUrl: string | null; count: number }[];
  activity: { id: string; at: string; action: string; subject: string | null }[];
}
