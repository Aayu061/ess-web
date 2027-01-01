import { AC_TYPES, bareAcText, acModelRow, type AcModel, type AcType } from '@/lib/ac-models';
import { isEssUploadedPhoto } from '@/lib/product-photo';

/**
 * "AC models" (/admin/ac-models): the checks on the form and the changes to the stored list. Used by the form in the
 * browser and again by the server actions.
 *
 * A change works on the rows as they are stored: every other row, even one that cannot be read, is kept as it is.
 */

export const AC_ADMIN_MESSAGES = {
  brandEmpty: 'Enter the brand.',
  brandLong: 'Keep the brand to 40 characters or fewer.',
  modelEmpty: 'Enter the model number.',
  modelLong: 'Keep the model number to 60 characters or fewer.',
  characters: 'Use normal letters, numbers and signs only.',
  ton: 'Enter the ton from 0.5 to 20, with at most 2 decimals, e.g. 1.5.',
  stars: 'Choose 1 to 5 stars, or "Not rated".',
  type: 'Choose a type from the list.',
  photo: 'Choose one of the uploaded photos, or the drawing.',
  duplicate: 'This AC is already in the list.',
  duplicateHidden: 'This AC is already in the list, but hidden. Press Show to put it back.',
  gone: 'This AC is no longer in the list.',
  changed: 'Someone else changed this AC. The form now shows the new values.',
  full: 'The list is full, so this was not saved. Please ask your developer to make room.',
  saved: 'Saved. It is on the website now.',
  savedHidden: 'Saved. This AC is hidden from the website.',
  checkFields: 'Check the highlighted fields and try again.',
  notSaved: 'Could not save. Please try again.',
  notPublished: 'Your change was not saved to the website. Please try again.',
  unreachable: "We couldn't reach PYS. It may be waking up — try again in a minute.",
  signIn: 'Please sign in again.',
  forbidden: "You don't have access to this.",
} as const;

/** The form's values, as typed. */
export interface AcModelValues {
  brand: string;
  model: string;
  ton: string;
  /** '' = not rated. */
  stars: string;
  type: string;
  inverter: boolean;
  /** An uploaded photo's address; '' = the drawing. */
  photo: string;
}

export const toAcValues = (m: AcModel): AcModelValues => ({
  brand: m.brand,
  model: m.model,
  ton: String(m.ton),
  stars: m.stars === null ? '' : String(m.stars),
  type: m.type,
  inverter: m.inverter,
  photo: m.photo ?? '',
});

type Fields = Partial<Record<'brand' | 'model' | 'ton' | 'stars' | 'type' | 'photo', string>>;
type Checked = Omit<AcModel, 'id' | 'hidden'>;

/** Control and invisible characters (new lines, zero width spaces …). */
const ODD = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const oneLine = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/ {2,}/g, ' ') : '');

export function checkAcModel(input: AcModelValues): { ok: true; value: Checked } | { ok: false; fields: Fields } {
  const fields: Fields = {};
  const text = (key: 'brand' | 'model', max: number, empty: string, long: string) => {
    const v = oneLine(input[key]);
    if (ODD.test(v)) fields[key] = AC_ADMIN_MESSAGES.characters;
    else if (!v) fields[key] = empty;
    else if (v.length > max) fields[key] = long;
    return v;
  };
  const brand = text('brand', 40, AC_ADMIN_MESSAGES.brandEmpty, AC_ADMIN_MESSAGES.brandLong);
  const model = text('model', 60, AC_ADMIN_MESSAGES.modelEmpty, AC_ADMIN_MESSAGES.modelLong);
  const tonText = oneLine(input.ton);
  const ton = /^\d{1,2}(\.\d{1,2})?$/.test(tonText) ? Number(tonText) : NaN;
  if (!(ton >= 0.5 && ton <= 20)) fields.ton = AC_ADMIN_MESSAGES.ton;
  if (!['', '1', '2', '3', '4', '5'].includes(input.stars)) fields.stars = AC_ADMIN_MESSAGES.stars;
  if (!AC_TYPES.includes(input.type as AcType)) fields.type = AC_ADMIN_MESSAGES.type;
  const photo = input.photo || null;
  if (photo !== null && !isEssUploadedPhoto(photo)) fields.photo = AC_ADMIN_MESSAGES.photo;
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, value: { brand, model, ton, stars: input.stars ? Number(input.stars) : null, type: input.type as AcType, inverter: input.inverter === true, ...(photo && { photo }) } };
}

