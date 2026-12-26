/**
 * The seller's messages (S14 R2.4), client-safe. PYS sends a kind, a subject and a note; the sentences are here. Subject
 * and note are other people's text: they are only ever shown as text.
 */
import { SELLER_COMPANY_PATH } from './company';
import { SELLER_ENQUIRIES_PATH } from './enquiries';
import { isRevisionId, sellerListingHref } from './listings';

/** PYS SellerMessage. `kind` may be one this website does not know yet. */
export interface SellerNotification {
  id: string;
  kind: string;
  subject: string | null;
  note: string | null;
  /** Listing messages only. */
  revisionId: string | null;
  at: string;
  read: boolean;
}

/** GET /seller/notifications: 20 a page, `page` from 1. */
export interface SellerNotificationPage {
  messages: SellerNotification[];
  page: number;
  hasMore: boolean;
}

export const SELLER_MESSAGES_PATH = '/seller/messages';
export const sellerMessagesHref = (page = 1): string => (page > 1 ? `${SELLER_MESSAGES_PATH}?page=${page}` : SELLER_MESSAGES_PATH);

/** PYS's page number from the address (1 = newest); anything odd is the first page. */
export function askedPage(value: string | string[] | undefined): number {
  const asked = (Array.isArray(value) ? value[0] : value) ?? '';
  return /^\d{1,4}$/.test(asked) && Number(asked) >= 1 ? Number(asked) : 1;
}

const UNKNOWN = 'You have a new message from ESS.';

export function messageSentence({ kind, subject, note }: Pick<SellerNotification, 'kind' | 'subject' | 'note'>): string {
  const listing = subject ? `your listing "${subject}"` : 'your listing';
  const enquiry = subject ? ` ${subject}` : '';
  const reason = note ? ` Reason: ${note}` : '';
  switch (kind) {
    case 'LISTING_APPROVED':
      return `ESS approved ${listing}.`;
    case 'LISTING_REJECTED':
      return `Your listing${subject ? ` "${subject}"` : ''} was not approved.${reason}`;
    case 'ENQUIRY_ASSIGNED':
      return `New enquiry${enquiry}. Open it and send your price.`;
    case 'ENQUIRY_OVERDUE':
      return `Enquiry${enquiry} is still waiting for your price.`;
    case 'SELLER_SUSPENDED':
      return 'ESS suspended your seller account. Call ESS.';
    case 'SELLER_REACTIVATED':
      return 'Your seller account is active again.';
    case 'CHANGE_REQUEST_DECIDED':
      // The subject of this kind is the decision.
      if (subject === 'APPLIED') return 'ESS changed your company details as you asked.';
      if (subject === 'REJECTED') return `ESS did not change your company details.${reason}`;
      return UNKNOWN;
    default:
      return UNKNOWN;
  }
}

/** Where the message leads, or null. */
export function messageLink({ kind, revisionId }: Pick<SellerNotification, 'kind' | 'revisionId'>): { href: string; label: string } | null {
  switch (kind) {
    case 'LISTING_APPROVED':
    case 'LISTING_REJECTED':
      return revisionId && isRevisionId(revisionId) ? { href: sellerListingHref(revisionId), label: 'Open the listing' } : null;
    case 'ENQUIRY_ASSIGNED':
    case 'ENQUIRY_OVERDUE':
      return { href: SELLER_ENQUIRIES_PATH, label: 'Open enquiries' };
    case 'CHANGE_REQUEST_DECIDED':
      return { href: SELLER_COMPANY_PATH, label: 'Open company details' };
    default:
      return null;
  }
}
