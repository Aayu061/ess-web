/**
 * "Sellers" (S14 F2): the businesses whose products the shop lists. ESS itself is the first-party
 * seller. PYS decides everything (role, status changes, what is missing); this file only mirrors
 * its rules so a screen never offers a button PYS would refuse, and turns its answers into words.
 */

export type SellerStatus = 'PENDING_REVIEW' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';

/** PYS SellerAdminView (GET /sellers, GET /sellers/:id and the answer of every seller write). */
export interface AdminSeller {
  id: string;
  code: string;
  name: string;
  tradeName: string | null;
  legalName: string;
  gstin: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  grievanceOfficer: { name: string | null; email: string | null; phone: string | null };
  returnPolicy: string | null;
  isFirstParty: boolean;
  status: SellerStatus;
  statusReason: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  verification: unknown | null;
  reverifyDueOn: string | null;
  /** True once the re-check date has passed. The seller stays in its status; this only flags it. */
  reverifyOverdue: boolean;
  agreementAcceptedOn: string | null;
  /** Same names as PYS's validation errors (e.g. "verification", "grievanceContact"). */
  missingForActivation: string[];
  createdFromIntakeId: string | null;
  productCounts: { live: number; pending: number };
}

export type SellerAction = 'edit' | 'verify' | 'activate' | 'reject' | 'suspend' | 'reactivate' | 'retry';

export const SELLER_STATUS_LABELS: Record<SellerStatus, string> = {
  PENDING_REVIEW: 'Pending review',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  REJECTED: 'Rejected',
};

export const sellerStatusLabel = (status: SellerStatus): string => SELLER_STATUS_LABELS[status] ?? status;

/**
 * What this person may do to this seller, in the order the screen shows them. Mirrors PYS:
 * PATCH is ESS Staff while PENDING_REVIEW, otherwise ESS Admin; verification and status changes
 * are ESS Admin only; the first-party seller's status never changes. Re-recording a verification
 * is offered on an Active or Suspended seller only when its re-check is overdue or its verification is gone.
 */
export function sellerActions(seller: Pick<AdminSeller, 'status' | 'isFirstParty' | 'reverifyOverdue' | 'verification'>, roles: readonly string[]): SellerAction[] {
  const admin = roles.includes('ESS_ADMIN');
  const staff = admin || roles.includes('ESS_STAFF');
  const out: SellerAction[] = [];
  const { status } = seller;
  if (admin || (staff && status === 'PENDING_REVIEW')) out.push('edit');
  if (!admin) return out;
  // A cleared verification (identity edit) must be re-recorded now, whatever the re-check date says.
  const needsRecheck = !seller.isFirstParty && (seller.reverifyOverdue || seller.verification == null);
  if (status === 'PENDING_REVIEW' || ((status === 'ACTIVE' || status === 'SUSPENDED') && needsRecheck)) out.push('verify');
  if (seller.isFirstParty) return out;
  if (status === 'PENDING_REVIEW') out.push('activate', 'reject');
  if (status === 'ACTIVE') out.push('suspend');
  if (status === 'SUSPENDED') out.push('reactivate');
  if (status === 'REJECTED') out.push('retry');
  return out;
}

/** The status each status action moves the seller to (POST /sellers/:id/status { to }). */
export const ACTION_TARGET: Record<'activate' | 'reject' | 'suspend' | 'reactivate' | 'retry', SellerStatus> = {
  activate: 'ACTIVE',
  reject: 'REJECTED',
  suspend: 'SUSPENDED',
  reactivate: 'ACTIVE',
  retry: 'PENDING_REVIEW',
};

export type StatusAction = keyof typeof ACTION_TARGET;

export const isStatusAction = (a: SellerAction): a is StatusAction => Object.hasOwn(ACTION_TARGET, a);

/** PYS needs a reason to reject or suspend. */
export const needsReason = (a: StatusAction) => a === 'reject' || a === 'suspend';

