// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

type IoCallback = (entries: Array<{ isIntersecting: boolean }>) => void;
let ioCallback: IoCallback | null = null;

beforeEach(() => {
  ioCallback = null;
  pathname = '/';
  document.body.innerHTML = '<a id="hero-book" href="/book">Book a service</a>';
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IoCallback) {
        // Next's <Link> also observes (for prefetching); keep the first observer, ours.
        ioCallback ??= cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderContact() {
  const { FloatingContact } = await import('@/components/site/floating-contact');
  return render(<FloatingContact phone="+91 7977805245" whatsapp="+91 7977805245" />);
}

describe('FloatingContact', () => {
  it('opens WhatsApp and the phone dialler', async () => {
    await renderContact();
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/917977805245/);
    expect(screen.getByRole('link', { name: 'Call us on +91 7977805245' }).getAttribute('href')).toBe('tel:+917977805245');
  });

  it('shows the phone Book pill only after the hero Book button scrolls away', async () => {
    await renderContact();
    act(() => ioCallback?.([{ isIntersecting: true }]));
    expect(screen.queryByTestId('floating-book')).toBeNull();
    act(() => ioCallback?.([{ isIntersecting: false }]));
    expect(screen.getByTestId('floating-book').getAttribute('href')).toBe('/book');
  });

  it('keeps WhatsApp and Call off the hero below 1360 px (shown at once where the margin holds them)', async () => {
    await renderContact();
    const stack = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!;
    act(() => ioCallback?.([{ isIntersecting: true }]));
    expect(stack.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(stack.className).toContain('min-[1360px]:flex');
    expect(stack.className).not.toContain('md:flex');
    act(() => ioCallback?.([{ isIntersecting: false }]));
    expect(stack.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('on the coming-soon /shop, waits until its own button row ([data-page-cta]) scrolls away', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta><a href="/contact?topic=new-ac">Ask us about a new AC</a></div>';
    await renderContact();
    const stack = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!;
    // Before the observer reports, and while the row is on screen: nothing floats over the first screen.
    expect(screen.queryByTestId('floating-book')).toBeNull();
    expect(stack.className).toMatch(/(^|\s)hidden(\s|$)/);
    act(() => ioCallback?.([{ isIntersecting: true }]));
    expect(screen.queryByTestId('floating-book')).toBeNull();
    expect(stack.className).toMatch(/(^|\s)hidden(\s|$)/);
    act(() => ioCallback?.([{ isIntersecting: false }]));
    expect(screen.getByTestId('floating-book').getAttribute('href')).toBe('/book');
    expect(stack.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('keeps waiting while the button row is still below the screen (short phones), shows once it is above', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta><a href="/contact?topic=new-ac">Ask us about a new AC</a></div>';
    await renderContact();
    const row = document.querySelector('[data-page-cta]');
    const below = { target: row, isIntersecting: false, boundingClientRect: { top: 900 } };
    const above = { target: row, isIntersecting: false, boundingClientRect: { top: -200 } };
    act(() => (ioCallback as unknown as (e: unknown[]) => void)?.([below]));
    expect(screen.queryByTestId('floating-book')).toBeNull();
    act(() => (ioCallback as unknown as (e: unknown[]) => void)?.([above]));
    expect(screen.getByTestId('floating-book')).toBeTruthy();
  });

  it('steps aside again while a later button group of the page is on screen ("Need an AC now?")', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="hero-row"></div><section data-page-cta id="now-box"></section>';
    await renderContact();
    const hero = document.getElementById('hero-row');
    const box = document.getElementById('now-box');
    const fire = (entries: unknown[]) => act(() => (ioCallback as unknown as (e: unknown[]) => void)?.(entries));
    // Hero row scrolled past, box not yet on screen: the floating buttons show.
    fire([{ target: hero, isIntersecting: false, boundingClientRect: { top: -300 } }, { target: box, isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(screen.getByTestId('floating-book')).toBeTruthy();
    // The box comes on screen: they step aside, so they never sit on its Call / WhatsApp / message buttons.
    fire([{ target: box, isIntersecting: true, boundingClientRect: { top: 300 } }]);
    expect(screen.queryByTestId('floating-book')).toBeNull();
    // The box scrolls away: they come back.
    fire([{ target: box, isIntersecting: false, boundingClientRect: { top: -400 } }]);
    expect(screen.getByTestId('floating-book')).toBeTruthy();
  });

  it('steps aside while the site footer is on screen, so its links are never under the floating buttons', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="hero-row"></div><footer><a href="/legal/terms">Terms</a></footer>';
    await renderContact();
    const hero = document.getElementById('hero-row');
    const footer = document.querySelector('footer');
    const fire = (entries: unknown[]) => act(() => (ioCallback as unknown as (e: unknown[]) => void)?.(entries));
    fire([{ target: hero, isIntersecting: false, boundingClientRect: { top: -300 } }, { target: footer, isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(screen.getByTestId('floating-book')).toBeTruthy();
    fire([{ target: footer, isIntersecting: true, boundingClientRect: { top: 500 } }]);
    expect(screen.queryByTestId('floating-book')).toBeNull();
    const stack = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!;
    expect(stack.className).toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('on phones, steps aside while the "What\'s coming" cards ([data-float-aside]) are on screen; desktop unchanged', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="hero-row"></div><section data-float-aside id="cards"></section>';
    await renderContact();
    const hero = document.getElementById('hero-row');
    const cards = document.getElementById('cards');
    const stack = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!;
    const fire = (entries: unknown[]) => act(() => (ioCallback as unknown as (e: unknown[]) => void)?.(entries));
    // Hero row scrolled past (over the AC-type tiles), cards not yet on screen: the floating buttons show.
    fire([{ target: hero, isIntersecting: false, boundingClientRect: { top: -300 } }, { target: cards, isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(screen.getByTestId('floating-book')).toBeTruthy();
    expect(stack.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    // Cards on screen: the phone Book pill and the WhatsApp/Call pair step aside below 768 px only.
    fire([{ target: cards, isIntersecting: true, boundingClientRect: { top: 200 } }]);
    expect(screen.queryByTestId('floating-book')).toBeNull();
    expect(stack.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(stack.className).toContain('md:flex');
    // Cards scrolled away: they come back.
    fire([{ target: cards, isIntersecting: false, boundingClientRect: { top: -500 } }]);
    expect(screen.getByTestId('floating-book')).toBeTruthy();
    expect(stack.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('the page\'s own buttons still win over a [data-float-aside] section (hidden up to 1360 px, not just phones)', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="hero-row"></div><section data-float-aside id="cards"></section>';
    await renderContact();
    const hero = document.getElementById('hero-row');
    const cards = document.getElementById('cards');
    const stack = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!;
    act(() => (ioCallback as unknown as (e: unknown[]) => void)?.([
      { target: hero, isIntersecting: true, boundingClientRect: { top: 400 } },
      { target: cards, isIntersecting: true, boundingClientRect: { top: 700 } },
    ]));
    expect(stack.className).toContain('min-[1360px]:flex');
    expect(stack.className).not.toContain('md:flex');
  });

  it('on a page without its own buttons (the open shop), still steps aside on phones over a [data-float-aside] area', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-float-aside id="toolbar"></div>';
    // Here the Book pill shows at first, so Next's <Link> observes too: use the observer that watches the toolbar.
    let watcher: ((e: unknown[]) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private cb: (e: unknown[]) => void) {}
        observe(el: Element) {
          if (el.id === 'toolbar') watcher = this.cb;
        }
        unobserve() {}
        disconnect() {}
      },
    );
    await renderContact();
    const toolbar = document.getElementById('toolbar');
    const stack = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!;
    const fire = (entries: unknown[]) => act(() => watcher?.(entries));
    expect(watcher).not.toBeNull();
    fire([{ target: toolbar, isIntersecting: true, boundingClientRect: { top: 450 } }]);
    expect(screen.queryByTestId('floating-book')).toBeNull();
    expect(stack.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(stack.className).toContain('md:flex');
    fire([{ target: toolbar, isIntersecting: false, boundingClientRect: { top: -200 } }]);
    expect(screen.getByTestId('floating-book')).toBeTruthy();
    expect(stack.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('other pages keep their behaviour near the footer (no footer rule)', async () => {
    pathname = '/services';
    document.body.innerHTML = '<footer><a href="/legal/terms">Terms</a></footer>';
    await renderContact();
    expect(screen.getByTestId('floating-book')).toBeTruthy();
  });

  it('shows the Book pill straight away on pages without the hero', async () => {
    pathname = '/services';
    document.body.innerHTML = '';
    await renderContact();
    expect(screen.getByTestId('floating-book')).toBeTruthy();
    // Unchanged on other pages: WhatsApp and Call show at once too.
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('never shows the Book pill on the booking page itself', async () => {
    pathname = '/book';
    document.body.innerHTML = '';
    await renderContact();
    expect(screen.queryByTestId('floating-book')).toBeNull();
  });
});
