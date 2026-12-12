/**
 * The privacy notice version recorded with every request's consent (S12 / E1).
 * S14 R1: the new wording about sharing an enquiry with outside sellers is not supplied yet, so this holds the
 * placeholder PENDING-OWNER-WORDING. It is the consent version only and is never shown as a date: the page's
 * "Last updated" date is the separate DEFAULT_PRIVACY_UPDATED in legal.ts.
 * THIS BRANCH MUST NOT BE MERGED until the owner supplies the wording and this becomes the approval date.
 * Kept in its own small file because the request forms (browser code) import it, and the legal text should not be
 * bundled into them.
 */
export const PRIVACY_NOTICE_VERSION = 'PENDING-OWNER-WORDING';
