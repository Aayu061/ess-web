'use server';

import { unstable_rethrow } from 'next/navigation';
import { PysError } from '@/lib/pys/client';
import { COMPANY_FIELDS, COMPANY_TEXT, REQUIRED_DETAIL_ERRORS, companyValue, type CompanyChanges, type CompanyField } from '@/lib/seller/company';
import { SELLER_LISTING_TEXT } from '@/lib/seller/listings';
import { NOT_AVAILABLE } from '@/lib/seller/messages';
import {
  SellerAuthError,
  SellerDisabledError,
  SellerForbiddenError,
  SellerValidationError,
  sellerRequest,
} from '@/lib/seller/pys-seller';

/**
 * The owner's request to change company details (S14 R2.4). Only known fields go to PYS, the seller comes from the
 * session, and nothing is logged.
 */

export interface CompanyState {
  ok?: true;
  error?: string;
  fields?: Partial<Record<CompanyField, string>>;
  /** A request is already waiting: the screen offers Reload. */
  conflict?: true;
  authError?: true;
  passwordStep?: true;
  readOnly?: true;
}

const UNREACHABLE = 'We could not send your request. Please try again in a minute.';

/** PYS's 422 per field ("changes.<field>"): its sentence only when it is one of the known ones. */
function invalid({ fields: problems, summary }: SellerValidationError): CompanyState {
  // "Nothing is different" names no field (or only "changes").
  if (summary === COMPANY_TEXT.nothing || problems.changes === COMPANY_TEXT.nothing) return { error: COMPANY_TEXT.nothing };
  const fields: NonNullable<CompanyState['fields']> = {};
  for (const f of COMPANY_FIELDS) {
    const message = problems[`changes.${f.key}`];
    if (message !== undefined) fields[f.key] = REQUIRED_DETAIL_ERRORS.includes(message) ? message : f.error;
  }
  return Object.keys(fields).length > 0 ? { fields } : { error: COMPANY_TEXT.check };
}

export async function sendChangeRequest(changes: CompanyChanges): Promise<CompanyState> {
  const body: CompanyChanges = {};
  for (const { key } of COMPANY_FIELDS) {
    const value: unknown = changes?.[key];
    if (typeof value === 'string') body[key] = companyValue(key, value);
  }
  if (Object.keys(body).length === 0) return { error: COMPANY_TEXT.nothing };

  try {
    await sellerRequest('POST', '/change-requests', { changes: body });
    return { ok: true };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof SellerAuthError) return { authError: true, error: SELLER_LISTING_TEXT.signIn };
    if (err instanceof SellerDisabledError) return { error: NOT_AVAILABLE };
    if (err instanceof SellerForbiddenError) {
      if (err.code === 'PASSWORD_CHANGE_REQUIRED') return { passwordStep: true, error: SELLER_LISTING_TEXT.passwordFirst };
      if (err.code === 'OWNER_ONLY') return { error: COMPANY_TEXT.ownerOnly };
      if (err.account) return { readOnly: true, error: err.account };
      return { error: SELLER_LISTING_TEXT.noAccess };
    }
    if (err instanceof SellerValidationError) return invalid(err);
    // sellerRequest keeps only PYS's known 409 sentences.
    if (err instanceof PysError && err.status === 409) return { conflict: true, error: err.message };
    return { error: UNREACHABLE };
  }
}
