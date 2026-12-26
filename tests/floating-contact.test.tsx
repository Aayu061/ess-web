// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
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
  vi.useRealTimers();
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

  it('on a page with its own buttons, waits until its own button row ([data-page-cta]) scrolls away', async () => {
    pathname = '/';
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
    pathname = '/';
    document.body.innerHTML = '<div data-page-cta id="row"></div>';
    await renderContact();
    fire([{ target: document.getElementById('row'), isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(computer()).toBe('waiting');
  });

  it('steps aside again while a later button group of the page is on screen ("Need an AC now?")', async () => {
    pathname = '/';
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
    pathname = '/';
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
    // Widths follow the words (equal spare space each side), so "WhatsApp" does not touch its button's edge.
    for (const l of links) expect(l.className).toContain('flex-auto');
    for (const l of links) expect(l.className).toContain('min-h-12');
    // The old round buttons are for computers only now.
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(screen.getByRole('link', { name: 'Chat with us on WhatsApp' }).parentElement!.className).toContain('md:flex');
  });

  it('is not drawn over the open phone menu', async () => {
    pathname = '/services';
    document.body.innerHTML = '';
    await renderContact();
    // Tailwind: display none while the header's menu (#page-menu) is in the page.
    expect(bar()!.className).toContain('[body:has(#page-menu)_&]:hidden');
  });

  it('leaves matching space at the page bottom', async () => {
    pathname = '/services';
    document.body.innerHTML = '';
    const { container } = await renderContact();
    const space = container.querySelector('[data-phone-bar-space]')!;
    // The same height as the bar. No safe-area sums: without viewport-fit=cover the inset is always 0 and the
    // browser itself keeps the page above the home indicator.
    expect(space.className).toContain('h-16');
    expect(space.className).toContain('md:hidden');
    expect(bar()!.className).toContain('h-16');
    expect(space.className + bar()!.className).not.toContain('safe-area');
  });

  it.each(['/book', '/track'])('%s has no bar and no empty space', async (path) => {
    pathname = path;
    document.body.innerHTML = '';
    const { container } = await renderContact();
    expect(bar()).toBeNull();
    expect(container.querySelector('[data-phone-bar-space]')).toBeNull();
  });

  it('on /shop (the model list, no contact buttons on the first screen) both are there at once', async () => {
    pathname = '/shop';
    document.body.innerHTML = '<section data-page-cta></section>';
    await renderContact();
    expect(bar()).not.toBeNull();
    expect(computer()).toBe('shown');
  });

  it.each(['/'])('%s: waits for the first screen\'s own buttons to scroll away, keeping the space', async (path) => {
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
    pathname = '/';
    document.body.innerHTML = '<div data-page-cta id="first"></div><section data-page-cta id="later"></section><footer></footer>';
    await renderContact();
    fire([{ target: document.getElementById('first'), isIntersecting: false, boundingClientRect: { top: -300 } }]);
    fire([{ target: document.getElementById('later'), isIntersecting: true, boundingClientRect: { top: 300 } }]);
    fire([{ target: document.querySelector('footer'), isIntersecting: true, boundingClientRect: { top: 500 } }]);
    expect(bar()).not.toBeNull();
  });

  const form = () => {
    const el = document.createElement('div');
    el.innerHTML = '<input id="name"><textarea id="msg"></textarea><input type="checkbox" id="ok"><button id="send">Send</button>';
    document.body.append(el);
    return (id: string) => document.getElementById(id)!;
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  async function onContact() {
    pathname = '/contact';
    document.body.innerHTML = '';
    await renderContact();
    vi.useFakeTimers();
    return form();
  }

  it('gets out of the way while the keyboard is up, and comes back', async () => {
    const el = await onContact();
    for (const id of ['name', 'msg']) {
      act(() => el(id).focus());
      expect(bar()).toBeNull();
      act(() => el(id).blur());
      wait(400);
      expect(bar()).not.toBeNull();
    }
    act(() => el('ok').focus());
    expect(bar()).not.toBeNull();
  });

  // The finger is still down when the field loses focus: a bar that comes back at once takes the tap meant for a
  // form button low on the screen.
  it('does not come back before the tap that closed the keyboard is over', async () => {
    const el = await onContact();
    act(() => el('msg').focus());
    act(() => el('msg').blur());
    expect(bar()).toBeNull();
    wait(350);
    expect(bar()).toBeNull();
    wait(50);
    expect(bar()).not.toBeNull();
  });

  it('a button taking the focus does not bring it back early, nor keep it away', async () => {
    const el = await onContact();
    act(() => el('msg').focus());
    act(() => el('send').focus());
    expect(bar()).toBeNull();
    wait(400);
    expect(bar()).not.toBeNull();
  });

  it('stays away when the focus goes on to the next field', async () => {
    const el = await onContact();
    act(() => el('name').focus());
    act(() => el('name').blur());
    wait(200);
    act(() => el('msg').focus());
    wait(1000);
    expect(bar()).toBeNull();
  });

  it('leaves no timer behind', async () => {
    const el = await onContact();
    act(() => el('msg').focus());
    const set = vi.spyOn(globalThis, 'setTimeout');
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    act(() => el('msg').blur());
    const back = set.mock.results[set.mock.calls.findIndex((c) => c[1] === 400)].value;
    clear.mockClear();
    cleanup();
    expect(clear).toHaveBeenCalledWith(back);
    set.mockRestore();
    clear.mockRestore();
  });

  it('keeps a focused button clear of the bar when the page scrolls to it', () => {
    const css = readFileSync('src/app/globals.css', 'utf8').replace(/\r\n/g, '\n');
    expect(css).toMatch(/html:has\(\[data-phone-bar-space\]\) \{\n\s+scroll-padding-bottom: 5rem;/);
  });
});
