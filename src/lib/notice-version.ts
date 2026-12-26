/**
 * The privacy notice version recorded with every request's consent (S12 / E1).
 * S14 R1 (v4): the wording about sharing an enquiry with outside sellers was approved on 14 Dec 2026. The built-in
 * privacy page's "Last updated" date is this same value (M-4), so the page and the consent stamp always agree.
 * v5 (26 Dec 2026): the business system runs in Singapore since 29 Nov 2026, and the encrypted backups are named.
 * v6 (27 Dec 2026, DRAFT for the owner): ESS sells the AC itself; the outside-seller sharing text is left out while the
 * marketplace is closed, and the supplier that delivers a new AC is added.
 * Change it to the new approval date whenever the built-in privacy wording changes.
 * Kept in its own small file because the request forms (browser code) import it, and the legal text should not be
 * bundled into them.
 */
export const PRIVACY_NOTICE_VERSION = '2026-12-27';
