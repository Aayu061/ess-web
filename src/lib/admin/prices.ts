import type { AdminPlanRates } from './types';

/**
 * "Prices": ESS Admin edits service and AMC plan prices (before GST); ESS Staff only reads them.
 * The rules PYS enforces are mirrored here, so the person gets a message next to the field
 * before anything is sent: money 0.01 to 1,00,00,000 with at most 2 decimals (empty = not offered / quote); GST one of a fixed
 * list (services 0/5/12/18/28, AMC plans also 40: the services table limits them); names 2 to
 * 120 characters (services) or 150 (plans); a quote-after-diagnosis service has no price; a
 * tiered plan keeps at least one of its four rates; a flat plan keeps `flat`.
 */

export const SERVICE_GST = [0, 5, 12, 18, 28] as const;
export const PLAN_GST = [0, 5, 12, 18, 28, 40] as const;
export const MAX_MONEY = 10_000_000;
export const SERVICE_NAME_MAX = 120;
export const PLAN_NAME_MAX = 150;

export const PRICE_MESSAGES = {
  money: 'Enter an amount from 0.01 to 1,00,00,000 with at most 2 decimals, e.g. 399 or 399.50.',
  zeroOptional: 'Enter a price above 0, or leave it empty if not offered.',
  zeroRequired: 'Enter a price above 0.',
  gst: 'Choose one of the GST rates in the list.',
  serviceName: 'The name must be 2 to 120 characters.',
  planName: 'The name must be 2 to 150 characters.',
  noPrice: 'This service is priced after inspection, so it has no price here.',
  oneRate: 'Keep at least one of the four prices.',
  flatRate: 'Enter the price per AC.',
  saved: 'Saved. The website shows the new price within a minute.',
  savedHidden: 'Saved.',
  checkFields: 'Check the highlighted fields and try again.',
  changed: 'Someone changed this price. Reload to see it.',
  unreachable: 'Could not save. Try again.',
  signIn: 'Please sign in again.',
  forbidden: "You don't have access to this.",
} as const;

/** The AMC rate-card sizes, worded as on the public AMC page (lib/amc.ts AMC_SIZES). */
export const TIER_FIELDS = [
  { key: 'splitSmall', label: 'Split · up to 1 ton' },
  { key: 'splitLarge', label: 'Split · 1.5–2 ton' },
  { key: 'windowSmall', label: 'Window · up to 1 ton' },
  { key: 'windowLarge', label: 'Window · 1.5–2 ton' },
] as const satisfies ReadonlyArray<{ key: keyof AdminPlanRates; label: string }>;
export type TierKey = (typeof TIER_FIELDS)[number]['key'];

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Base plus GST as the website shows it (PYS priceBreakup): GST rounded to 2 decimals first, then the total. */
export function priceWithGst(base: number, gstRatePercent: number): number {
  const gst = round2((base * gstRatePercent) / 100);
  return round2(round2(base) + gst);
}

const MONEY_RE = /^\d{1,8}(\.\d{1,2})?$/;

/** "399.50" to 399.5; "" to null; anything else (3 decimals, minus, words, over 1 crore) to undefined. */
export function parseMoney(raw: unknown): number | null | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim();
  if (t === '') return null;
  if (!MONEY_RE.test(t)) return undefined;
  const n = Number(t);
  return n >= 0 && n <= MAX_MONEY ? n : undefined;
}

/** True for a well-formed amount of 0 ("0", "0.00"): refused with its own message, since a price is at least 0.01. */
export function isZeroMoney(raw: unknown): boolean {
  return typeof raw === 'string' && MONEY_RE.test(raw.trim()) && Number(raw.trim()) === 0;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export type Fields = Record<string, string>;

export interface ServicePriceBody {
  expectedUpdatedAt: string;
  name: string;
  basePrice?: number;
  gstRatePercent: number;
}
export interface PlanPriceBody {
  expectedUpdatedAt: string;
  name: string;
  rates: Partial<Record<TierKey | 'flat', number | null>>;
  gstRatePercent: number;
}
export type Checked<T> = { ok: true; body: T } | { ok: false; fields?: Fields };

function common(raw: Record<string, unknown>, gstList: readonly number[], nameMax: number, nameMessage: string) {
  const fields: Fields = {};
  const expectedUpdatedAt = typeof raw.expectedUpdatedAt === 'string' && raw.expectedUpdatedAt ? raw.expectedUpdatedAt : null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 2 || name.length > nameMax) fields.name = nameMessage;
  const gst = typeof raw.gstRatePercent === 'number' ? raw.gstRatePercent : typeof raw.gstRatePercent === 'string' && raw.gstRatePercent.trim() !== '' ? Number(raw.gstRatePercent) : NaN;
  if (!gstList.includes(gst)) fields.gstRatePercent = PRICE_MESSAGES.gst;
  return { fields, expectedUpdatedAt, name, gst };
}

