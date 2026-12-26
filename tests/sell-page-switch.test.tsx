// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

// Owner, 27 Dec 2026: the public "Sell on ESS" page is hidden while SELL_PAGE_OPEN is false (src/lib/shop-mode.ts).

const { getCatalog, redirect } = vi.hoisted(() => ({
  getCatalog: vi.fn(async () => ({ services: [], amcPlans: [] })),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  }),
}));
vi.mock('@/lib/data', async (orig) => ({ ...(await orig<typeof import('@/lib/data')>()), getCatalog }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), redirect, usePathname: () => '/' }));

afterEach(() => {
  cleanup();
  vi.doUnmock('@/lib/shop-mode');
  vi.resetModules();
});

/** Loads the modules with the switch as asked. */
async function withSwitch(open: boolean) {
  vi.resetModules();
  vi.doMock('@/lib/shop-mode', async (orig) => {
    const real = await orig<typeof import('@/lib/shop-mode')>();
    return { ...real, SELL_PAGE_OPEN: open };
  });
}

async function footer() {
  const { SiteFooter } = await import('@/components/site/site-footer');
  const { FALLBACK_IDENTITY } = await vi.importActual<typeof import('@/lib/data')>('@/lib/data');
  return render(<SiteFooter identity={FALLBACK_IDENTITY} />);
}
const redirectsFor = async () => (await (await import('../next.config')).default.redirects!());
const sitemapUrls = async () => (await (await import('@/app/sitemap')).default()).map((e) => e.url);

// Why /sell goes through "?from=sell": Next passes a visitor's query on through any redirect (the same code here).
it('Next carries the query through a redirect to a bare /contact', async () => {
  const { prepareDestination } = await import('next/dist/shared/lib/router/utils/prepare-destination');
  const out = prepareDestination({ appendParamsToQuery: false, destination: '/contact', params: {}, query: { x: '1' } });
  expect(out.parsedDestination.query).toEqual({ x: '1' });
});

it('is switched off', async () => {
  expect((await import('@/lib/shop-mode')).SELL_PAGE_OPEN).toBe(false);
});

describe('switched off', () => {
  it('redirects /sell for now (never permanently), ahead of the old-site addresses, and in the page too', async () => {
    await withSwitch(false);
    const redirects = await redirectsFor();
    const rule = redirects.find((r) => r.source === '/sell')!;
    expect(rule).toEqual({ source: '/sell', destination: '/contact?from=sell', permanent: false });
    expect(redirects.indexOf(rule)).toBeLessThan(redirects.findIndex((r) => r.permanent));
    const { default: SellPage } = await import('@/app/(site)/sell/page');
    expect(() => SellPage()).toThrow('NEXT_REDIRECT /contact');
  });

  it('carries no query along: the address is then cleaned to /contact', async () => {
    await withSwitch(false);
    const { proxy, config } = await import('@/proxy');
    const { NextRequest } = await import('next/server');
    const res = await proxy(new NextRequest('https://ess.example/contact?from=sell&topic=new-ac&x=1'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://ess.example/contact');
    expect(res.headers.get('cache-control')).toBe('no-store');
    // The proxy runs on /contact only for an address that came from /sell.
    expect(config.matcher).toContainEqual({ source: '/contact', has: [{ type: 'query', key: 'from', value: 'sell' }] });
    const { closedSellRedirect } = await import('@/lib/shop-mode');
    expect(closedSellRedirect(new URL('https://ess.example/contact?from=sell&_rsc=a1'))?.toString()).toBe('https://ess.example/contact?_rsc=a1');
    for (const u of ['https://ess.example/contact', 'https://ess.example/contact?topic=new-ac', 'https://ess.example/services?from=sell']) {
      expect(closedSellRedirect(new URL(u))).toBeNull();
    }
  });

  it('has no footer link and no sitemap entry', async () => {
    await withSwitch(false);
    const { container } = await footer();
    expect(container.querySelector('a[href="/sell"]')).toBeNull();
    expect(screen.queryByText('Sell on ESS')).toBeNull();
    const urls = await sitemapUrls();
    expect(urls.some((u) => u.endsWith('/sell'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/contact'))).toBe(true);
  });
});

describe('switched on', () => {
  it('serves the page with its form, links to it and lists it', async () => {
    await withSwitch(true);
    expect((await redirectsFor()).some((r) => r.source === '/sell')).toBe(false);
    const { default: SellPage } = await import('@/app/(site)/sell/page');
    expect(() => SellPage()).not.toThrow();
    await footer();
    expect(screen.getByRole('link', { name: 'Sell on ESS' }).getAttribute('href')).toBe('/sell');
    expect((await sitemapUrls()).some((u) => u.endsWith('/sell'))).toBe(true);
  });
});
