import { normalizeIndianMobile } from '@/lib/request-schema';
import type { AdminEnquiryLine, EnquiryCloseReason, EnquiryLineStatus, RawEnquiryLine } from './types';

/**
 * The AC enquiries screen (client-safe). PYS line statuses (essAdmin.service.ts): a line waits for
 * the seller's price (QUOTE_PENDING), is priced (QUOTED), then is sold (FULFILLED) or not taken
 * (CANCELLED). PYS lets a priced line be priced again or closed; a closed line cannot change (409).
 */

export type EnquiryTabKey = 'waiting' | 'sent' | 'closed';

export interface EnquiryTabDef {
  key: EnquiryTabKey;
  label: string;
  statuses: readonly EnquiryLineStatus[];
  /** Shown when the tab has no lines. */
  empty: string;
}

export const ENQUIRY_TABS: readonly EnquiryTabDef[] = [
  { key: 'waiting', label: 'Waiting for your price', statuses: ['QUOTE_PENDING'], empty: 'No AC enquiries are waiting for your price.' },
  { key: 'sent', label: 'Price sent', statuses: ['QUOTED'], empty: 'No prices sent yet.' },
  { key: 'closed', label: 'Closed', statuses: ['FULFILLED', 'CANCELLED'], empty: 'No closed AC enquiries yet.' },
];

/** Which tab a line belongs to (null for a status this screen does not show). */
export function enquiryTab(status: string): EnquiryTabKey | null {
  return ENQUIRY_TABS.find((t) => (t.statuses as readonly string[]).includes(status))?.key ?? null;
}

/** ?tab= from the address: the first value if given twice; anything unknown is "waiting". */
export function enquiryTabParam(value: string | string[] | undefined): EnquiryTabKey {
  const v = Array.isArray(value) ? value[0] : value;
  return ENQUIRY_TABS.some((t) => t.key === v) ? (v as EnquiryTabKey) : 'waiting';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ?seller= from the address: a seller id (UUID) or nothing. Anything else is ignored, never sent on. */
export function enquirySellerParam(value: string | string[] | undefined): string | null {
  const v = (Array.isArray(value) ? value[0] : value)?.trim();
  return v && UUID.test(v) ? v : null;
}

export const enquiriesHref = (tab: EnquiryTabKey, sellerId?: string | null): string =>
  `/admin/enquiries?tab=${tab}${sellerId ? `&seller=${sellerId}` : ''}`;

/** The PYS list address, narrowed to one seller when one is chosen. */
export const enquiriesPath = (sellerId?: string | null): string => (sellerId ? `/enquiries?sellerId=${sellerId}` : '/enquiries');

/** Close reasons for "Not taken" (exactly these three, as PYS accepts). */
export const CLOSE_REASONS: ReadonlyArray<{ value: EnquiryCloseReason; label: string }> = [
  { value: 'SELLER_NO_RESPONSE', label: 'Seller did not answer' },
  { value: 'CUSTOMER_NOT_INTERESTED', label: 'Customer not interested' },
  { value: 'OTHER', label: 'Other' },
];
export const closeReasonLabel = (reason: string | null): string | null => CLOSE_REASONS.find((r) => r.value === reason)?.label ?? null;

/** Fills what an older PYS leaves out (no deadlines, no hand-over); an unknown seller stays unknown. */
export function normalizeEnquiry(raw: RawEnquiryLine): AdminEnquiryLine {
  return {
    ...raw,
    quotedVia: raw.quotedVia ?? null,
    sellerNotifiedAt: raw.sellerNotifiedAt ?? null,
    waitingSince: raw.waitingSince ?? null,
    due: raw.due ?? { handoverDueAt: null, priceDueAt: null, escalateAt: null, flag: null },
    closeReason: raw.closeReason ?? null,
    closeNote: raw.closeNote ?? null,
  };
}

/** The badge for a line past a deadline; nothing when it is on time or PYS gave no flag. */
export function dueLabel(due: AdminEnquiryLine['due'] | null | undefined): { text: string; tone: 'overdue' | 'escalate' } | null {
  if (due?.flag === 'OVERDUE') return { text: 'Overdue', tone: 'overdue' };
  if (due?.flag === 'ESCALATE') return { text: 'Escalate', tone: 'escalate' };
  return null;
}

/** How many lines each tab has. */
export function tabCounts(lines: ReadonlyArray<Pick<AdminEnquiryLine, 'status'>>): Record<EnquiryTabKey, number> {
  const counts: Record<EnquiryTabKey, number> = { waiting: 0, sent: 0, closed: 0 };
  for (const line of lines) {
    const tab = enquiryTab(line.status);
    if (tab) counts[tab] += 1;
  }
  return counts;
}

/**
 * Links to reach the customer. These open the phone or WhatsApp; they are not addresses of this
 * site, so the number never reaches its address bar, history or logs.
 */
export function whatsappHref(phone: string): string | null {
  const mobile = normalizeIndianMobile(phone ?? '');
  return mobile ? `https://wa.me/91${mobile}` : null;
}

/** A mobile as +91…; another number (e.g. a landline) as its digits; no digits → null. */
export function telHref(phone: string): string | null {
  const mobile = normalizeIndianMobile(phone ?? '');
  if (mobile) return `tel:+91${mobile}`;
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 6 ? `tel:${digits}` : null;
}

/** Messages shared by the server actions and the screen. */
export const ENQUIRY_MESSAGES = {
  alreadyUpdated: 'This enquiry was already updated. Refresh to see the latest.',
  gone: "We couldn't find this enquiry any more. Refresh to see the latest.",
  unreachable: "We couldn't reach PYS. It may be waking up — try again in a minute.",
  signIn: 'Please sign in again.',
  forbidden: "You don't have access to this.",
  noteTooLong: 'Keep the note to 500 characters or fewer.',
  noteRequired: 'Write a note first.',
  chooseReason: 'Choose why it was not taken.',
  checkFields: 'Please check the price and note, then try again.',
  chooseResult: 'Choose Sold or Not taken.',
  priceSent: 'Price sent. The customer gets an email and can see it on the tracking page.',
  priceUpdated: 'Price updated. The customer gets an email with the new price.',
  priceUnchanged: 'Nothing changed: that is already the price and note sent. No email was sent.',
  sold: 'Marked as sold.',
  notTaken: 'Marked as not taken.',
  handedOver: 'Marked as sent to the seller. You can now send a price.',
  alreadyHandedOver: 'The seller was already told about this enquiry.',
  copied: 'Details copied. Paste them to the seller, then mark them as sent.',
  copyFailed: "We couldn't copy the details. Select and copy them yourself, or try again.",
  noteSaved: 'Note saved.',
  detailsFirst: 'Send details to the seller first',
  removeQuestion: 'The seller will no longer see this customer. This cannot be undone.',
  removeLimit: 'Details the seller has already seen or received cannot be taken back.',
  removed: "Removed from the seller's view.",
} as const;

/** Quote, close and chase notes: up to 500 characters (PYS). */
export const NOTE_MAX = 500;
