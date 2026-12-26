import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AC_MODELS,
  NO_AC_FILTERS,
  acModelById,
  acModelFacets,
  acModelPriceHref,
  acModelPriceMessage,
  acModelSpecs,
  filterAcModels,
  type AcFilters,
  type AcModel,
} from '@/lib/ac-models';

const m = (over: Partial<AcModel> = {}): AcModel => ({ id: 'x', brand: 'Voltas', model: 'SAC 1-2/3 AB', ton: 1.5, stars: 3, type: 'split', inverter: true, ...over });
const find = (models: AcModel[], over: Partial<AcFilters>) => filterAcModels(models, { ...NO_AC_FILTERS, ...over }).map((x) => x.id);

describe('the data file', () => {
  const raw = readFileSync(new URL('../src/data/ac-models.json', import.meta.url), 'utf8');

  it('has the 85 checked models with unique ids, no two alike', () => {
    expect(AC_MODELS).toHaveLength(85);
    expect(new Set(AC_MODELS.map((x) => x.id)).size).toBe(85);
    // One model number is sold in several sizes and ratings, so a row is known by all four (the button says them).
    expect(new Set(AC_MODELS.map((x) => `${x.brand}|${x.model}|${x.ton}|${x.stars}`)).size).toBe(85);
    for (const x of AC_MODELS) expect(x.id).toMatch(/^[a-z0-9-]+$/);
  });

  it('holds allowed values only', () => {
    for (const x of AC_MODELS) {
      expect(Object.keys(x).sort()).toEqual(['brand', 'id', 'inverter', 'model', 'stars', 'ton', 'type']);
      expect(x.brand.trim()).not.toBe('');
      expect(x.model.trim()).not.toBe('');
      expect(x.ton).toBeGreaterThan(0);
      expect(x.ton).toBeLessThan(10);
      expect([1, 2, 3, 4, 5, null]).toContain(x.stars);
      expect(['split', 'window']).toContain(x.type);
      expect(typeof x.inverter).toBe('boolean');
    }
    expect(AC_MODELS.filter((x) => x.stars === null)).toHaveLength(2);
  });

  it('has no Daikin and never names a supplier', () => {
    expect(raw).not.toMatch(/daikin|shreeji|shriji|aircon india/i);
  });
});

describe('acModelById', () => {
  it('finds a listed id and nothing else', () => {
    expect(acModelById(AC_MODELS[0].id)).toBe(AC_MODELS[0]);
    for (const bad of [null, undefined, '', 'nope', '__proto__', 'constructor', `${AC_MODELS[0].id} `, AC_MODELS[0].model]) expect(acModelById(bad)).toBeNull();
  });
});

describe('facets', () => {
  it('lists each brand once, A to Z', () => {
    expect(acModelFacets(AC_MODELS).brands).toEqual(['Akabishi', 'Mitsubishi Electric', 'Mitsubishi Heavy Duty', 'Voltas']);
  });
});

describe('filterAcModels', () => {
  const list = [
    m({ id: 'a', ton: 0.8, stars: 5 }),
    m({ id: 'b', ton: 1, stars: 4, brand: 'Akabishi', model: 'RAM/RBM-AE13' }),
    m({ id: 'c', ton: 1.1, type: 'window', stars: 3 }),
    m({ id: 'd', ton: 1.95, stars: null }),
    m({ id: 'e', ton: 2, stars: 2 }),
    m({ id: 'f', ton: 3.1, stars: 1 }),
  ];

  it('keeps everything with no filter, in the order given', () => {
    expect(find(list, {})).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('splits the sizes: up to 1 ton, over 1 and under 2, 2 and above', () => {
    expect(find(list, { ton: 'upto1' })).toEqual(['a', 'b']);
    expect(find(list, { ton: 'mid' })).toEqual(['c', 'd']);
    expect(find(list, { ton: '2plus' })).toEqual(['e', 'f']);
  });

  it('filters by brand, exact stars and type, together', () => {
    expect(find(list, { brand: 'Akabishi' })).toEqual(['b']);
    expect(find(list, { stars: 3 })).toEqual(['c']);
    expect(find(list, { stars: 5 })).toEqual(['a']);
    expect(find(list, { type: 'window' })).toEqual(['c']);
    expect(find(list, { type: 'window', ton: 'upto1' })).toEqual([]);
  });

  it('searches the model number ignoring case, spaces, dashes and slashes', () => {
    for (const q of ['ram rbm ae13', 'RAMRBMAE13', 'ram/rbm-ae13', ' Ae-13 ']) expect(find(list, { q })).toEqual(['b']);
    expect(find(list, { q: 'sac123ab' })).toEqual(['a', 'c', 'd', 'e', 'f']);
    // Only the model number is searched, not the brand.
    expect(find(list, { q: 'akabishi' })).toEqual([]);
    expect(find(list, { q: ' - / ' })).toHaveLength(6);
  });
});

describe('the words for one model', () => {
  it('lists size, stars, type and inverter, leaving out unknown stars', () => {
    expect(acModelSpecs(m())).toEqual(['1.5 ton', '3 star', 'Split', 'Inverter']);
    expect(acModelSpecs(m({ ton: 1, stars: null, type: 'window', inverter: false }))).toEqual(['1 ton', 'Window', 'Non-inverter']);
  });

  it('writes the price request and the link', () => {
    expect(acModelPriceMessage(m({ model: 'SAC122 FS' }))).toBe('Please send me a price for: Voltas SAC122 FS (1.5 ton, 3 star, Split, Inverter)\n');
    expect(acModelPriceMessage(m({ model: 'W1', stars: null, type: 'window', inverter: false }))).toBe('Please send me a price for: Voltas W1 (1.5 ton, Window, Non-inverter)\n');
    expect(acModelPriceHref(m({ id: 'voltas-w1' }))).toBe('/contact?topic=new-ac&model=voltas-w1#msg');
  });
});
