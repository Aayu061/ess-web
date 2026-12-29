import { describe, expect, it, vi } from 'vitest';

// S14 R1 Task 8: the sitemap lists exactly the products the API returns (sellable ones), when the shop is open.
vi.mock('@/lib/shop-mode', () => ({ SHOP_OPEN: true, SELL_PAGE_OPEN: false }));
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ SITE_URL: 'https://x.test' }) }));
vi.mock('@/lib/data', () => ({
  getCatalog: async () => ({ services: [] }),
  getProducts: async () => [{ id: 'ess-1' }, { id: 'out 2' }],
}));

describe('sitemap', () => {
  it('lists each product the API returns, once, with its encoded id', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain('https://x.test/shop/ess-1');
    expect(urls).toContain('https://x.test/shop/out%202');
    expect(urls.filter((u) => u.includes('/shop/'))).toHaveLength(2);
  });
});
