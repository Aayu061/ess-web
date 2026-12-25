'use client';

import { useEffect, useLayoutEffect } from 'react';

/**
 * Customer details are never kept in the browser once the seller leaves the enquiries page. With Cache Components, Next
 * keeps a page left by a client navigation (hidden, still in the DOM) and shows it again on Back without asking the
 * server: after a suspension, a "not taken" or the end of the session that would show details that are no longer the
 * person's to see. So the links into, within and out of the page are plain <a> (a full page load), and the two cases a
 * link does not cover are handled here: a sign-in page reached by client navigation, and a page the browser restores.
 * The admin area shares these two (S14 R2.4); its links stay client navigations while someone is signed in.
 */

// One per document: a full page load starts again at false, so the reload below cannot repeat.
let shown = false;

/** Notes that this document holds a seller's data (the enquiry list and every signed-in page), and reloads if the browser restores it as it was. */
export function useCustomerDetails() {
  useEffect(() => {
    shown = true;
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);
}

/**
 * In the signed-in seller layout (S14 R2.4): every seller page is this seller's own, so none of them may be shown again
 * after sign-out or to the next person who signs in in the same tab.
 */
export function SellerDocument() {
  useCustomerDetails();
  return null;
}

/** The same for the signed-in admin layout: staff pages hold customer and seller details. */
export function AdminDocument() {
  useCustomerDetails();
  return null;
}

/**
 * On the sign-in pages (seller and admin). Reached without a page load from the enquiries (the session ended while the list was loading
 * again, or Back after signing in straight to them), it loads the document afresh, so nothing stays behind.
 */
export function ReloadAfterEnquiries() {
  useLayoutEffect(() => {
    if (shown) window.location.reload();
  }, []);
  return null;
}
