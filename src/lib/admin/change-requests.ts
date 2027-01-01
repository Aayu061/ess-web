/** Sellers' requests to change company details (S14 R2.4), client-safe: addresses and texts for ESS Admin. */

export const CHANGE_REQUESTS_PATH = '/admin/sellers/changes';

export type ChangeRequestView = 'open' | 'decided';

export function changeRequestsHref(view: ChangeRequestView, page = 1): string {
  const query = new URLSearchParams();
  if (view === 'decided') query.set('show', 'decided');
  if (page > 1) query.set('page', String(page));
  const search = query.toString();
  return search ? `${CHANGE_REQUESTS_PATH}?${search}` : CHANGE_REQUESTS_PATH;
}

export const CHANGE_REQUEST_ALREADY_DECIDED = 'This request was already decided.';

/** PYS's own 409 sentences for these routes, word for word (PYS still says "seller" for a vendor); any other conflict text is replaced by `changed`. */
export const CHANGE_REQUEST_CONFLICTS: readonly string[] = [
  CHANGE_REQUEST_ALREADY_DECIDED,
  'These details changed after the request was sent. Reject it and ask the seller to send a new one.',
  'The seller was changed by someone else. Reload and try again.',
];

export const CHANGE_REQUEST_TEXT = {
  changed: 'This request changed. Reload and try again.',
  gone: 'This request is no longer there. Reload the list.',
  reason: 'Write a reason.',
  reasonLong: 'Keep the reason to 500 characters or fewer.',
  reasonHint: 'The vendor will see this reason.',
  clearsVerification: 'Applying this clears the verification. Verify the vendor again.',
  keepDetails: 'An active vendor must keep its required details:',
} as const;