export type AcResult = { ok: true; rows: unknown[] } | { ok: false; error?: string; fields?: Fields; current?: AcModel };

const models = (rows: readonly unknown[]) => rows.map(acModelRow).filter((m): m is AcModel => m !== null);

/** Where the row with this id is in the stored list, or -1. */
const indexOf = (rows: readonly unknown[], id: string) => rows.findIndex((r) => acModelRow(r)?.id === id);

/** All six facts of an AC (the photo is not one). The same model number with another ton, star rating or type is another AC. */
const sameAs = (m: Checked) => JSON.stringify([bareAcText(m.brand), bareAcText(m.model), m.ton, m.stars, m.type, m.inverter]);

/** PYS refuses a block over 64 KB. */
const MAX_BYTES = 64 * 1024;
const fits = (rows: unknown[]): AcResult =>
  new TextEncoder().encode(JSON.stringify({ models: rows })).length > MAX_BYTES ? { ok: false, error: AC_ADMIN_MESSAGES.full } : { ok: true, rows };

/** The checked values with the brand spelled as it already is, or why they cannot be stored. `others`: every other row. */
function prepare(others: readonly AcModel[], input: AcModelValues): { ok: true; value: Checked } | Extract<AcResult, { ok: false }> {
  const checked = checkAcModel(input);
  if (!checked.ok) return checked;
  const brand = others.find((m) => bareAcText(m.brand) === bareAcText(checked.value.brand))?.brand ?? checked.value.brand;
  const value = { ...checked.value, brand };
  const twins = others.filter((m) => sameAs(m) === sameAs(value));
  if (twins.length) return { ok: false, error: twins.every((m) => m.hidden) ? AC_ADMIN_MESSAGES.duplicateHidden : AC_ADMIN_MESSAGES.duplicate };
  return { ok: true, value };
}

/** A new id from the brand and model, for the address of "Ask for a price". */
function newId(rows: readonly unknown[], m: Checked): string {
  const base =
    `${m.brand} ${m.model}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'ac';
  const taken = new Set(rows.map((r) => (r as { id?: unknown } | null)?.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function addAcModel(rows: readonly unknown[], input: AcModelValues): AcResult {
  const ready = prepare(models(rows), input);
  if (!ready.ok) return ready;
  return fits([...rows, { id: newId(rows, ready.value), ...ready.value }]);
}

/** `before` is the row the form was opened with: a row changed since then is not overwritten. */
export function editAcModel(rows: readonly unknown[], id: string, before: AcModel, input: AcModelValues): AcResult {
  const at = indexOf(rows, id);
  if (at < 0) return { ok: false, error: AC_ADMIN_MESSAGES.gone };
  const current = acModelRow(rows[at])!;
  if (JSON.stringify(toAcValues(current)) !== JSON.stringify(toAcValues(before))) return { ok: false, error: AC_ADMIN_MESSAGES.changed, current };
  const ready = prepare(
    models(rows).filter((m) => m.id !== id),
    input,
  );
  if (!ready.ok) return ready;
  // The form holds every fact, so a photo that was taken off is not kept from the old row.
  const next: AcModel = { ...current, photo: undefined, ...ready.value };
  if (!next.photo) delete next.photo;
  return fits(rows.map((r, i) => (i === at ? next : r)));
}

export function setAcModelRowHidden(rows: readonly unknown[], id: string, hidden: boolean): AcResult {
  const at = indexOf(rows, id);
  if (at < 0) return { ok: false, error: AC_ADMIN_MESSAGES.gone };
  const next: AcModel = { ...acModelRow(rows[at])! };
  if (hidden) next.hidden = true;
  else delete next.hidden;
  return fits(rows.map((r, i) => (i === at ? next : r)));
}
