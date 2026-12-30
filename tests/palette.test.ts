// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEME_KEY } from '@/components/theme/theme-switch';
import { PALETTES, PALETTE_KEY, PALETTE_SCRIPT, readPalette, resetColours, setPalette, subscribePalette } from '@/lib/palette';

const root = document.documentElement;
const runScript = () => new Function(PALETTE_SCRIPT)();
const block = (method: 'getItem' | 'setItem' | 'removeItem') =>
  vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw new Error('blocked');
  });

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  root.removeAttribute('data-palette');
  root.removeAttribute('data-theme');
});

describe('palette', () => {
  it('offers the five colour sets with their names', () => {
    expect(PALETTES).toEqual([
      { id: 'sky', label: 'Sky' },
      { id: 'aqua', label: 'Aqua and orange' },
      { id: 'navy', label: 'Navy menu' },
      { id: 'leaf', label: 'Leaf green' },
      { id: 'lilac', label: 'Lilac' },
    ]);
    expect(PALETTE_KEY).toBe('ess-palette');
  });

  it('unknown or blocked storage gives sky', () => {
    expect(readPalette()).toBe('sky');
    localStorage.setItem(PALETTE_KEY, 'pink');
    expect(readPalette()).toBe('sky');
    block('getItem');
    expect(readPalette()).toBe('sky');
  });

  it('reads a stored palette', () => {
    localStorage.setItem(PALETTE_KEY, 'leaf');
    expect(readPalette()).toBe('leaf');
  });

  it('setPalette sets data-palette on <html> and stores ess-palette', () => {
    setPalette('aqua');
    expect(root.getAttribute('data-palette')).toBe('aqua');
    expect(localStorage.getItem('ess-palette')).toBe('aqua');
    expect(readPalette()).toBe('aqua');
  });

  it('setPalette still changes the page when storage throws', () => {
    block('setItem');
    block('getItem');
    expect(() => setPalette('lilac')).not.toThrow();
    expect(root.getAttribute('data-palette')).toBe('lilac');
    // What the page shows now is what the colours panel must show as chosen.
    expect(readPalette()).toBe('lilac');
  });

  it('tells a listener when the palette changes', async () => {
    const seen = vi.fn();
    const stop = subscribePalette(seen);
    setPalette('navy');
    await Promise.resolve();
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
    setPalette('sky');
    await Promise.resolve();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('resetColours removes ess-palette and ess-theme, sets sky and light', () => {
    setPalette('navy');
    localStorage.setItem(THEME_KEY, 'dark');
    root.setAttribute('data-theme', 'dark');
    resetColours();
    expect(localStorage.getItem(PALETTE_KEY)).toBeNull();
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(root.getAttribute('data-palette')).toBe('sky');
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('resetColours still changes the page when storage throws', () => {
    root.setAttribute('data-theme', 'dark');
    block('removeItem');
    expect(() => resetColours()).not.toThrow();
    expect(root.getAttribute('data-palette')).toBe('sky');
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('PALETTE_SCRIPT applies a stored palette, and only a known one', () => {
    for (const { id } of PALETTES) {
      localStorage.setItem(PALETTE_KEY, id);
      runScript();
      expect(root.getAttribute('data-palette')).toBe(id);
    }
    root.removeAttribute('data-palette');
    localStorage.setItem(PALETTE_KEY, 'pink"]{}');
    runScript();
    expect(root.hasAttribute('data-palette')).toBe(false);
    localStorage.clear();
    runScript();
    expect(root.hasAttribute('data-palette')).toBe(false);
    block('getItem');
    expect(runScript).not.toThrow();
  });
});