/** PYS FIELD_LABELS: what each "missing" name means. */
export const MISSING_LABELS: Record<string, string> = {
  legalName: 'Legal name is required',
  address: 'Address is required',
  phone: 'Phone is required',
  email: 'Email is required',
  gstin: 'A valid GSTIN (format and state code) is required',
  grievanceOfficerName: 'Grievance officer name is required',
  grievanceContact: 'Grievance officer phone or email is required',
  returnPolicy: 'Return policy is required',
  agreementAcceptedOn: 'Agreement date is required (and cannot be in the future)',
  verification: 'Record the verification before activating',
};

export const missingLabel = (name: string) => MISSING_LABELS[name] ?? name;

/** The other sellers' codes in a DUPLICATE_GSTIN answer of PYS. */
export function sellerCodesOf(details: unknown): string[] {
  const codes = (details as { sellerCodes?: unknown } | null | undefined)?.sellerCodes;
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string').slice(0, 10) : [];
}

export const duplicateGstinQuestion = (codes: readonly string[]) =>
  `Another seller already has this GSTIN${codes.length > 0 ? ` (${codes.join(', ')})` : ''}. Save it anyway?`;

export const SELLER_MESSAGES = {
  sellerCode: 'Use 2 to 31 capital letters, digits or dashes, like ACME-PUNE.',
  legalName: 'Enter the seller’s legal name (2 to 200 characters).',
  checkFields: 'Please check the highlighted details.',
  portalStatus: 'The GSTIN must show Active on the GST portal before you record this.',
  legalNameSeen: 'Enter the legal name you saw on the GST portal.',
  phoneConfirmedVia: 'Say how the phone number on record was confirmed.',
  reason: 'A reason is needed to reject or suspend a seller.',
  notSaved: 'PYS could not save this. Please check it and try again.',
  changed: 'This seller changed, reload and try again.',
  nothingToSave: 'Nothing to save.',
  gone: 'This seller is no longer in PYS. Go back to the list.',
  firstParty: 'ESS is the first-party seller. Its status cannot be changed.',
  notAllowed: 'PYS did not allow this change for this seller.',
  unreachable: "We couldn't reach PYS. It may be waking up — try again in a minute.",
  signIn: 'Please sign in again.',
  forbidden: "You don't have access to this.",
  duplicateCode: 'A seller with this code already exists. Choose another code.',
} as const;

/** Every text box on the seller form. `sellerCode` is only used when adding. */
export const SELLER_FIELDS = [
  'sellerCode',
  'legalName',
  'tradeName',
  'gstin',
  'address',
  'phone',
  'email',
  'grievanceOfficerName',
  'grievanceOfficerEmail',
  'grievanceOfficerPhone',
  'returnPolicy',
  'agreementAcceptedOn',
] as const;
export type SellerField = (typeof SELLER_FIELDS)[number];
export type SellerFormValues = Record<SellerField, string>;
export type SellerFieldErrors = Partial<Record<SellerField | 'reason', string>>;

export const EMPTY_SELLER_FORM: SellerFormValues = Object.fromEntries(SELLER_FIELDS.map((f) => [f, ''])) as SellerFormValues;

/** The form's starting values for an existing seller. */
export function sellerToForm(s: AdminSeller): SellerFormValues {
  return {
    sellerCode: s.code,
    legalName: s.legalName ?? '',
    tradeName: s.tradeName ?? '',
    gstin: s.gstin ?? '',
    address: s.address ?? '',
    phone: s.phone ?? '',
    email: s.email ?? '',
    grievanceOfficerName: s.grievanceOfficer?.name ?? '',
    grievanceOfficerEmail: s.grievanceOfficer?.email ?? '',
    grievanceOfficerPhone: s.grievanceOfficer?.phone ?? '',
    returnPolicy: s.returnPolicy ?? '',
    agreementAcceptedOn: s.agreementAcceptedOn ?? '',
  };
}

/** Compare like PYS does: surrounding spaces are ignored, and a GSTIN is case-insensitive. */
const norm = (f: SellerField, v: string) => (f === 'gstin' ? v.trim().toUpperCase() : v.trim());

