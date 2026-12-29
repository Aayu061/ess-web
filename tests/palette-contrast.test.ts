import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * Reads src/app/portal.css itself and works out the colours a person sees in each of the five palettes, day and
 * night: the palette tokens in cascade order, and see-through fills mixed over what is behind them.
 */
const css = readFileSync('src/app/portal.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

type Rule = { selectors: string[]; tokens: Record<string, string>; media: string | null };

function parse(source: string, media: string | null = null): Rule[] {
  const rules: Rule[] = [];
  let i = 0;
  while (i < source.length) {
    const open = source.indexOf('{', i);
    if (open === -1) break;
    let depth = 1;
    let end = open + 1;
    for (; end < source.length && depth > 0; end++) {
      if (source[end] === '{') depth++;
      if (source[end] === '}') depth--;
    }
    const head = source.slice(i, open).split(';').pop()!.trim();
    const body = source.slice(open + 1, end - 1);
    if (head.startsWith('@layer')) rules.push(...parse(body, media));
    else if (head.startsWith('@')) rules.push(...parse(body, head));
    else {
      const tokens: Record<string, string> = {};
      for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) tokens[m[1]] = m[2].trim();
      // Commas inside :is()/:where() are not used in this file, so a plain split is enough.
      rules.push({ selectors: head.split(',').map((s) => s.trim()), tokens, media });
    }
    i = end;
  }
  return rules;
}

const rules = parse(css);
const PALETTES = ['sky', 'aqua', 'navy', 'leaf', 'lilac'] as const;
const MODES = ['day', 'night'] as const;
type Palette = (typeof PALETTES)[number];
type Mode = (typeof MODES)[number];

/** The tokens in force on `.portal` (or on an element inside it) for one palette and mode. */
function tokens(palette: Palette, mode: Mode, inner?: '.p-menu'): Record<string, string> {
  const layer = (target: string) => {
    const matched: { weight: number; order: number; tokens: Record<string, string> }[] = [];
    rules.forEach((rule, order) => {
      if (rule.media) return;
      for (const selector of rule.selectors) {
        const m = selector.match(/^(?::root((?:\[data-(?:palette|theme)="\w+"\])+) )?(\.portal(?: \.p-menu)?)$/);
        if (!m || m[2] !== target) continue;
        const attrs = [...(m[1] ?? '').matchAll(/\[data-(palette|theme)="(\w+)"\]/g)];
        const applies = attrs.every(([, name, value]) => (name === 'palette' ? value === palette : (value === 'dark') === (mode === 'night')));
        if (applies) matched.push({ weight: attrs.length, order, tokens: rule.tokens });
      }
    });
    matched.sort((a, b) => a.weight - b.weight || a.order - b.order);
    return Object.assign({}, ...matched.map((x) => x.tokens)) as Record<string, string>;
  };
  return { ...layer('.portal'), ...(inner ? layer('.portal .p-menu') : {}) };
}

type Rgb = [number, number, number, number];

function colour(t: Record<string, string>, name: string): Rgb {
  let value = t[name];
  while (value?.startsWith('var(')) value = t[value.slice(4, -1)];
  const hex = value?.match(/^#([0-9a-f]{3,8})$/i)?.[1];
  if (!hex) throw new Error(`${name} is not a hex colour: ${value}`);
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
  const n = (at: number) => parseInt(full.slice(at, at + 2), 16);
  return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1];
}

const over = (top: Rgb, under: Rgb): Rgb => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as Rgb;

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ['--ink', '--muted', '--link', '--cool', '--heat-text', '--ok'];

/** Every text colour below 4.5:1 on any of the given backgrounds. */
function tooWeak(t: Record<string, string>, texts: string[], grounds: Record<string, Rgb>): string[] {
  return texts.flatMap((name) =>
    Object.entries(grounds)
      .map(([ground, bg]) => ({ ground, r: ratio(colour(t, name), bg) }))
      .filter((x) => x.r < 4.5)
      .map((x) => `${name} on ${x.ground}: ${x.r.toFixed(2)}`),
  );
}

