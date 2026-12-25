/**
 * A seller's company details and change requests (S14 R2.4), client-safe: PYS's shapes, the field names and texts. PYS
 * decides everything; the limits here are PYS's own.
 */

export const SELLER_COMPANY_PATH = '/seller/company';

export const COMPANY_FIELDS = [
  { key: 'legalName', label: 'Legal name', max: 200, rows: 0, error: 'Enter the legal name (at least 2 characters).' },
  { key: 'tradeName', label: 'Trade name', max: 200, rows: 0, error: 'Check the trade name.' },
  { key: 'gstin', label: 'GSTIN', max: 20, rows: 0, error: 'Enter a valid 15-character GSTIN.' },
  { key: 'address', label: 'Address', max: 500, rows: 3, error: 'Check the address.' },
  { key: 'phone', label: 'Phone', max: 20, rows: 0, error: 'Check the phone number.' },
  { key: 'email', label: 'Email', max: 254, rows: 0, error: 'Check the email address.' },
  { key: 'grievanceOfficerName', label: 'Grievance contact name', max: 120, rows: 0, error: 'Check the grievance contact name.' },
  { key: 'grievanceOfficerEmail', label: 'Grievance email', max: 254, rows: 0, error: 'Check the grievance email address.' },
  { key: 'grievanceOfficerPhone', label: 'Grievance phone', max: 20, rows: 0, error: 'Check the grievance phone number.' },
  { key: 'returnPolicy', label: 'Return policy', max: 2000, rows: 5, error: 'Check the return policy.' },
] as const;

export type CompanyField = (typeof COMPANY_FIELDS)[number]['key'];
export type CompanyDetails = Record<CompanyField, string | null>;
/** The changed fields only; "" clears one. */
export type CompanyChanges = Partial<Record<CompanyField, string>>;

/** PYS ChangeRequestView, as far as these screens use it. */
export interface ChangeRequest {
  id: string;
  status: 'PENDING' | 'APPLIED' | 'REJECTED';
  changes: Array<{ field: string; from: string | null; to: string | null }>;
  at: string;
}

/** GET /seller/company. */
export interface CompanyView {
  company: CompanyDetails;
  canRequest: boolean;
  pending: ChangeRequest | null;
}

/** ESS checks these again before they count. */
export const IDENTITY_FIELDS: readonly CompanyField[] = ['legalName', 'gstin', 'address'];

/** A field name, also one from an activity row ("agreement date" is changed by ESS only). */
export function companyFieldLabel(name: string): string {
  if (name === 'agreementAcceptedOn') return 'Agreement date';
  return COMPANY_FIELDS.find((f) => f.key === name)?.label ?? name;
}

/** As it is compared and sent: line ends as "\n", no blanks around it, and the GSTIN in capitals (as PYS stores it). */
export function companyValue(field: CompanyField, value: string | null | undefined): string {
  const out = (value ?? '').replace(/\r\n/g, '\n').trim();
  return field === 'gstin' ? out.toUpperCase() : out;
}

export function changedCompanyFields(current: CompanyDetails, typed: Record<CompanyField, string>): CompanyChanges {
  const out: CompanyChanges = {};
  for (const { key } of COMPANY_FIELDS) {
    const next = companyValue(key, typed[key]);
    if (next !== companyValue(key, current[key])) out[key] = next;
  }
  return out;
}

export const COMPANY_TEXT = {
  nothing: 'Change at least one detail.',
  ownerOnly: 'Only the owner login can ask for changes.',
  checkedAgain: 'ESS will check these details again.',
  sent: 'Your request is sent to ESS.',
  check: 'Please check the details and try again.',
} as const;

/** PYS's sentences for a detail an active seller must keep (422). */
export const REQUIRED_DETAIL_ERRORS = [
  'Legal name is required',
  'Address is required',
  'Phone is required',
  'Email is required',
  'A valid GSTIN (format and state code) is required',
  'Grievance officer name is required',
  'Grievance officer phone or email is required',
  'Return policy is required',
];
