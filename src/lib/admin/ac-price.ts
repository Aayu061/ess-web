import { formatInr } from '@/lib/format';
import { MAX_PRICE, readRupees } from './money';

/**
 * The AC price calculator (client-safe, nothing is stored or sent). Everything is counted in whole paise and in
 * hundredths of a percent, so no amount depends on how a computer keeps decimals. Each line is rounded to paise, the
 * sum the customer pays to whole rupees.
 */

export const AC_PRICE_MESSAGES = {
  amount: 'Enter an amount in rupees, e.g. 35,400.',
  lineAmount: 'Enter an amount in rupees, e.g. 500, or -500 to take off.',
  percent: 'Enter a percent from 0 to 100, e.g. 18.',
  name: 'Enter a name for this line.',
  incomplete: 'Complete or correct the lines above to see the total.',
  noModels: 'We could not load the AC list. You can still work out the price.',
  belowZero: 'The total is below zero. Check the minus amounts.',
  copied: 'Copied. Paste it in the message to the customer.',
  copyFailed: "This browser didn't let us copy. The text is selected: copy it yourself.",
} as const;

/** "35,400" → 3540000 paise. With `minus`, "-500" too. Null when it is not an amount up to 1 crore. */
export function readPaise(input: string, minus = false): number | null {
  const text = input.trim();
  const negative = minus && /^[-−]/.test(text);
  const rupees = readRupees(negative ? text.slice(1) : text);
  if (rupees === null || rupees > MAX_PRICE) return null;
  const paise = Math.round(rupees * 100);
  return negative && paise > 0 ? -paise : paise;
}

/** "18" or "12.5%" → 1800, 1250 (hundredths of a percent). Null when it is not 0 to 100. */
export function readPercent(input: string): number | null {
  const m = /^(\d{1,3}(?:\.\d{1,2})?)\s*%?$/.exec(input.trim());
  if (!m) return null;
  const hundredths = Math.round(Number(m[1]) * 100);
  return hundredths <= 10_000 ? hundredths : null;
}

/** Rounded to whole paise; half a paisa goes away from zero, so a minus line is the exact mirror of a plus line. */
const round = (n: number) => Math.sign(n) * Math.round(Math.abs(n)) || 0;
const share = (paise: number, percent: number) => round((paise * percent) / 10_000);

/** The vendor's price with our addition, both GST included. Null while one of the two is missing or wrong. */
export function acPrice(vendor: string, add: string, unit: '%' | 'Rs'): number | null {
  const price = readPaise(vendor);
  if (!price) return null;
  const extra = unit === 'Rs' ? readPaise(add) : readPercent(add);
  if (extra === null) return null;
  return price + (unit === 'Rs' ? extra : share(price, extra));
}

export interface PriceLine {
  name: string;
  /** Before GST, in paise. */
  base: number;
  gst: number;
  total: number;
  percent: number;
}

/** A price that already has the GST in it (the AC): the total stays, the GST part is taken out. */
export function lineWithGstInside(name: string, total: number, percent: number): PriceLine {
  const base = round((total * 10_000) / (10_000 + percent));
  return { name, base, gst: total - base, total, percent };
}

/** A price before GST (installation and everything else). */
export function linePlusGst(name: string, base: number, percent: number): PriceLine {
  const gst = share(base, percent);
  return { name, base, gst, total: base + gst, percent };
}

/** What the customer pays, in paise, always whole rupees. */
export const customerPays = (lines: readonly PriceLine[]): number => round(lines.reduce((sum, l) => sum + l.total, 0) / 100) * 100;

export const paiseText = (paise: number): string => formatInr(paise / 100);
/** A paise amount as it is typed in a box: "38940" or "38939.45". */
export const paiseInput = (paise: number): string => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

/** The text for the customer. It is made only from the customer's lines: the vendor's price and our addition cannot be in it. */
export function customerText(ac: PriceLine, others: readonly PriceLine[]): string {
  const rate = (l: PriceLine) => `${l.percent / 100}% GST`;
  const lines = [ac, ...others];
  const pays = customerPays(lines);
  const exact = lines.reduce((sum, l) => sum + l.total, 0) === pays;
  return [
    `${ac.name}: ${paiseText(ac.total)} (${ac.percent ? `includes ${rate(ac)}, ${paiseText(ac.gst)}` : 'no GST'})`,
    ...others.map((l) => `${l.name}: ${paiseText(l.total)} (${l.percent ? `${paiseText(l.base)} + ${rate(l)}, ${paiseText(l.gst)}` : 'no GST'})`),
    `Total to pay: ${paiseText(pays)}${exact ? '' : ' (rounded to whole rupees)'}`,
  ].join('\n');
}
