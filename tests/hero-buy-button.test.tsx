// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

// B4: while the AC shop is closed the hero's second button asks about a new AC (the enquiry way that works today);
// when it opens it is "Buy an AC" again.

vi.mock('@/components/home/hero/hero-photos', () => ({ HeroPhotos: () => null }));
vi.mock('@/components/home/hero/hero-scene', () => ({ HeroScene: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

afterEach(() => {
  vi.doUnmock('@/lib/shop-mode');
  vi.resetModules();
});

async function heroLinks(open: boolean) {
  vi.doMock('@/lib/shop-mode', async (orig) => ({ ...(await orig<typeof import('@/lib/shop-mode')>()), SHOP_OPEN: open }));
  const { Hero } = await import('@/components/home/hero/hero');
  const { FALLBACK_HERO, FALLBACK_IDENTITY } = await vi.importActual<typeof import('@/lib/data')>('@/lib/data');
  const box = document.createElement('div');
  box.innerHTML = renderToString(<Hero hero={FALLBACK_HERO} identity={FALLBACK_IDENTITY} services={[]} card={{ kind: 'note', title: 'Plan the year' } as never} />);
  return [...box.querySelectorAll('#hero-copy a')].map((a) => [a.textContent, a.getAttribute('href')]);
}

describe('the hero buttons', () => {
  it('shop closed: "Ask about a new AC" goes straight to the enquiry message', async () => {
    expect(await heroLinks(false)).toEqual([
      ['Book a service', '/book'],
      ['Ask about a new AC', '/contact?topic=new-ac'],
    ]);
  });

  it('shop open: "Buy an AC" goes to the shop, as before', async () => {
    expect(await heroLinks(true)).toEqual([
      ['Book a service', '/book'],
      ['Buy an AC', '/shop'],
    ]);
  });
});
