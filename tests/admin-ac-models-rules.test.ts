import { describe, expect, it } from 'vitest';
import { AC_MODELS, acModelById, acModelFacets, acModelRow, acModelSpecs, shownAcModels, type AcModel } from '@/lib/ac-models';
import { AC_ADMIN_MESSAGES as M, addAcModel, checkAcModel, editAcModel, setAcModelRowHidden, toAcValues, type AcModelValues, type AcResult } from '@/lib/admin/ac-models';

const row = (over: Partial<AcModel> = {}): AcModel => ({ id: 'voltas-ab-1', brand: 'Voltas', model: 'SAC 1-2/3', ton: 1.5, stars: 3, type: 'split', inverter: true, ...over });
const values = (over: Partial<AcModelValues> = {}): AcModelValues => ({ brand: 'Voltas', model: 'SAC 1-2/3', ton: '1.5', stars: '3', type: 'split', inverter: true, photo: '', ...over });
const PHOTO = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos/2026-12-31/9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11.png';
const rowsOf = (r: AcResult) => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.rows as AcModel[];
};

describe('one row of the stored list', () => {
  it('reads a good row, with cassette and floor types and the hidden mark', () => {
    for (const type of ['split', 'window', 'cassette', 'floor'] as const) expect(acModelRow(row({ type }))).toEqual(row({ type }));
    expect(acModelRow(row({ hidden: true }))).toEqual(row({ hidden: true }));
    expect(acModelRow(row({ stars: null }))?.stars).toBeNull();
  });

  it.each([
    null,
    'x',
    { ...row(), id: 'A B' },
    { ...row(), brand: '' },
    { ...row(), model: 7 },
    { ...row(), ton: '1.5' },
    { ...row(), ton: 0 },
    { ...row(), stars: 9 },
    { ...row(), type: 'tower' },
    { ...row(), inverter: 'yes' },
    { ...row(), hidden: 'yes' },
  ])('leaves out the broken row %o', (bad) => expect(acModelRow(bad)).toBeNull());
});

describe('the photo of a model', () => {
  it('keeps an uploaded ESS photo, and drops any other address without losing the row', () => {
    expect(acModelRow(row({ photo: PHOTO }))).toEqual(row({ photo: PHOTO }));
    for (const photo of ['https://evil.com/a.png', PHOTO.replace('2026-12-31/', 'sellers/COOLCO/2026-12-31/'), 'x', '', 7, null]) {
      const read = acModelRow({ ...row(), photo });
      expect(read).toEqual(row());
      expect(read).not.toHaveProperty('photo');
    }
  });

  it('is stored when chosen, left out when not, and refused when it is not an uploaded ESS photo', () => {
    expect(rowsOf(addAcModel([], values({ photo: PHOTO })))[0].photo).toBe(PHOTO);
    expect(rowsOf(addAcModel([], values()))[0]).not.toHaveProperty('photo');
    expect(checkAcModel(values({ photo: 'https://evil.com/a.png' }))).toEqual({ ok: false, fields: { photo: M.photo } });
  });

  it('can be added to, changed on and taken off a model; a change by someone else is not overwritten', () => {
    const before = row();
    const added = rowsOf(editAcModel([before], before.id, before, values({ photo: PHOTO })));
    expect(added).toEqual([row({ photo: PHOTO })]);
    expect(rowsOf(editAcModel(added, before.id, added[0], values()))[0]).not.toHaveProperty('photo');
    expect(editAcModel(added, before.id, before, values({ ton: '2' }))).toMatchObject({ ok: false, error: M.changed });
  });

  it('does not make a second AC of the same one', () => {
    expect(addAcModel([row()], values({ photo: PHOTO }))).toEqual({ ok: false, error: M.duplicate });
  });
});

describe('the list the website shows', () => {
  it('shows the published rows that are not hidden, and leaves a broken row out', () => {
    const body = { models: [row(), { junk: true }, row({ id: 'b', hidden: true }), row({ id: 'c' })] };
    expect(shownAcModels(body).map((m) => m.id)).toEqual(['voltas-ab-1', 'c']);
  });

  it.each([undefined, null, 'x', [], {}, { models: 'x' }, { models: [] }, { models: [{ junk: 1 }] }])('uses the built-in list for %o', (body) => {
    expect(shownAcModels(body)).toEqual(AC_MODELS);
  });

  it('shows nothing when every row is hidden', () => expect(shownAcModels({ models: [row({ hidden: true })] })).toEqual([]));

  it('accepts only an id that is in the given list', () => {
    expect(acModelById('voltas-ab-1', [row()])).toEqual(row());
    expect(acModelById(AC_MODELS[0].id, [row()])).toBeNull();
  });

  it('names the new types and offers only types that are in the list', () => {
    expect(acModelSpecs(row({ type: 'cassette' }))).toContain('Cassette');
    expect(acModelSpecs(row({ type: 'floor' }))).toContain('Floor-standing');
    expect(acModelFacets([row({ type: 'floor' }), row()]).types).toEqual(['split', 'floor']);
  });
});

