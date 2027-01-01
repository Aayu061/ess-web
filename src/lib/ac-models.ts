import data from '@/data/ac-models.json';
import { isEssUploadedPhoto } from '@/lib/product-photo';
import { NEW_AC_CONTACT_PATH } from '@/lib/shop-mode';

/**
 * The AC models ESS can get, shown on /shop while the AC marketplace is closed. No price, stock or supplier: the visitor
 * asks for a price through /contact.
 *
 * ESS edits the list on /admin/ac-models; it is kept in the website-text block AC_MODELS_KEY as { models: AcModel[] }.
 * Until the first save the block does not exist and the built-in list (src/data/ac-models.json, from the client's
 * checked list) is used.
 */
export interface AcModel {
  id: string;
  brand: string;
  model: string;
  ton: number;
  /** Star rating as given by the brand; null when not known. */
  stars: number | null;
  type: AcType;
  inverter: boolean;
  /** A photo uploaded in the admin area (its address); without one the website shows a drawing of the type. */
  photo?: string;
  /** Set by "Hide" in the admin area: the row is kept but not on the website. */
  hidden?: boolean;
}

export const AC_TYPE_LABELS = { split: 'Split', window: 'Window', cassette: 'Cassette', floor: 'Floor-standing' } as const;
export type AcType = keyof typeof AC_TYPE_LABELS;
export const AC_TYPES = Object.keys(AC_TYPE_LABELS) as AcType[];
/** ProductArt reads the drawing from a name; the floor-standing drawing is the one it calls a tower. */
export const AC_DRAWING_NAME: Record<AcType, string> = { split: 'split', window: 'window', cassette: 'cassette', floor: 'floor standing' };

export const AC_MODELS = data as readonly AcModel[];
export const AC_MODELS_KEY = 'shop.ac-models';

/** One stored row, or null when it is not complete (that row is then left out; the rest still show). */
export function acModelRow(raw: unknown): AcModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const ok =
    typeof r.id === 'string' &&
    /^[a-z0-9-]{1,100}$/.test(r.id) &&
    typeof r.brand === 'string' &&
    r.brand.trim() !== '' &&
    typeof r.model === 'string' &&
    r.model.trim() !== '' &&
    typeof r.ton === 'number' &&
    Number.isFinite(r.ton) &&
    r.ton > 0 &&
    (r.stars === null || (typeof r.stars === 'number' && [1, 2, 3, 4, 5].includes(r.stars))) &&
    AC_TYPES.includes(r.type as AcType) &&
    typeof r.inverter === 'boolean' &&
    (r.hidden === undefined || typeof r.hidden === 'boolean');
  if (!ok) return null;
  const { photo, ...rest } = r;
  // A photo that cannot be shown is dropped; the model itself stays.
  return (isEssUploadedPhoto(photo) ? { ...rest, photo } : rest) as unknown as AcModel;
}

/** The rows of a stored block that can be read, or null when the block holds no list. */
export function acModelRows(body: unknown): { raw: unknown[]; models: AcModel[] } | null {
  const raw = (body as { models?: unknown } | null | undefined)?.models;
  if (!Array.isArray(raw)) return null;
  const models = raw.map(acModelRow).filter((m): m is AcModel => m !== null);
  return models.length ? { raw, models } : null;
}

/** What the website shows for a published block: its rows that are not hidden; the built-in list if it holds none. */
export function shownAcModels(body: unknown): AcModel[] {
  return (acModelRows(body)?.models ?? AC_MODELS).filter((m) => !m.hidden);
}

/** Only an id that is in the list is accepted (it can come from a page address). */
export function acModelById(id: string | null | undefined, models: readonly AcModel[] = AC_MODELS): AcModel | null {
  return models.find((m) => m.id === id) ?? null;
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

export function acModelFacets(models: readonly AcModel[]): { brands: string[]; types: AcType[] } {
  return {
    brands: [...new Set(models.map((m) => m.brand))].sort((a, b) => a.localeCompare(b)),
    types: AC_TYPES.filter((t) => models.some((m) => m.type === t)),
  };
}

const tonBand = (ton: number): TonBand => (ton <= 1 ? 'upto1' : ton < 2 ? 'mid' : '2plus');

/** Case, spaces, dashes and slashes do not matter in a model number. */
export const bareAcText = (s: string) => s.toLowerCase().replace(/[\s\-/]+/g, '');

export function filterAcModels(models: readonly AcModel[], f: AcFilters): AcModel[] {
  const q = bareAcText(f.q);
  return models.filter(
    (m) =>
      (!f.brand || m.brand === f.brand) &&
      (!f.ton || tonBand(m.ton) === f.ton) &&
      (!f.stars || m.stars === f.stars) &&
      (!f.type || m.type === f.type) &&
      bareAcText(m.model).includes(q),
  );
}

/** "1.5 ton", "3 star" (left out when unknown), "Split", "Inverter". */
export function acModelSpecs(m: AcModel): string[] {
  return [
    `${m.ton} ton`,
    ...(m.stars === null ? [] : [`${m.stars} star`]),
    AC_TYPE_LABELS[m.type],
    m.inverter ? 'Inverter' : 'Non-inverter',
  ];
}

/** One model on one line, for the ESS office: "Daikin F50, 1.5 ton, 3 star, Split, Inverter". */
export const acModelName = (m: AcModel): string => [`${m.brand} ${m.model}`, ...acModelSpecs(m)].join(', ');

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