/** What the browser sent for a service, checked again here (never trusted as it is). */
export function checkServicePrice(raw: unknown): Checked<ServicePriceBody> {
  if (!isObject(raw)) return { ok: false };
  const { fields, expectedUpdatedAt, name, gst } = common(raw, SERVICE_GST, SERVICE_NAME_MAX, PRICE_MESSAGES.serviceName);
  if (!expectedUpdatedAt || typeof raw.pricingModel !== 'string') return { ok: false };
  const quote = raw.pricingModel === 'QUOTE_AFTER_DIAGNOSIS';
  const price = parseMoney(raw.basePrice);
  if (quote) {
    if (price !== null) fields.basePrice = PRICE_MESSAGES.noPrice;
  } else if (isZeroMoney(raw.basePrice)) fields.basePrice = PRICE_MESSAGES.zeroRequired;
  else if (typeof price !== 'number') fields.basePrice = PRICE_MESSAGES.money;
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, body: { expectedUpdatedAt, name, ...(quote ? {} : { basePrice: price as number }), gstRatePercent: gst } };
}

/** What the browser sent for an AMC plan, checked again here. */
export function checkPlanPrice(raw: unknown): Checked<PlanPriceBody> {
  if (!isObject(raw)) return { ok: false };
  const { fields, expectedUpdatedAt, name, gst } = common(raw, PLAN_GST, PLAN_NAME_MAX, PRICE_MESSAGES.planName);
  if (!expectedUpdatedAt || (raw.pricingModel !== 'TIERED_TONNAGE' && raw.pricingModel !== 'FLAT_PER_UNIT') || !isObject(raw.rates)) return { ok: false };
  const sent = raw.rates;
  const rates: PlanPriceBody['rates'] = {};
  if (raw.pricingModel === 'FLAT_PER_UNIT') {
    const flat = parseMoney(sent.flat);
    if (isZeroMoney(sent.flat)) fields['rates.flat'] = PRICE_MESSAGES.zeroRequired;
    else if (flat === undefined) fields['rates.flat'] = PRICE_MESSAGES.money;
    else if (flat === null) fields['rates.flat'] = PRICE_MESSAGES.flatRate;
    else rates.flat = flat;
  } else {
    for (const { key } of TIER_FIELDS) {
      const v = parseMoney(sent[key] ?? '');
      if (isZeroMoney(sent[key])) fields[`rates.${key}`] = PRICE_MESSAGES.zeroOptional;
      else if (v === undefined) fields[`rates.${key}`] = PRICE_MESSAGES.money;
      else rates[key] = v;
    }
    if (!Object.keys(fields).some((k) => k.startsWith('rates.')) && TIER_FIELDS.every(({ key }) => rates[key] === null)) fields.rates = PRICE_MESSAGES.oneRate;
  }
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, body: { expectedUpdatedAt, name, rates, gstRatePercent: gst } };
}

/**
 * PYS's 422 field names ("body.basePrice", "rates.flat", "name" …) as this screen's fields. Only
 * known fields are shown; anything else is left to the caller's generic message.
 */
export function pysPriceFields(fields: Record<string, string>, nameMessage: string): Fields {
  const out: Fields = {};
  for (const key of Object.keys(fields)) {
    const k = key.replace(/^body\./, '');
    if (k === 'name') out.name = nameMessage;
    else if (k === 'gstRatePercent') out.gstRatePercent = PRICE_MESSAGES.gst;
    else if (k === 'basePrice') out.basePrice = PRICE_MESSAGES.money;
    else if (k === 'rates') out.rates = PRICE_MESSAGES.oneRate;
    else if (/^rates\.(splitSmall|splitLarge|windowSmall|windowLarge|flat)$/.test(k)) out[k] = PRICE_MESSAGES.money;
  }
  return out;
}
