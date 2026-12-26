import { readFileSync } from 'node:fs';
import { isValidElement, type ReactNode, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PageBanner } from '@/components/site/page-banner';

vi.mock('@/lib/data', async (orig) => ({
  ...(await orig<typeof import('@/lib/data')>()),
  getCatalog: async () => ({ services: [], amcPlans: [] }),
  getSiteBasics: async () => ({ identity: { phone: '+91 7977805245' }, hero: {} }),
}));

/** The props the page gives its PageBanner. */
function bannerProps(node: ReactNode): { slim?: boolean } | null {
  if (Array.isArray(node)) return node.map(bannerProps).find(Boolean) ?? null;
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<{ children?: ReactNode; slim?: boolean }>;
  return el.type === PageBanner ? el.props : bannerProps(el.props.children);
}

describe('page banner on phones (B6)', () => {
  it('is smallest on Book and Track', async () => {
    const Book = (await import('@/app/(site)/book/page')).default;
    const Track = (await import('@/app/(site)/track/page')).default;
    expect(bannerProps(await Book())?.slim).toBe(true);
    expect(bannerProps(Track())?.slim).toBe(true);
  });

  it('is about half as high below 761 px; computers keep their height', () => {
    const css = readFileSync('src/app/globals.css', 'utf8').replace(/\r\n/g, '\n');
    expect(css).toContain('height: calc(clamp(190px, 30vh, 280px) + var(--header-h));');
    const phone = css.slice(css.indexOf('/* Phones: about half'));
    expect(phone).toMatch(/@media \(max-width: 760px\) \{\n  \.page-banner \{\n    height: calc\(80px \+ var\(--header-h\)\);/);
    expect(phone).toMatch(/\.page-banner-slim \{\n    height: calc\(48px \+ var\(--header-h\)\);/);
  });
});