describe.each(PALETTES.flatMap((p) => MODES.map((m) => [p, m] as const)))('%s, %s', (palette, mode) => {
  const t = tokens(palette, mode);
  const behind = () => ({ base: colour(t, '--base'), page: colour(t, '--page') });
  const cards = () =>
    Object.fromEntries(
      Object.entries(behind()).flatMap(([name, bg]) => ['--card-a', '--card-b'].map((c) => [`${c} over ${name}`, over(colour(t, c), bg)])),
    );

  it('ink, muted, link, heat-text and ok text are >= 4.5:1 on the base and on the card colour', () => {
    expect(tooWeak(t, TEXT, { ...behind(), ...cards(), surface: colour(t, '--surface') })).toEqual([]);
  });

  // The brightest point of each glow over the page: the hardest place for text, bare or through the glass.
  const spots = () =>
    ['--glow-1', '--glow-2', '--glow-3', '--glow-4']
      .filter((glow) => t[glow] !== 'transparent')
      .map((glow) => [glow, over(colour(t, glow), colour(t, '--page'))] as const);
  const through = (fills: [string, Rgb][]) =>
    Object.fromEntries(spots().flatMap(([glow, bg]) => fills.map(([name, fill]) => [`${name} over ${glow}`, over(fill, bg)])));

  it('text on a card stays >= 4.5:1 where a coloured glow is behind it', () => {
    expect(tooWeak(t, TEXT, through(['--card-a', '--card-b'].map((c) => [c, colour(t, c)])))).toEqual([]);
  });

  it('text on a card stays >= 4.5:1 with the fuller phone fill', () => {
    // The phone rule mixes --card-solid at 80% and 60% with nothing, which is that colour at that strength.
    const [r, g, b] = colour(t, '--card-solid');
    expect(tooWeak(t, TEXT, through([['phone 80%', [r, g, b, 0.8]], ['phone 60%', [r, g, b, 0.6]]]))).toEqual([]);
  });

  it('text on a late number card stays >= 4.5:1 with its day tint', () => {
    // By night the card has no tint.
    if (mode === 'night') return expect(css).toMatch(/:root\[data-theme="dark"\] \.portal \.p-stat\[data-tone='hot'\] \{\s*box-shadow: 0 10px 30px var\(--card-drop\);/);
    const share = Number(css.match(/inset 0 0 0 100vmax color-mix\(in srgb, var\(--heat-text\) (\d+)%/)?.[1]) / 100;
    expect(share).toBeGreaterThan(0);
    const [r, g, b] = colour(t, '--heat-text');
    const [sr, sg, sb] = colour(t, '--card-solid');
    const fills: [string, Rgb][] = [
      ['card a', colour(t, '--card-a')],
      ['card b', colour(t, '--card-b')],
      ['phone 60%', [sr, sg, sb, 0.6]],
    ];
    const tinted = Object.fromEntries(
      spots().flatMap(([glow, bg]) => fills.map(([name, fill]) => [`${name} over ${glow}`, over([r, g, b, share], over(fill, bg))])),
    );
    expect(tooWeak(t, ['--ink', '--muted', '--heat-text'], tinted)).toEqual([]);
  });

  it('menu text stays >= 4.5:1 where a coloured glow is behind it', () => {
    const menu = tokens(palette, mode, '.p-menu');
    const fills = ['--menu-a', '--menu-b', '--menu-solid'].map((c): [string, Rgb] => [c, colour(menu, c)]);
    expect(tooWeak(menu, TEXT, through(fills))).toEqual([]);
  });

  it('ink and muted text are >= 4.5:1 straight on the background', () => {
    // Coloured text is only allowed on cards and insets (see the top of portal.css).
    expect(tooWeak(t, ['--ink', '--muted'], { page: colour(t, '--page'), ...Object.fromEntries(spots()) })).toEqual([]);
  });

  it('button text is >= 4.5:1 on both ends of the button gradient', () => {
    expect(tooWeak(t, ['--btn-ink'], { from: colour(t, '--btn-a'), to: colour(t, '--btn-b') })).toEqual([]);
    expect(tooWeak(t, ['--quiet-ink'], { from: colour(t, '--quiet-a'), to: colour(t, '--quiet-b') })).toEqual([]);
  });

  it('menu text is >= 4.5:1 on both ends of the menu gradient', () => {
    const menu = tokens(palette, mode, '.p-menu');
    const grounds = Object.fromEntries(
      (['--base', '--page'] as const).flatMap((bg) =>
        ['--menu-a', '--menu-b'].map((end) => [`${end} over ${bg}`, over(colour(menu, end), colour(t, bg))]),
      ),
    );
    expect(tooWeak(menu, TEXT, grounds)).toEqual([]);
    // The chosen page in the menu is a button.
    expect(tooWeak(menu, ['--btn-ink'], { from: colour(menu, '--btn-a'), to: colour(menu, '--btn-b') })).toEqual([]);
  });
});

describe('the approved values', () => {
  const day: Record<Palette, [string, string, string, string]> = {
    sky: ['#e6edf9', '#b4c2de', '#1f5fd6', '#1f5fd6'],
    aqua: ['#e2f1f3', '#a9cbd1', '#0a6c7a', '#075a66'],
    navy: ['#e6edf9', '#b4c2de', '#1f5fd6', '#1f5fd6'],
    leaf: ['#e6f3ea', '#b0cdb9', '#17693f', '#17693f'],
    lilac: ['#ece8f8', '#c3b9df', '#5f3dc4', '#5f3dc4'],
  };
  const nightCool: Record<Palette, string> = { sky: '#9dc1ff', aqua: '#7fe3ea', navy: '#9dc1ff', leaf: '#8fe3b0', lilac: '#cdbcff' };
  const pick = (t: Record<string, string>, names: string[]) => names.map((n) => t[n]);

  it.each(PALETTES)('%s has its own colours', (p) => {
    expect(pick(tokens(p, 'day'), ['--base', '--shadow', '--cool', '--link'])).toEqual(day[p]);
    expect(tokens(p, 'night')['--cool']).toBe(nightCool[p]);
    const btn = p === 'aqua' ? ['#ffa766', '#ff8534', '#141414'] : ['#ffd64a', '#fbc000', '#141414'];
    for (const m of MODES) expect(pick(tokens(p, m), ['--btn-a', '--btn-b', '--btn-ink'])).toEqual(btn);
    expect(pick(tokens(p, 'day'), ['--ink', '--muted', '--heat-text', '--ok'])).toEqual(['#12163a', '#434a75', p === 'aqua' ? '#a3123a' : '#983104', '#17653f']);
    expect(pick(tokens(p, 'night'), ['--base', '--ink', '--muted', '--heat-text', '--ok'])).toEqual(['#1a2148', '#eef2ff', '#b6c0e6', '#ffb38a', '#7fe0b4']);
  });

  it('chart colours follow day and night, not the palette', () => {
    for (const p of PALETTES) {
      expect(pick(tokens(p, 'day'), ['--s1', '--s2', '--s3', '--s4'])).toEqual(['#1f5fd6', '#e08a00', '#16896a', '#8a5bd6']);
      expect(pick(tokens(p, 'night'), ['--s1', '--s2', '--s3', '--s4'])).toEqual(['#4f8cf0', '#cf8410', '#1c9a75', '#9a72e0']);
    }
  });

  it('only the navy palette has a navy menu', () => {
    for (const p of PALETTES) {
      const menu = tokens(p, 'day', '.p-menu');
      expect(menu['--menu-a'] === '#1a2360f2' && menu['--menu-b'] === '#101543f2').toBe(p === 'navy');
    }
  });
});

describe('scope', () => {
  it('every palette selector is scoped to .portal', () => {
    // Public pages have no .portal, so nothing in this file can change them.
    const selectors = rules.flatMap((r) => r.selectors);
    expect(selectors.length).toBeGreaterThan(20);
    expect(selectors.filter((s) => !/^(:root(\[[^\]]+\])* )?\.portal(?![\w-])/.test(s))).toEqual([]);
  });

  it('has the shared classes', () => {
    for (const name of ['card', 'btn', 'btn-quiet', 'inset', 'icon', 'menu', 'link', 'link-page']) {
      expect(css).toMatch(new RegExp(`\\.portal \\.p-${name}(?![\\w-])`));
    }
  });

  it('glass only blurs: a colour boost behind it would change what the contrast checks measure', () => {
    expect(css).toMatch(/backdrop-filter: blur\(/);
    expect(css).not.toMatch(/saturate\(/);
  });

  it('has an underlined ink link for text straight on the background', () => {
    const body = css.match(/\.portal \.p-link-page \{([^}]*)\}/)?.[1] ?? '';
    expect(body).toContain('color: var(--ink);');
    expect(body).toContain('text-decoration: underline;');
  });

  it('says at the top where coloured text is allowed', () => {
    const top = readFileSync('src/app/portal.css', 'utf8').split('*/')[0];
    expect(top).toMatch(/coloured text[^.]*only on cards and insets/i);
  });

  it('keeps every class rule in the components layer, so utility classes win', () => {
    // Outside the layer only token blocks, the background and the print tokens are left.
    let outside = css;
    for (let at = outside.indexOf('@layer components'); at !== -1; at = outside.indexOf('@layer components')) {
      let depth = 0;
      let end = outside.indexOf('{', at);
      do {
        if (outside[end] === '{') depth++;
        if (outside[end] === '}') depth--;
        end++;
      } while (depth > 0);
      outside = outside.slice(0, at) + outside.slice(end);
    }
    expect(outside.match(/\.p-[\w-]+/g)).toBeNull();
  });

  it('prints quiet buttons in dark ink and leaves the menu out', () => {
    const print = parse(css).filter((r) => r.media === '@media print');
    const root = Object.assign({}, ...print.filter((r) => r.selectors.includes('.portal')).map((r) => r.tokens)) as Record<string, string>;
    for (const name of ['--quiet-ink', '--quiet-a', '--quiet-b']) expect(root[name]).toMatch(/^#[0-9a-f]{6} !important$/);
    expect(css.slice(css.indexOf('@media print'))).toMatch(/\.portal \.p-menu \{\s*display: none/);
  });

  it('cards have no live blur on phones', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 760px)'));
    expect(phone).toMatch(/\.portal \.p-card[\s\S]*?backdrop-filter: none/);
  });

  it('globals.css loads this file', () => {
    expect(readFileSync('src/app/globals.css', 'utf8')).toContain('@import "./portal.css";');
  });
});
