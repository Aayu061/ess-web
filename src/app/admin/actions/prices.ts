'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { isEssAdmin } from '@/lib/admin/nav';
import { PRICE_MESSAGES, checkPlanPrice, checkServicePrice, pysPriceFields, type Checked, type Fields } from '@/lib/admin/prices';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest, getMe } from '@/lib/admin/pys-admin';
import type { AdminPlanPrice, AdminServicePrice } from '@/lib/admin/types';
import { PysError } from '@/lib/pys/client';

/**
 * "Prices" (ESS Admin only): edit one service's or one AMC plan's price, GST rate and name.
 * The role is checked first (ESS Staff is refused before anything reaches PYS), then the values
 * are checked again here (never trusting the browser) and one PATCH is sent. `expectedUpdatedAt`
 * goes back exactly as received, so PYS can refuse a change made on top of someone else's (409).
 * After a save the public pages' cached catalog (tag "catalog") is expired at once.
 *
 * R7: an ended session or missing access is returned as a flag ({ authError } / { forbidden }).
 */

export interface PriceActionState<Row> {
  ok?: true;
  /** PYS's row after the change. */
  row?: Row;
  error?: string;
  /** Messages next to fields: name, basePrice, gstRatePercent, rates, rates.<size>. */
  fields?: Fields;
  authError?: true;
  forbidden?: true;
}

const PAGE = '/admin/prices';
const CODE_RE = /^[A-Za-z0-9-]{1,60}$/;

async function save<Row>(
  kind: 'services' | 'amc',
  code: string,
  raw: unknown,
  check: (raw: unknown) => Checked<unknown>,
  nameMessage: string,
): Promise<PriceActionState<Row>> {
  try {
    if (!isEssAdmin((await getMe()).roles)) return { forbidden: true };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof AdminAuthError) return { authError: true };
    if (err instanceof AdminForbiddenError) return { forbidden: true };
    return { error: PRICE_MESSAGES.unreachable };
  }
  const trimmed = typeof code === 'string' ? code.trim() : '';
  if (!CODE_RE.test(trimmed)) return { error: PRICE_MESSAGES.unreachable };
  const checked = check(raw);
  if (!checked.ok) return checked.fields ? { fields: checked.fields } : { error: PRICE_MESSAGES.unreachable };

  let row: Row;
  try {
    row = await adminRequest<Row>('PATCH', `/prices/${kind}/${trimmed}`, checked.body);
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof AdminAuthError) return { authError: true };
    if (err instanceof AdminForbiddenError) return { forbidden: true };
    if (err instanceof AdminValidationError) {
      const fields = pysPriceFields(err.fields, nameMessage);
      return Object.keys(fields).length ? { fields } : { error: PRICE_MESSAGES.unreachable };
    }
    if (err instanceof PysError && err.status === 409) return { error: PRICE_MESSAGES.changed };
    // Status and code only: PYS error messages can name a customer.
    console.error('Price update in PYS failed', err instanceof PysError ? `${err.status} ${err.code}` : err instanceof Error ? err.name : 'unknown');
    return { error: PRICE_MESSAGES.unreachable };
  }
  // Public pages: expired at once (R8), so the next visitor already sees the new price.
  updateTag('catalog');
  revalidatePath(PAGE);
  return { ok: true, row };
}

/** "Save" on a service row. */
export async function saveServicePrice(code: string, input: unknown): Promise<PriceActionState<AdminServicePrice>> {
  return save<AdminServicePrice>('services', code, input, checkServicePrice, PRICE_MESSAGES.serviceName);
}

/** "Save" on an AMC plan card. */
export async function savePlanPrice(code: string, input: unknown): Promise<PriceActionState<AdminPlanPrice>> {
  return save<AdminPlanPrice>('amc', code, input, checkPlanPrice, PRICE_MESSAGES.planName);
}
