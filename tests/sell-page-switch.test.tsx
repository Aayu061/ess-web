// @vitest-environment jsdom
import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

// Owner, 1 Jan 2027: ESS is the only seller, so the public "Sell on ESS" page is gone. Old links still lead somewhere.

vi.mock('@/lib/data', async (orig) => ({ ...(await orig<typeof import('@/lib/data')>()), getCatalog: async () => ({ services: [], amcPlans: [] }) }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), usePathname: () => '/' }));

import sitemap from '@/app/sitemap';
import { SiteFooter } from '@/components/site/site-footer';
import { FALLBACK_IDENTITY } from '@/lib/data';
import { requestSchema } from '@/lib/request-schema';
import { closedSellRedirect } from '@/lib/shop-mode';
import nextConfig from '../next.config';

afterEach(cleanup);

// Why /sell goes through "?from=sell": Next passes a visitor's query on through any redirect (the same code here).
it('Next carries the query through a redirect to a bare /contact', async () => {
  const { prepareDestination } = await import('next/dist/shared/lib/router/utils/prepare-destination');
  const out = prepareDestination({ appendParamsToQuery: false, destination: '/contact', params: {}, query: { x: '1' } });
  expect(out.parsedDestination.query).toEqual({ x: '1' });
});

describe('the old /sell address', () => {
  it('has no page, and goes to the contact form ahead of the old-site addresses', async () => {
    expect(existsSync('src/app/(site)/sell')).toBe(false);
    const redirects = await nextConfig.redirects!();
    const rule = redirects.find((r) => r.source === '/sell')!;
    expect(rule).toEqual({ source: '/sell', destination: '/contact?from=sell', permanent: false });
    expect(redirects.indexOf(rule)).toBeLessThan(redirects.findIndex((r) => r.permanent));
  });

  it('carries no query along: the address is then cleaned to /contact', async () => {
    const { proxy, config } = await import('@/proxy');
    const { NextRequest } = await import('next/server');
    const res = await proxy(new NextRequest('https://ess.example/contact?from=sell&topic=new-ac&x=1'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://ess.example/contact');
    expect(res.headers.get('cache-control')).toBe('no-store');
    // The proxy runs on /contact only for an address that came from /sell.
    expect(config.matcher).toContainEqual({ source: '/contact', has: [{ type: 'query', key: 'from', value: 'sell' }] });
    expect(closedSellRedirect(new URL('https://ess.example/contact?from=sell&_rsc=a1'))?.toString()).toBe('https://ess.example/contact?_rsc=a1');
    for (const u of ['https://ess.example/contact', 'https://ess.example/contact?topic=new-ac', 'https://ess.example/services?from=sell']) {
      expect(closedSellRedirect(new URL(u))).toBeNull();
    }
  });

  it('is not in the footer or the sitemap', async () => {
    const { container } = render(<SiteFooter identity={FALLBACK_IDENTITY} />);
    expect(container.querySelector('a[href="/sell"]')).toBeNull();
    expect(screen.queryByText(/sell on ess/i)).toBeNull();
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith('/sell'))).toBe(false);
    expect(urls.some((u) => u.endsWith('/contact'))).toBe(true);
  });

  it('takes no dealer requests any more', () => {
    const r = requestSchema.safeParse({ kind: 'SELLER_INTEREST' });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('kind');
  });
});