describe('checking the form', () => {
  it('cleans a good form', () => {
    expect(checkAcModel(values({ brand: '  Blue   Star ', model: ' ab 1 ', ton: ' 2.25 ', stars: '', type: 'floor', inverter: false }))).toEqual({
      ok: true,
      value: { brand: 'Blue Star', model: 'ab 1', ton: 2.25, stars: null, type: 'floor', inverter: false },
    });
  });

  it.each([
    ['brand', { brand: '  ' }, M.brandEmpty],
    ['brand', { brand: 'x'.repeat(41) }, M.brandLong],
    ['brand', { brand: 'Vol\u0007tas' }, M.characters],
    ['model', { model: '' }, M.modelEmpty],
    ['model', { model: 'x'.repeat(61) }, M.modelLong],
    ['model', { model: 'a\nb' }, M.characters],
    ['model', { model: 'a\u200bb' }, M.characters],
    ['ton', { ton: '' }, M.ton],
    ['ton', { ton: '0.4' }, M.ton],
    ['ton', { ton: '20.5' }, M.ton],
    ['ton', { ton: '1.555' }, M.ton],
    ['ton', { ton: '1e1' }, M.ton],
    ['stars', { stars: '6' }, M.stars],
    ['type', { type: 'tower' }, M.type],
  ])('refuses a bad %s (%o)', (field, over, message) => {
    const r = checkAcModel(values(over));
    expect(r.ok ? {} : r.fields).toEqual({ [field]: message });
  });

  it('takes the edges 0.5 and 20', () => {
    expect(checkAcModel(values({ ton: '0.5' })).ok).toBe(true);
    expect(checkAcModel(values({ ton: '20' })).ok).toBe(true);
  });

  it('turns a row into form text', () => {
    expect(toAcValues(row({ stars: null }))).toEqual(values({ stars: '' }));
  });
});

describe('adding', () => {
  it('adds at the end with a new id from the brand and model, keeping every other row as it was', () => {
    const before = [row(), { junk: true }];
    const after = rowsOf(addAcModel(before, values({ ton: '2' })));
    expect(after.slice(0, 2)).toEqual(before);
    expect(after[2]).toMatchObject({ brand: 'Voltas', model: 'SAC 1-2/3', ton: 2 });
    expect(after[2].id).toMatch(/^[a-z0-9-]+$/);
    const again = rowsOf(addAcModel(after, values({ ton: '2', stars: '5' })));
    expect(new Set(again.slice(2).map((x) => x.id)).size).toBe(2);
  });

  it.each([{ ton: '2' }, { stars: '5' }, { stars: '' }, { type: 'window' }, { inverter: false }])('the same model number is its own row when %o differs', (over) => {
    expect(addAcModel([row()], values(over)).ok).toBe(true);
  });

  it('refuses the same AC, ignoring capitals, spaces, dashes and slashes', () => {
    const r = addAcModel([row()], values({ brand: 'vol tas', model: 'sac123', ton: '1.50' }));
    expect(r).toEqual({ ok: false, error: M.duplicate });
  });

  it('says when the same AC is there but hidden', () => {
    expect(addAcModel([row({ hidden: true })], values())).toEqual({ ok: false, error: M.duplicateHidden });
  });

  it('uses the existing spelling of a brand', () => {
    expect(rowsOf(addAcModel([row()], values({ brand: 'VOL TAS', model: 'other' })))[1].brand).toBe('Voltas');
  });
});

describe('editing', () => {
  it('changes only that row, keeps its id and hidden mark', () => {
    const rows = [row({ hidden: true }), row({ id: 'b', model: 'B' }), { junk: true }];
    const after = rowsOf(editAcModel(rows, 'voltas-ab-1', row({ hidden: true }), values({ model: 'NEW 1', ton: '2' })));
    expect(after).toEqual([{ ...row({ hidden: true }), model: 'NEW 1', ton: 2 }, rows[1], rows[2]]);
  });

  it('lets a lone brand be respelled', () => {
    expect(rowsOf(editAcModel([row()], 'voltas-ab-1', row(), values({ brand: 'VOLTAS' })))[0].brand).toBe('VOLTAS');
  });

  it('refuses a row that is gone', () => {
    expect(editAcModel([row({ id: 'b' })], 'voltas-ab-1', row(), values())).toEqual({ ok: false, error: M.gone });
  });

  it('refuses a row changed since the form was opened, with the new values', () => {
    const now = row({ ton: 2 });
    expect(editAcModel([now], 'voltas-ab-1', row(), values({ stars: '5' }))).toEqual({ ok: false, error: M.changed, current: now });
  });

  it('refuses an edit that makes it the same as another row', () => {
    expect(editAcModel([row(), row({ id: 'b', ton: 2 })], 'b', row({ id: 'b', ton: 2 }), values())).toEqual({ ok: false, error: M.duplicate });
  });
});

describe('hide and show', () => {
  it('marks one row, and takes the mark off again', () => {
    const rows = [row(), row({ id: 'b' })];
    const hidden = rowsOf(setAcModelRowHidden(rows, 'b', true));
    expect(hidden).toEqual([row(), row({ id: 'b', hidden: true })]);
    expect(rowsOf(setAcModelRowHidden(hidden, 'b', false))).toEqual(rows);
    expect(setAcModelRowHidden(rows, 'zz', true)).toEqual({ ok: false, error: M.gone });
  });
});

describe('the size limit', () => {
  const many = Array.from({ length: 700 }, (_, i) => row({ id: `r${i}`, model: `Model number ${i}` }));
  it('allows exactly 64 KB, counted in bytes, and refuses one more', () => {
    const bytes = (rows: unknown[]) => Buffer.byteLength(JSON.stringify({ models: rows }), 'utf8');
    const change = (extra: number) => {
      // Letters of two bytes, so that counting characters would give another answer.
      const filler = { note: '\u00e9'.repeat(1000) + 'x'.repeat(extra) };
      return setAcModelRowHidden([row({ id: 'a' }), filler], 'a', true);
    };
    const room = 64 * 1024 - bytes(rowsOf(change(0)));
    expect(bytes(rowsOf(change(room)))).toBe(64 * 1024);
    expect(change(room + 1)).toEqual({ ok: false, error: M.full });
  });

  it('refuses kindly before PYS refuses the block', () => {
    expect(addAcModel(many, values({ model: 'one more' }))).toEqual({ ok: false, error: M.full });
  });
});
