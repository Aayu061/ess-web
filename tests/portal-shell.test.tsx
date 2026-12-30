// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';

let pathname = '/admin';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
// Marks what went through next/link, so the plain-link rule can be seen.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} data-next-link="" {...rest}>
      {children}
    </a>
  ),
}));

import { PortalShell } from '@/components/shell/portal-shell';
import { ADMIN_NAV } from '@/lib/admin/nav';
import { CUSTOMER_BAR, CUSTOMER_MENU } from '@/lib/shell/customer-menu';
import { adminMenu, SELLER_BAR, SELLER_MENU, type MenuGroup } from '@/lib/shell/menu';

const leaves = (groups: MenuGroup[]) => groups.flatMap((g) => g.items.flatMap((i) => i.children ?? [i]));
const labels = (groups: MenuGroup[]) => leaves(groups).map((i) => i.label);

let phone = false;
beforeEach(() => {
  pathname = '/admin';
  phone = false;
  localStorage.clear();
  document.documentElement.removeAttribute('data-menu');
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  window.matchMedia = ((query: string) => ({
    matches: phone,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function shell(props: Partial<Parameters<typeof PortalShell>[0]> = {}) {
  return render(
    <PortalShell
      area="admin"
      groups={adminMenu(['ESS_ADMIN'])}
      title="ESS office"
      person={{ name: 'Asha Patel', detail: 'ESS Admin' }}
      signOut={
        <form method="post" action="/admin/sign-out">
          <button type="submit">Sign out</button>
        </form>
      }
      {...props}
    >
      <p>Page body</p>
    </PortalShell>,
  );
}

const menu = () => screen.getByRole('navigation', { name: 'Admin' });
const side = (container: HTMLElement) => container.querySelector('aside')!;

describe('menus', () => {
  it('adminMenu for ESS_STAFF has no Services shown, Pincodes, Users and no Team group', () => {
    const groups = adminMenu(['ESS_STAFF']);
    expect(groups.map((g) => g.title)).toEqual(['Every day', 'Shop', 'Website']);
    for (const gone of ['Services shown', 'Pincodes', 'Users']) expect(labels(groups)).not.toContain(gone);
    expect(labels(groups)).toContain('Website text');
  });

  it('adminMenu for ESS_ADMIN holds every ADMIN_NAV address exactly once', () => {
    const hrefs = leaves(adminMenu(['ESS_ADMIN'])).map((i) => i.href);
    expect([...hrefs].sort()).toEqual(ADMIN_NAV.map((i) => i.href).sort());
    expect(hrefs).toHaveLength(ADMIN_NAV.length);
    expect(adminMenu(['ESS_ADMIN']).map((g) => g.title)).toEqual(['Every day', 'Shop', 'Website', 'Team']);
  });

  it('seller and customer menus and bars are as designed', () => {
    expect(SELLER_MENU.map((g) => [g.title, g.items.map((i) => i.label)])).toEqual([
      ['Your shop', ['Home', 'Enquiries', 'Products', 'Messages']],
      ['Your account', ['Activity', 'Company']],
    ]);
    expect(SELLER_BAR.map((i) => i.label)).toEqual(['Home', 'Enquiries', 'Products', 'Messages']);
    expect(CUSTOMER_MENU.map((g) => [g.title, g.items.map((i) => i.label)])).toEqual([
      ['Your home', ['Home', 'My ACs', 'Service history', 'AMC']],
      ['Payments', ['Bills']],
      ['Your details', ['Profile']],
      ['Help', ['Track a request', 'Contact ESS', 'ESS website', 'Privacy notice']],
    ]);
    expect(CUSTOMER_BAR.map((i) => [i.label, i.href])).toEqual([
      ['Home', '/account'],
      ['My ACs', '/account/acs'],
      ['Book', '/book'],
      ['Bills', '/account/billing'],
    ]);
  });
});

describe('PortalShell', () => {
  it('plainLinks renders every menu and bar link as <a>, never next/link', () => {
    pathname = '/seller';
    const { container } = shell({ area: 'seller', groups: SELLER_MENU, bar: SELLER_BAR, title: 'Seller area', plainLinks: true });
    expect(container.querySelectorAll('a[href^="/seller"]')).toHaveLength(10);
    expect(container.querySelector('[data-next-link]')).toBeNull();
  });

  it('without plainLinks the links are next/link', () => {
    const { container } = shell();
    expect(container.querySelectorAll('a[data-next-link]')).toHaveLength(ADMIN_NAV.length);
  });

  it.each([
    ['/admin', 'Overview'],
    ['/admin/products', 'All products'],
    ['/admin/products/123', 'All products'],
    ['/admin/requests/WEB-1', 'Requests'],
  ])('the longest matching address gets aria-current="page": %s', (path, label) => {
    pathname = path;
    shell();
    const current = menu().querySelectorAll('[aria-current="page"]');
    expect([...current].map((a) => a.textContent)).toEqual([label]);
  });

  it('shows a badge beside its address, in the menu and the bar', () => {
    shell({ area: 'seller', groups: SELLER_MENU, bar: SELLER_BAR, title: 'Seller area', badges: { '/seller/messages': <span>2 unread</span> } });
    expect(screen.getAllByText('2 unread')).toHaveLength(2);
  });

  it('close stores ess-menu=rail and moves focus to the open button; open does the reverse', () => {
    shell();
    const close = screen.getByRole('button', { name: 'Close menu' });
    const open = screen.getByRole('button', { name: 'Open menu' });
    fireEvent.click(close);
    expect(localStorage.getItem('ess-menu')).toBe('rail');
    expect(document.documentElement.getAttribute('data-menu')).toBe('rail');
    expect(document.activeElement).toBe(open);
    fireEvent.click(open);
    expect(localStorage.getItem('ess-menu')).toBe('open');
    expect(document.documentElement.getAttribute('data-menu')).toBeNull();
    expect(document.activeElement).toBe(close);
  });

  it('a saved closed menu comes back closed, also when the inline script did not run', () => {
    localStorage.setItem('ess-menu', 'rail');
    shell();
    expect(document.documentElement.getAttribute('data-menu')).toBe('rail');
  });

  it('closed: every link keeps its accessible name and shows it on hover and focus', () => {
    shell();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    for (const item of leaves(adminMenu(['ESS_ADMIN']))) {
      const link = within(menu()).getByRole('link', { name: item.label });
      // The label is what CSS turns into the floating name (portal-shell-css below).
      expect(link.querySelector('.p-lb')!.textContent).toBe(item.label);
    }
  });

  it('a strange stored ess-menu value leaves the menu open', () => {
    localStorage.setItem('ess-menu', 'sideways');
    shell();
    expect(document.documentElement.getAttribute('data-menu')).toBeNull();
  });

  it('choosing a page empties Find a page', () => {
    const { container } = shell();
    // jsdom cannot follow a link; only the click matters here.
    container.addEventListener('click', (e) => e.preventDefault());
    const box = screen.getByRole('searchbox', { name: 'Find a page' }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'pri' } });
    fireEvent.click(within(menu()).getByRole('link', { name: 'Prices' }));
    expect(box.value).toBe('');
  });

  it('Products stays open while one of its pages is the current one', () => {
    pathname = '/admin/prices';
    shell();
    const fold = within(menu()).getByRole('button', { name: 'Products' });
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
  });

  it('Products says it is disabled only while a click would change nothing', () => {
    pathname = '/admin';
    shell();
    const fold = () => within(menu()).getByRole('button', { name: 'Products' });
    expect(fold().hasAttribute('aria-disabled')).toBe(false);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a page' }), { target: { value: 'prod' } });
    expect(fold().getAttribute('aria-disabled')).toBe('true');
    cleanup();
    pathname = leaves(adminMenu(['ESS_ADMIN'])).find((i) => i.href.includes('/listings'))!.href;
    shell();
    expect(fold().getAttribute('aria-disabled')).toBe('true');
  });

  it('a click on Products while searching does not shut it for later', () => {
    shell();
    const box = screen.getByRole('searchbox', { name: 'Find a page' });
    fireEvent.change(box, { target: { value: 'pri' } });
    fireEvent.click(within(menu()).getByRole('button', { name: 'Products' }));
    fireEvent.change(box, { target: { value: '' } });
    expect(within(menu()).getByRole('button', { name: 'Products' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('without checkVisibility (older Safari) the drawer Tab trap still skips what is not shown', () => {
    phone = true;
    const { container } = shell();
    // jsdom has no checkVisibility and no layout: everything "has a box" except the closed menu's two buttons.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
      return (this.matches('.p-edge, .p-find-rail') ? [] : [{}]) as unknown as DOMRectList;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show menu' }));
    const close = screen.getByRole('button', { name: 'Close menu' });
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    // Not the Sign out inside the shut profile menu: the profile button itself.
    expect(document.activeElement).toBe(side(container).querySelector('summary'));
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
  });

  it('Find a page in the closed menu opens it and puts the cursor in the box', () => {
    shell();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find a page' }));
    expect(document.documentElement.getAttribute('data-menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Find a page' }));
  });

  it('Products opens and closes its pages', () => {
    shell();
    const fold = within(menu()).getByRole('button', { name: 'Products' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('false');
  });

  it('blocked storage: the menu shows open and the buttons still work', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    shell();
    expect(document.documentElement.getAttribute('data-menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(document.documentElement.getAttribute('data-menu')).toBe('rail');
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(document.documentElement.getAttribute('data-menu')).toBeNull();
  });

  it('Find a page: "pri" leaves the two price pages; "zzz" shows "No page with that name"', () => {
    shell();
    const box = screen.getByRole('searchbox', { name: 'Find a page' });
    fireEvent.change(box, { target: { value: 'pri' } });
    expect(within(menu()).getAllByRole('link').map((a) => a.textContent)).toEqual(['Price calculator', 'Prices']);
    expect(screen.queryByText('No page with that name')).toBeNull();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(within(menu()).queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('No page with that name')).toBeTruthy();
  });

  it('phone drawer: closed links are not focusable; opening traps focus; Escape closes and returns focus', () => {
    phone = true;
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    const { container } = shell();
    expect(side(container).hasAttribute('inert')).toBe(true);
    const burger = screen.getByRole('button', { name: 'Show menu' });
    fireEvent.click(burger);
    expect(side(container).hasAttribute('inert')).toBe(false);
    expect(container.querySelector('main')!.closest('[inert]')).not.toBeNull();
    const close = screen.getByRole('button', { name: 'Close menu' });
    expect(document.activeElement).toBe(close);
    // Shift+Tab from the first item goes to the last, and Tab from the last back to the first.
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    const last = document.activeElement as HTMLElement;
    expect(last).not.toBe(close);
    expect(side(container).contains(last)).toBe(true);
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Escape' });
    expect(side(container).hasAttribute('inert')).toBe(true);
    expect(container.querySelector('main')!.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(burger);
  });

  it('More in the bottom bar opens the drawer; choosing a page closes it', () => {
    phone = true;
    pathname = '/account';
    const { container } = shell({ area: 'customer', groups: CUSTOMER_MENU, bar: CUSTOMER_BAR, title: 'Your account' });
    // jsdom cannot follow a link; only the click matters here.
    container.addEventListener('click', (e) => e.preventDefault());
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.click(more);
    expect(side(container).hasAttribute('inert')).toBe(false);
    act(() => {
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Your account' })).getByRole('link', { name: 'Bills' }));
    });
    expect(side(container).hasAttribute('inert')).toBe(true);
  });

  it('has no bottom bar without one, and the profile menu holds Colours and Sign out', () => {
    const { container } = shell();
    expect(screen.queryByRole('navigation', { name: 'Quick links' })).toBeNull();
    const profile = container.querySelector('details')!;
    expect(within(profile).getByText('Asha Patel')).toBeTruthy();
    expect(within(profile).getByText('Colours')).toBeTruthy();
    expect(within(profile).getByText('Sign out').closest('form')!.getAttribute('method')).toBe('post');
  });

  it('browser storage holds only ess-menu, ess-palette and ess-theme: no name, no address', () => {
    pathname = '/account';
    shell({ area: 'customer', groups: CUSTOMER_MENU, bar: CUSTOMER_BAR, title: 'Your account', person: { name: 'Asha Patel', detail: 'Andheri West' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Colours', hidden: true }));
    fireEvent.click(screen.getByRole('radio', { name: 'Lilac', hidden: true }));
    fireEvent.click(screen.getByRole('radio', { name: 'Night', hidden: true }));
    const stored = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]));
    expect(stored).toEqual({ 'ess-menu': 'open', 'ess-palette': 'lilac', 'ess-theme': 'dark' });
  });
});

describe('portal-shell-css', () => {
  const css = readFileSync('src/app/portal.css', 'utf8').replace(/\r/g, '');

  it('hides the closed-menu Find button with a rule that beats the row style', () => {
    // `.portal .p-item { display: flex }` comes later, so one class more is needed or both "Find a page" rows show.
    expect(css).toMatch(/\.portal \.p-side \.p-find-rail \{\s*display: none;/);
  });

  interface Env {
    width: number;
    reduced?: boolean;
    print?: boolean;
  }

  /** Every style rule of portal.css with the @media conditions around it, in file order. */
  function styleRules(source: string, media: string[] = []): { selectors: string[]; body: string; media: string[] }[] {
    const rules: ReturnType<typeof styleRules> = [];
    let at = 0;
    for (let open = source.indexOf('{'); open !== -1; open = source.indexOf('{', at)) {
      let end = open + 1;
      for (let depth = 1; depth > 0; end++) depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
      const head = source.slice(at, open).replace(/^[^{}]*;/, '').trim();
      const body = source.slice(open + 1, end - 1);
      if (head.startsWith('@media')) rules.push(...styleRules(body, [...media, head.slice(6).trim()]));
      else if (head.startsWith('@layer')) rules.push(...styleRules(body, media));
      else rules.push({ selectors: head.split(',').map((x) => x.trim()), body, media });
      at = end;
    }
    return rules;
  }

  const holds = (query: string, env: Env) =>
    query.split(' and ').every((part) => {
      if (part === 'screen') return !env.print;
      if (part === 'print') return !!env.print;
      if (part === '(prefers-reduced-transparency: reduce)') return !!env.reduced;
      const width = part.match(/^\((min|max)-width: (\d+)px\)$/);
      if (!width) return false;
      return width[1] === 'min' ? env.width >= Number(width[2]) : env.width <= Number(width[2]);
    });

  /** The `background` the cascade gives an element: the strongest matching selector, the later one on a tie. */
  function fill(element: Element, env: Env) {
    let best = { strength: -1, value: '' };
    for (const rule of styleRules(css.replace(/\/\*[\s\S]*?\*\//g, ''))) {
      const value = rule.body.match(/(?:^|[;\s])background:\s*([^;]+);/)?.[1];
      if (!value || !rule.media.every((q) => holds(q, env))) continue;
      for (const selector of rule.selectors) {
        if (selector.includes('::') || !element.matches(selector)) continue;
        const strength = selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g)!.length;
        if (strength >= best.strength) best = { strength, value: value.replace(/\s+/g, ' ').trim() };
      }
    }
    return best.value;
  }

  const SOLID = 'var(--card-solid)';
  const PHOTO = 'color-mix(in srgb, var(--card-solid) 90%, transparent)';
  /** On a phone a little less see-through: blue links over a dark part of the photo stay at 4.5:1. */
  const PHOTO_PHONE = 'color-mix(in srgb, var(--card-solid) 92%, transparent)';

  it.each([
    ['computer', { width: 1280 }, 'sky', PHOTO, PHOTO],
    ['computer, navy', { width: 1280 }, 'navy', PHOTO, 'var(--menu-solid)'],
    ['computer, less transparency', { width: 1280, reduced: true }, 'sky', SOLID, SOLID],
    ['computer, less transparency, navy', { width: 1280, reduced: true }, 'navy', SOLID, '#161c52'],
    ['phone', { width: 360 }, 'sky', PHOTO_PHONE, 'var(--menu-solid)'],
    ['phone, less transparency', { width: 360, reduced: true }, 'sky', SOLID, SOLID],
    ['phone, less transparency, navy', { width: 360, reduced: true }, 'navy', SOLID, '#161c52'],
  ] as const)('on a photo page, %s: card and menu fills', (_name, env, palette, card, menuFill) => {
    document.documentElement.setAttribute('data-palette', palette);
    document.body.innerHTML = '<div class="portal" data-photo="true"><div class="p-card"></div><div class="p-menu"></div></div>';
    expect([fill(document.querySelector('.p-card')!, env), fill(document.querySelector('.p-menu')!, env)]).toEqual([card, menuFill]);
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-palette');
  });

  it('prints the cards of a photo page white, also with less transparency', () => {
    document.body.innerHTML = '<div class="portal" data-photo="true"><div class="p-card"></div></div>';
    for (const reduced of [false, true]) expect(fill(document.querySelector('.p-card')!, { width: 794, print: true, reduced })).toBe('#ffffff');
    document.body.innerHTML = '';
  });

  it('the floating profile name is hidden while the profile menu is open, and its second line can be read', () => {
    expect(css).toMatch(/\.p-who\[open\] summary\.p-item > \.p-lb \{\s*opacity: 0;/);
    expect(css).toMatch(/\.p-item:hover > \.p-lb small,[^{]*\.p-item:focus-visible > \.p-lb small \{\s*color: inherit;/);
  });

  it('floats the names of the closed menu on hover and on keyboard focus, on computers only', () => {
    const computers = css.slice(css.indexOf('@media (min-width: 761px)'), css.indexOf('@media (max-width: 760px) {\n    .portal.p-shell'));
    expect(computers).toContain(':root[data-menu="rail"] .portal .p-side .p-item:hover > .p-lb');
    expect(computers).toContain(':root[data-menu="rail"] .portal .p-side .p-item:focus-visible > .p-lb');
  });
});
