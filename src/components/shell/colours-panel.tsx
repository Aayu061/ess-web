'use client';

/* The Colours dialog of the profile menu: five colour sets and day or night, on this device only. */
import { useEffect, useId, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import { Check, Moon, Sun, X } from 'lucide-react';
import { THEME_KEY } from '@/components/theme/theme-switch';
import { PALETTES, readPalette, resetColours, setPalette, subscribePalette, type Palette } from '@/lib/palette';

type Theme = 'light' | 'dark';

/** The little picture of each set: its background, menu and button. */
const PREVIEW: Record<Palette, [string, string, string]> = {
  sky: ['linear-gradient(135deg,#a9c8ff,#c9f1fa)', '#ffffffd9', '#ffc915'],
  aqua: ['linear-gradient(135deg,#8be0e4,#ffd9bc)', '#ffffffd9', '#ff8d42'],
  navy: ['linear-gradient(135deg,#a9c8ff,#c9f1fa)', '#1a2360', '#ffc915'],
  leaf: ['linear-gradient(135deg,#a8e4bd,#dcf0ad)', '#ffffffd9', '#ffc915'],
  lilac: ['linear-gradient(135deg,#cbb9ff,#ffd0e6)', '#ffffffd9', '#ffc915'],
};

function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
const readTheme = (): Theme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

/** The same attribute and saved key as the public day/night switch, so the two agree. */
function setTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private mode or blocked storage: the choice lasts for this visit only.
  }
}

export function ColoursPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const palette = useSyncExternalStore(subscribePalette, readPalette, (): Palette => 'sky');
  const theme = useSyncExternalStore(subscribeTheme, readTheme, (): Theme => 'light');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const chosen = PALETTES.find((p) => p.id === palette)!.label;

  return (
    <dialog
      ref={ref}
      className="p-dialog"
      aria-labelledby={`${id}-title`}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Handled here, so the menu behind does not close too.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="p-dialog-body">
        <div className="p-dialog-head">
          <h2 id={`${id}-title`}>Colours</h2>
          <button type="button" className="p-tg" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        <p className="p-dialog-note">Choose what is easiest on your eyes. Only you see this change, on this device.</p>

        <fieldset>
          <legend>Colour</legend>
          <div className="p-pals">
            {PALETTES.map((p) => {
              const [ground, menu, button] = PREVIEW[p.id];
              return (
                <label key={p.id} className="p-choice">
                  <input type="radio" name={`${id}-palette`} checked={palette === p.id} onChange={() => setPalette(p.id)} />
                  <span className="p-preview" aria-hidden="true" style={{ '--pv': ground, '--pv-menu': menu, '--pv-btn': button } as CSSProperties}>
                    <i />
                    <span />
                  </span>
                  <span className="p-choice-name">{p.label}</span>
                  <span className="p-tick" aria-hidden="true">
                    <Check size={14} strokeWidth={3} />
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend>Day or night</legend>
          <div className="p-modes">
            {(
              [
                ['light', 'Day', Sun],
                ['dark', 'Night', Moon],
              ] as const
            ).map(([value, name, Icon]) => (
              <label key={value} className="p-choice">
                <input type="radio" name={`${id}-theme`} checked={theme === value} onChange={() => setTheme(value)} />
                <Icon aria-hidden="true" size={20} />
                <span className="p-choice-name">{name}</span>
                <span className="p-tick" aria-hidden="true">
                  <Check size={14} strokeWidth={3} />
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <p role="status" className="sr-only">
          {open ? `${chosen}, ${theme === 'dark' ? 'night' : 'day'}` : ''}
        </p>

        <div className="p-dialog-foot">
          <button
            type="button"
            className="p-btn-quiet"
            onClick={() => {
              resetColours();
              onClose();
            }}
          >
            Back to ESS colours
          </button>
          <button type="button" className="p-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
