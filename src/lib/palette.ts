/*
 * The colour set of the signed-in pages (admin, seller, customer account). The choice is kept on this device only and
 * shown as data-palette on <html>; the colours themselves are in src/app/portal.css. Public pages have no `.portal`,
 * so the attribute changes nothing there. Same pattern as the day/night switch (components/theme/theme-switch.tsx).
 */
import { THEME_KEY } from '@/components/theme/theme-switch';

export type Palette = 'sky' | 'aqua' | 'navy' | 'leaf' | 'lilac';

export const PALETTES: readonly { id: Palette; label: string }[] = [
  { id: 'sky', label: 'Sky' },
  { id: 'aqua', label: 'Aqua and orange' },
  { id: 'navy', label: 'Navy menu' },
  { id: 'leaf', label: 'Leaf green' },
  { id: 'lilac', label: 'Lilac' },
];

export const PALETTE_KEY = 'ess-palette';

const IDS: readonly string[] = PALETTES.map((p) => p.id);
const isPalette = (value: string | null): value is Palette => value !== null && IDS.includes(value);

/** Runs in <head> before paint. Only a known name is applied; anything else leaves Sky. */
export const PALETTE_SCRIPT = `(function(){try{var p=localStorage.getItem("${PALETTE_KEY}");if(${JSON.stringify(IDS)}.indexOf(p)>-1)document.documentElement.setAttribute("data-palette",p)}catch(e){}})()`;

/** The colour set in use: what the page shows now, else the saved one, else Sky. */
export function readPalette(): Palette {
  const shown = document.documentElement.getAttribute('data-palette');
  if (isPalette(shown)) return shown;
  try {
    const saved = localStorage.getItem(PALETTE_KEY);
    if (isPalette(saved)) return saved;
  } catch {
    // Blocked storage: the standard colours.
  }
  return 'sky';
}

/** For useSyncExternalStore, with readPalette. */
export function subscribePalette(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette'] });
  return () => observer.disconnect();
}

export function setPalette(palette: Palette): void {
  document.documentElement.setAttribute('data-palette', palette);
  try {
    localStorage.setItem(PALETTE_KEY, palette);
  } catch {
    // Private mode or blocked storage: the choice lasts for this visit only.
  }
}

/** "Back to ESS colours": Sky, day, and nothing saved. */
export function resetColours(): void {
  document.documentElement.setAttribute('data-palette', 'sky');
  document.documentElement.setAttribute('data-theme', 'light');
  try {
    localStorage.removeItem(PALETTE_KEY);
    localStorage.removeItem(THEME_KEY);
  } catch {
    // Nothing could have been saved either.
  }
}