/** Only the form values that differ from the loaded seller (what an edit sends, so a colleague's other edits are never undone). */
export function changedSellerFields(seller: AdminSeller, values: SellerFormValues): Partial<SellerFormValues> {
  const loaded = sellerToForm(seller);
  const out: Partial<SellerFormValues> = {};
  for (const f of SELLER_FIELDS) {
    if (f === 'sellerCode') continue;
    if (norm(f, values[f] ?? '') !== norm(f, loaded[f])) out[f] = values[f];
  }
  return out;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * Checks the form (in the browser and again in the server action) and gives PYS's body. Only the
 * seller code and legal name are checked here; PYS checks the rest and its messages come back by
 * field. Adding: blank boxes are left out. Editing: only the fields given are checked and sent (the form
 * gives just the changed ones); a blank one is sent as null (cleared); the seller code is never sent
 * (PYS's patch schema refuses it).
 */
export function toSellerBody(raw: unknown, mode: 'create' | 'update'): { ok: true; body: Record<string, unknown> } | { ok: false; fields: SellerFieldErrors } {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const fields: SellerFieldErrors = {};
  const code = str(r.sellerCode).trim().toUpperCase();
  const legalName = str(r.legalName).trim();
  if (mode === 'create' && !/^[A-Z0-9][A-Z0-9-]{1,30}$/.test(code)) fields.sellerCode = SELLER_MESSAGES.sellerCode;
  const sendsName = mode === 'create' || Object.hasOwn(r, 'legalName');
  if (sendsName && (legalName.length < 2 || legalName.length > 200)) fields.legalName = SELLER_MESSAGES.legalName;
  if (Object.keys(fields).length > 0) return { ok: false, fields };

  const body: Record<string, unknown> = {};
  if (sendsName) body.legalName = legalName;
  if (mode === 'create') body.sellerCode = code;
  for (const f of SELLER_FIELDS) {
    if (f === 'sellerCode' || f === 'legalName') continue;
    if (mode === 'update' && !Object.hasOwn(r, f)) continue;
    const v = str(r[f]).trim();
    if (v !== '') body[f] = v;
    else if (mode === 'update') body[f] = null;
  }
  return { ok: true, body };
}

/** The verification form's values. */
export interface VerificationValues {
  portalActive: boolean;
  legalNameSeen: string;
  phoneConfirmedVia: string;
  checkedOn: string;
  note: string;
}

export type VerificationFieldErrors = Partial<Record<'portalStatus' | 'legalNameSeen' | 'phoneConfirmedVia' | 'checkedOn' | 'note', string>>;

/** PYS verificationSchema body (strict). `checkedOn` and `note` only when filled. */
export function toVerificationBody(raw: unknown): { ok: true; body: Record<string, unknown> } | { ok: false; fields: VerificationFieldErrors } {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const fields: VerificationFieldErrors = {};
  const legalNameSeen = str(r.legalNameSeen).trim();
  const phoneConfirmedVia = str(r.phoneConfirmedVia).trim();
  if (r.portalActive !== true) fields.portalStatus = SELLER_MESSAGES.portalStatus;
  if (legalNameSeen.length < 2) fields.legalNameSeen = SELLER_MESSAGES.legalNameSeen;
  if (phoneConfirmedVia.length < 2) fields.phoneConfirmedVia = SELLER_MESSAGES.phoneConfirmedVia;
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const body: Record<string, unknown> = { portalStatus: 'ACTIVE', legalNameSeen, phoneConfirmedVia };
  const checkedOn = str(r.checkedOn).trim();
  const note = str(r.note).trim();
  if (checkedOn) body.checkedOn = checkedOn;
  if (note) body.note = note;
  return { ok: true, body };
}

/** PYS names a field "gstin" or "body.gstin"; the form knows the plain name. */
const plainName = (f: string) => f.replace(/^(body|params)\./, '');

/**
 * A PYS 422 field map as form messages. `grievanceContact` (phone or email) is shown on the email
 * box; names the form has no box for (e.g. `verification`) come back in `other`, as sentences.
 */
export function pysSellerFields(map: Record<string, string>): { fields: SellerFieldErrors; other: string[] } {
  const fields: SellerFieldErrors = {};
  const other: string[] = [];
  for (const [raw, message] of Object.entries(map)) {
    const name = plainName(raw);
    const target = name === 'grievanceContact' ? 'grievanceOfficerEmail' : name;
    if ((SELLER_FIELDS as readonly string[]).includes(target) || target === 'reason') {
      fields[target as SellerField | 'reason'] ??= message;
    } else {
      other.push(message);
    }
  }
  return { fields, other };
}

export const sellerHref = (id: string) => `/admin/sellers/${encodeURIComponent(id)}`;

// ---------------------------------------------------------------- seller users (S14 R2.1)

export type SellerUserState = 'ACTIVE' | 'INVITED' | 'NOT_DELIVERED' | 'EXPIRED' | 'REVOKED';
export type SellerUserRole = 'OWNER' | 'MEMBER';

/** PYS SellerUserView (GET /sellers/:id/users and the answer of every seller-user write). */
export interface SellerUserView {
  id: string;
  profileId: string;
  name: string | null;
  email: string | null;
  role: SellerUserRole;
  grantedAt: string;
  revokedAt: string | null;
  mustChangePassword: boolean;
  accessExpiresAt: string | null;
  state: SellerUserState;
}

/** PYS answer of an invite or a reissue. The link is shown once, in the browser's memory only. */
export interface SellerUserLinkAnswer {
  user: SellerUserView;
  setPasswordLink: string;
  expiresAt: string;
}

export const MAX_SELLER_USERS = 3;

export const SELLER_USER_STATE_LABELS: Record<SellerUserState, string> = {
  ACTIVE: 'Active',
  INVITED: 'Invited, waiting for first sign-in',
  NOT_DELIVERED: 'Invitation not delivered: press Reissue access',
  EXPIRED: 'Link expired: press Reissue access',
  REVOKED: 'Removed',
};

export const sellerUserStateLabel = (state: SellerUserState): string => SELLER_USER_STATE_LABELS[state] ?? state;

export const SELLER_USER_MESSAGES = {
  linkNote: 'Send this link to the seller by WhatsApp. It works once and expires in 24 hours. It will not be shown again.',
  revokeConfirm: "Remove this user's access? They are signed out at once.",
  reissueConfirm: 'Make a new link for this user? Their current password and sessions stop working.',
  loadFailed: "We couldn't load this seller's users. Reload the page to try again.",
  name: 'Enter the full name (2 to 120 characters).',
  email: 'Enter a valid email address.',
  role: 'Choose a role.',
  notSaved: 'PYS could not do this. Please check it and try again.',
  gone: 'This seller or user is no longer in PYS. Reload the page.',
  unreachable: SELLER_MESSAGES.unreachable,
  notAllowed: 'PYS did not allow this.',
} as const;

/** Users that still count against the limit of 3 (removed users do not). */
export const activeSellerUserCount = (users: readonly Pick<SellerUserView, 'state'>[]) => users.filter((u) => u.state !== 'REVOKED').length;

/** The invite form is for ESS Admin only, on an ACTIVE seller (never ESS's own) with fewer than 3 users. PYS checks all of it again. */
export function canInviteSellerUser(seller: Pick<AdminSeller, 'status' | 'isFirstParty'>, roles: readonly string[], users: readonly Pick<SellerUserView, 'state'>[]): boolean {
  return roles.includes('ESS_ADMIN') && seller.status === 'ACTIVE' && !seller.isFirstParty && activeSellerUserCount(users) < MAX_SELLER_USERS;
}

export type SellerUserFieldErrors = Partial<Record<'email' | 'fullName' | 'role', string>>;

/** PYS sellerUserInviteSchema body (strict): checked in the browser and again in the server action. */
export function toSellerUserInviteBody(raw: unknown): { ok: true; body: { email: string; fullName: string; role: SellerUserRole } } | { ok: false; fields: SellerUserFieldErrors } {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const email = str(r.email).trim().toLowerCase();
  const fullName = str(r.fullName).trim();
  const role = r.role;
  const fields: SellerUserFieldErrors = {};
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = SELLER_USER_MESSAGES.email;
  if (fullName.length < 2 || fullName.length > 120) fields.fullName = SELLER_USER_MESSAGES.name;
  if (role !== 'OWNER' && role !== 'MEMBER') fields.role = SELLER_USER_MESSAGES.role;
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return { ok: true, body: { email, fullName, role: role as SellerUserRole } };
}
