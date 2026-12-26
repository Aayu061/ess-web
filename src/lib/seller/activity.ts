/** What was done on a seller's account (S14 R2.4), client-safe: PYS's rows and the sentence for each action. */
import { formatInr } from '@/lib/format';
import { companyFieldLabel } from './company';

/** PYS SellerActivityItem. `action` may be one this website does not know yet. */
export interface SellerActivityItem {
  id: string;
  at: string;
  who: 'ESS' | 'YOU' | 'COLLEAGUE';
  /** A colleague's name; null for ESS and for your own rows. */
  name: string | null;
  action: string;
  subject: string | null;
  detail: string | null;
}

/** GET /seller/activity: 20 a page, `page` from 1. */
export interface SellerActivityPage {
  items: SellerActivityItem[];
  page: number;
  hasMore: boolean;
}

export const SELLER_ACTIVITY_PATH = '/seller/activity';
export const sellerActivityHref = (page = 1): string => (page > 1 ? `${SELLER_ACTIVITY_PATH}?page=${page}` : SELLER_ACTIVITY_PATH);

const listing = (i: SellerActivityItem) => (i.subject ? `the listing "${i.subject}"` : 'a listing');
const product = (i: SellerActivityItem) => (i.subject ? `"${i.subject}"` : 'a product');
const enquiry = (i: SellerActivityItem) => (i.subject ? `enquiry ${i.subject}` : 'an enquiry');
const money = (i: SellerActivityItem) => (i.detail && Number.isFinite(Number(i.detail)) ? formatInr(Number(i.detail)) : null);
/** "legalName, gstin" as ": legal name, GSTIN", or nothing. */
const fields = (i: SellerActivityItem) => {
  const names = (i.detail ?? '').split(', ').filter(Boolean).map(companyFieldLabel);
  return names.length > 0 ? `: ${names.map((n) => (n === 'GSTIN' ? n : n.toLowerCase())).join(', ')}` : '';
};
const STATUS: Record<string, string> = {
  ACTIVE: 'made your seller account active',
  SUSPENDED: 'suspended your seller account',
  PENDING_REVIEW: 'put your seller account back to waiting for review',
  REJECTED: 'did not accept your seller account',
};

/** What follows the person's name, per action. */
const DID: Record<string, (i: SellerActivityItem) => string> = {
  ESS_LISTING_DRAFTED: (i) => `saved a draft of ${listing(i)}`,
  ESS_LISTING_SUBMITTED: (i) => `sent ${listing(i)} for review`,
  ESS_LISTING_WITHDRAWN: (i) => `withdrew ${listing(i)}`,
  ESS_LISTING_APPROVED: (i) => `approved ${listing(i)}`,
  ESS_LISTING_REJECTED: (i) => `did not approve ${listing(i)}`,
  ESS_LISTING_CLOSED: (i) => `closed the unsent draft of ${listing(i)}`,
  ESS_PRODUCT_STOCK_SET: (i) => (i.detail ? `set the stock of ${product(i)} to ${i.detail}` : `changed the stock of ${product(i)}`),
  ESS_PRODUCT_TAKEN_DOWN: (i) => `took ${product(i)} off the website`,
  ESS_PRODUCT_PUT_BACK: (i) => `put ${product(i)} back on the website`,
  ESS_ENQUIRY_HANDED_OVER: (i) => `passed ${enquiry(i)} to you`,
  ESS_ENQUIRY_QUOTED: (i) => (money(i) ? `sent a price of ${money(i)} for ${enquiry(i)}` : `sent a price for ${enquiry(i)}`),
  ESS_ENQUIRY_REQUOTED: (i) => (money(i) ? `changed the price to ${money(i)} for ${enquiry(i)}` : `changed the price for ${enquiry(i)}`),
  ESS_ENQUIRY_CLOSED: (i) =>
    i.detail === 'SOLD' ? `marked ${enquiry(i)} as sold` : i.detail === 'NOT_TAKEN' ? `marked ${enquiry(i)} as not taken` : `closed ${enquiry(i)}`,
  ESS_ENQUIRY_CUSTOMER_REMOVED: (i) => `removed the customer details from ${enquiry(i)}`,
  ESS_SELLER_STATUS_CHANGED: (i) => (i.detail && Object.hasOwn(STATUS, i.detail) ? STATUS[i.detail] : 'changed the status of your seller account'),
  ESS_SELLER_UPDATED: (i) => `changed your company details${fields(i)}`,
  SELLER_CHANGE_REQUESTED: (i) => `asked ESS to change your company details${fields(i)}`,
  SELLER_CHANGE_REJECTED: (i) => `did not make the change you asked for${fields(i)}`,
  SELLER_USER_INVITED: () => 'invited a user to your account',
  SELLER_ACCESS_REISSUED: () => 'sent a new sign-in link to a user',
  SELLER_USER_REVOKED: () => 'removed a user from your account',
  SELLER_PASSWORD_SET: () => 'set a password',
};

/** The whole sentence, or null for an action this website does not know (the row is left out). */
export function activitySentence(item: SellerActivityItem): string | null {
  if (!Object.hasOwn(DID, item.action)) return null;
  const who = item.who === 'YOU' ? 'You' : item.who === 'COLLEAGUE' ? item.name || 'A colleague' : 'ESS';
  return `${who} ${DID[item.action](item)}.`;
}
