/**
 * The seller's AC enquiries (S14 R2.3), client-safe: PYS's answer shapes for /ess/seller/enquiries, the tabs, the fixed
 * texts and the close and note rules. PYS decides everything (which lines a seller sees, and what may be changed).
 */
import type { EnquiryCloseReason, EnquiryLineStatus } from '@/lib/admin/types';
import { ENQUIRY_CHANGED } from './messages';

/** PYS SellerEnquiryLine: one enquiry line that ESS passed to this seller. */
export interface SellerEnquiryLine {
  lineId: string;
  intakeNumber: string;
  receivedAt: string;
  /** When the line was handed to the seller. */
  sentAt: string;
  productId: string | null;
  productName: string;
  quantity: number;
  /** null when not taken. */
  notes: string | null;
  status: EnquiryLineStatus;
  listedPrice: number | null;
  /** `at` goes back to PYS byte for byte with a new price (expectedQuotedAt). `note` is null when not taken. */
  quote: { total: number; note: string | null; at: string; via: 'STAFF' | 'SELLER' | null } | null;
  /** Only while the line waits for a price. */
  priceDueAt: string | null;
  late: boolean;
  closeReason: EnquiryCloseReason | null;
  /** ESS removed the customer's details from this seller's view (S14 R2.4). Missing from an older PYS. */
  customerRemoved?: boolean;
  /**
   * null when not taken: the customer details are removed. There is no email (decision D-EMAIL = no): if that changes,
   * this type and the card (components/seller/enquiry-card.tsx) must change too. `area` can hold a whole street line.
   */
  customer: { name: string; phone: string; area: string | null; city: string | null; pincode: string | null; message: string | null } | null;
}

/** GET /seller/enquiries: 20 a page, `page` from 1. */
export interface SellerEnquiryPage {
  enquiries: SellerEnquiryLine[];
  page: number;
  hasMore: boolean;
}

/** GET /seller/overview: lines waiting for this seller's price; overdue and escalated are among them. */
export interface SellerOverview {
  enquiries: { waiting: number; overdue: number; escalated: number };
}

/** Home's line about the waiting enquiries; late = overdue and escalated together. */
export function waitingEnquiriesText({ waiting, overdue, escalated }: SellerOverview['enquiries']): string {
  if (waiting === 0) return 'No enquiries are waiting for your price';
  const late = overdue + escalated;
  return `${waiting === 1 ? '1 enquiry is' : `${waiting} enquiries are`} waiting for your price${late > 0 ? ` (${late} late)` : ''}`;
}

export type SellerEnquiryTabKey = 'waiting' | 'sent' | 'closed';

export const SELLER_ENQUIRY_TABS: ReadonlyArray<{ key: SellerEnquiryTabKey; label: string; empty: string }> = [
  { key: 'waiting', label: 'Waiting for your price', empty: 'No enquiries are waiting for your price.' },
  { key: 'sent', label: 'Price sent', empty: 'No prices sent yet.' },
  { key: 'closed', label: 'Closed', empty: 'No closed enquiries yet.' },
];

export const SELLER_ENQUIRIES_PATH = '/seller/enquiries';
/** The page heading: the focus goes there when a message above the list is dismissed. */
export const ENQUIRIES_HEADING_ID = 'enquiries-heading';
/** A tab of the list, on PYS's page number (1 = first). Never holds customer details. */
export const sellerEnquiriesHref = (tab: SellerEnquiryTabKey, page = 1): string =>
  `${SELLER_ENQUIRIES_PATH}?tab=${tab}${page > 1 ? `&page=${page}` : ''}`;

/** The reasons a seller may give for "Not taken" ("Seller did not answer" is for ESS staff only). */
export const SELLER_CLOSE_REASONS: ReadonlyArray<{ value: EnquiryCloseReason; label: string }> = [
  { value: 'CUSTOMER_NOT_INTERESTED', label: 'Customer not interested' },
  { value: 'OTHER', label: 'Other' },
];

/** PYS refuses these in a price note, which goes to the customer in an email sent in ESS's name. */
const LINK_OR_PAYMENT_ID = /(:\/\/|www\.|@|\b[a-z0-9-]+\.(com|in|net|org|co|link|me|io|ly|gl|gle|shop|store|xyz|app|site|online|info|biz|page|cc)\b)/i;
/** The same test as PYS: full-width and invisible characters must not hide one. Only this copy is tested, the note is sent as typed. */
export const hasLinkOrPaymentId = (note: string): boolean => LINK_OR_PAYMENT_ID.test(note.normalize('NFKC').replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, ''));

export const SELLER_ENQUIRY_TEXT = {
  changed: ENQUIRY_CHANGED,
  gone: "We couldn't find this enquiry. Reload the list.",
  noteTooLong: 'Keep the note to 500 characters or fewer.',
  noteBlocked: 'Links, email addresses and payment IDs are not allowed in this note.',
  noteForEss: 'Write a short note for ESS',
  chooseReason: 'Choose why it was not taken.',
  chooseResult: 'Choose Sold or Not taken.',
  checkDetails: 'Please check the details and try again.',
} as const;
