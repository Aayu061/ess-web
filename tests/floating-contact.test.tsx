// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';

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

const bar = () => screen.queryByTestId('phone-bar');
const fire = (entries: unknown[]) => act(() => (ioCallback as unknown as (e: unknown[]) => void)?.(entries));
/** The round WhatsApp/Call pair (computers): 'waiting' = only where the margin holds it, 'shown' = from 768 px. */
const computer = () => {
  const c = screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!.className;
  return c.includes('min-[1360px]:flex') ? 'waiting' : c.includes('md:flex') ? 'shown' : 'other';
};

describe('FloatingContact: computer buttons', () => {
  it('opens WhatsApp and the phone dialler', async () => {
    await renderContact();
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/917977805245/);
    expect(screen.getByRole('link', { name: 'Call us on +91 7977805245' }).getAttribute('href')).toBe('tel:+917977805245');
  });

  it('keeps WhatsApp and Call off the hero below 1360 px (shown at once where the margin holds them)', async () => {
    await renderContact();
    const hero = document.getElementById('hero-book');
    fire([{ target: hero, isIntersecting: true, boundingClientRect: { top: 300 } }]);
    expect(computer()).toBe('waiting');
    fire([{ target: hero, isIntersecting: false, boundingClientRect: { top: -100 } }]);
    expect(computer()).toBe('shown');
  });

  it('on the coming-soon /shop, waits until its own button row ([data-page-cta]) scrolls away', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="row"></div>';
    await renderContact();
    const row = document.getElementById('row');
    expect(computer()).toBe('waiting');
    fire([{ target: row, isIntersecting: true, boundingClientRect: { top: 400 } }]);
    expect(computer()).toBe('waiting');
    fire([{ target: row, isIntersecting: false, boundingClientRect: { top: -200 } }]);
    expect(computer()).toBe('shown');
  });

  it('keeps waiting while the button row is still below the screen (short screens)', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="row"></div>';
    await renderContact();
    fire([{ target: document.getElementById('row'), isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(computer()).toBe('waiting');
  });

  it('steps aside again while a later button group of the page is on screen ("Need an AC now?")', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="hero-row"></div><section data-page-cta id="now-box"></section>';
    await renderContact();
    const hero = document.getElementById('hero-row');
    const box = document.getElementById('now-box');
    fire([{ target: hero, isIntersecting: false, boundingClientRect: { top: -300 } }, { target: box, isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(computer()).toBe('shown');
    fire([{ target: box, isIntersecting: true, boundingClientRect: { top: 300 } }]);
    expect(computer()).toBe('waiting');
    fire([{ target: box, isIntersecting: false, boundingClientRect: { top: -400 } }]);
    expect(computer()).toBe('shown');
  });

  it('steps aside while the site footer is on screen, so its links are never under the round buttons', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="hero-row"></div><footer><a href="/legal/terms">Terms</a></footer>';
    await renderContact();
    const hero = document.getElementById('hero-row');
    const footer = document.querySelector('footer');
    fire([{ target: hero, isIntersecting: false, boundingClientRect: { top: -300 } }, { target: footer, isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(computer()).toBe('shown');
    fire([{ target: footer, isIntersecting: true, boundingClientRect: { top: 500 } }]);
    expect(computer()).toBe('waiting');
  });

  it('never shows the phone bar on the booking page', async () => {
    pathname = '/book';
    document.body.innerHTML = '';
    await renderContact();
    expect(bar()).toBeNull();
  });
});

describe('FloatingContact on phones: one bottom bar', () => {

  it('has Book, WhatsApp and Call, each at least 44 px high, only below 768 px', async () => {
    pathname = '/services';
    document.body.innerHTML = '';
    await renderContact();
    const nav = screen.getByRole('navigation', { name: 'Book or contact us' });
    expect(nav.className).toContain('md:hidden');
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Book', 'WhatsApp', 'Call']);
    expect(links[0].getAttribute('href')).toBe('/book');
    expect(links[1].getAttribute('href')).toMatch(/^https:\/\/wa\.me\/917977805245/);
    expect(links[2].getAttribute('href')).toBe('tel:+917977805245');
    for (const l of links) expect(l.className).toContain('min-h-12');
    // The old round buttons are for computers only now.
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!.className).toContain('md:flex');
  });

  it('leaves matching space at the page bottom, with the safe area', async () => {
    pathname = '/services';
    document.body.innerHTML = '';
    const { container } = await renderContact();
    const space = container.querySelector('[data-phone-bar-space]')!;
    expect(space.className).toContain('safe-area-inset-bottom');
    expect(space.className).toContain('md:hidden');
    expect(bar()!.className).toContain('safe-area-inset-bottom');
  });

  it.each(['/book', '/track'])('%s has no bar and no empty space', async (path) => {
    pathname = path;
    document.body.innerHTML = '';
    const { container } = await renderContact();
    expect(bar()).toBeNull();
    expect(container.querySelector('[data-phone-bar-space]')).toBeNull();
  });

  it.each(['/', '/shop'])('%s: waits for the first screen\'s own buttons to scroll away, keeping the space', async (path) => {
    pathname = path;
    document.body.innerHTML = '<div data-page-cta id="first"></div>';
    const { container } = await renderContact();
    const first = document.getElementById('first');
    expect(bar()).toBeNull();
    expect(container.querySelector('[data-phone-bar-space]')).not.toBeNull();
    fire([{ target: first, isIntersecting: true, boundingClientRect: { top: 300 } }]);
    expect(bar()).toBeNull();
    fire([{ target: first, isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(bar()).toBeNull();
    fire([{ target: first, isIntersecting: false, boundingClientRect: { top: -200 } }]);
    expect(bar()).not.toBeNull();
  });

  it('stays while later button groups and the footer are on screen (the space keeps them reachable)', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<div data-page-cta id="first"></div><section data-page-cta id="later"></section><footer></footer>';
    await renderContact();
    fire([{ target: document.getElementById('first'), isIntersecting: false, boundingClientRect: { top: -300 } }]);
    fire([{ target: document.getElementById('later'), isIntersecting: true, boundingClientRect: { top: 300 } }]);
    fire([{ target: document.querySelector('footer'), isIntersecting: true, boundingClientRect: { top: 500 } }]);
    expect(bar()).not.toBeNull();
  });

  it('gets out of the way while the keyboard is up, and comes back', async () => {
    pathname = '/contact';
    document.body.innerHTML = '';
    await renderContact();
    const form = document.createElement('div');
    form.innerHTML = '<input id="name"><textarea id="msg"></textarea><input type="checkbox" id="ok">';
    document.body.append(form);
    for (const id of ['name', 'msg']) {
      act(() => document.getElementById(id)!.focus());
      expect(bar()).toBeNull();
      act(() => document.getElementById(id)!.blur());
      expect(bar()).not.toBeNull();
    }
    act(() => document.getElementById('ok')!.focus());
    expect(bar()).not.toBeNull();
  });
});
