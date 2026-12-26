import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The bright "heat" orange is under 4.5:1 on the pale page, so words use text-heat-text (globals.css). Public pages
 * only: the seller and admin areas are looked after separately.
 */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

describe('problem and warning text on public pages', () => {
  it('uses the readable heat colour', () => {
    const bad = files('src')
      .filter((f) => !/[\\/](seller|admin)[\\/]/.test(f))
      // hover:text-heat on an icon button is not text.
      .filter((f) => /(?<![\w:-])text-heat(?![\w-])/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
