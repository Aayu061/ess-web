// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';

const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined) }),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/account/acs' }));
vi.mock('@/app/account/actions', () => ({ signOut: vi.fn(), requestCode: vi.fn(), signIn: vi.fn() }));

import { AccountShell } from '@/components/account/portal-ui';
import { SignInForm } from '@/components/account/sign-in-form';
import { ACCOUNT_COOKIE } from '@/lib/account';
import nextConfig from '../next.config';

beforeEach(() => {
  jar.clear();
  window.matchMedia = (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const crumbs = [{ href: '/account/acs', label: 'My ACs' }];

describe('account frame', () => {
  it('signed in: the customer menu, one <main>, the room photo, a heading and crumbs', async () => {
    jar.set(ACCOUNT_COOKIE, 'a'.repeat(43));
    const { container } = render(await AccountShell({ title: 'My ACs', crumbs, children: <p>content</p> }));
    const nav = screen.getByRole('navigation', { name: 'Your account' });
    expect(within(nav).getByRole('link', { name: 'My ACs' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/account');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('.portal[data-photo]')).toBeTruthy();
    // Lazy, both: the photo that is not shown is never downloaded.
    expect([...container.querySelectorAll('.p-photo img')].map((i) => i.getAttribute('loading'))).toEqual(['lazy', 'lazy']);
    expect(screen.getByRole('heading', { level: 1, name: 'My ACs' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('signed out: the sign-in form has the new look, one <main>, no account menu', async () => {
    const { container } = render(await AccountShell({ title: 'Your account', crumbs: [], children: <SignInForm /> }));
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('.portal[data-photo]')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Your account' })).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Menu' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sign in to your account' }).closest('.p-card')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Email me a code' }).className).toContain('p-btn');
    expect(screen.getByRole('link', { name: /Extreme Sales/ }).getAttribute('href')).toBe('/');
  });

  it('next.config still sends no-store for /account and /account/:path*', async () => {
    const rules = await nextConfig.headers!();
    for (const source of ['/account', '/account/:path*']) {
      const rule = rules.find((r) => r.source === source);
      expect(rule?.headers).toContainEqual({ key: 'Cache-Control', value: 'private, no-store, max-age=0' });
    }
  });
});
