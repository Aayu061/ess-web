import data from '@/data/ac-models.json';
import { NEW_AC_CONTACT_PATH } from '@/lib/shop-mode';

/**
 * The AC models ESS can get (src/data/ac-models.json, from the client's checked list), shown on /shop while the AC
 * marketplace is closed. No price, stock or supplier: the visitor asks for a price through /contact.
 */
export interface AcModel {
  id: string;
  brand: string;
  model: string;
  ton: number;
  /** Star rating as given by the brand; null when not known. */
  stars: number | null;
  type: 'split' | 'window';
  inverter: boolean;
}

export const AC_MODELS = data as readonly AcModel[];

/** Only an id that is in the list is accepted (it can come from a page address). */
export function acModelById(id: string | null | undefined): AcModel | null {
  return AC_MODELS.find((m) => m.id === id) ?? null;
}

export type TonBand = 'upto1' | 'mid' | '2plus';

export interface AcFilters {
  brand: string | null;
  ton: TonBand | null;
  stars: number | null;
  type: AcModel['type'] | null;
  /** Part of a model number. */
  q: string;
}

export const NO_AC_FILTERS: AcFilters = { brand: null, ton: null, stars: null, type: null, q: '' };

export function acModelFacets(models: readonly AcModel[]): { brands: string[] } {
  return { brands: [...new Set(models.map((m) => m.brand))].sort((a, b) => a.localeCompare(b)) };
}

const tonBand = (ton: number): TonBand => (ton <= 1 ? 'upto1' : ton < 2 ? 'mid' : '2plus');

/** Case, spaces, dashes and slashes do not matter in a model number. */
const bare = (s: string) => s.toLowerCase().replace(/[\s\-/]+/g, '');

export function filterAcModels(models: readonly AcModel[], f: AcFilters): AcModel[] {
  const q = bare(f.q);
  return models.filter(
    (m) =>
      (!f.brand || m.brand === f.brand) &&
      (!f.ton || tonBand(m.ton) === f.ton) &&
      (!f.stars || m.stars === f.stars) &&
      (!f.type || m.type === f.type) &&
      bare(m.model).includes(q),
  );
}

/** "1.5 ton", "3 star" (left out when unknown), "Split", "Inverter". */
export function acModelSpecs(m: AcModel): string[] {
  return [
    `${m.ton} ton`,
    ...(m.stars === null ? [] : [`${m.stars} star`]),
    m.type === 'window' ? 'Window' : 'Split',
    m.inverter ? 'Inverter' : 'Non-inverter',
  ];
}

/** The button's name for screen readers. One model number is sold in several sizes and ratings, so both are said. */
export function acModelAskName(m: AcModel): string {
  return `Ask for a price: ${[`${m.brand} ${m.model}`, `${m.ton} ton`, ...(m.stars === null ? [] : [`${m.stars} star`])].join(', ')}`;
}

/** The line written into the contact message for one model (after "New AC Enquiry"). */
export function acModelPriceMessage(m: AcModel): string {
  return `Please send me a price for: ${m.brand} ${m.model} (${acModelSpecs(m).join(', ')})\n`;
}

export function acModelPriceHref(m: AcModel): string {
  return `${NEW_AC_CONTACT_PATH}&model=${m.id}#msg`;
}
