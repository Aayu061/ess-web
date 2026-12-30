// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/* Owner, 30 Dec 2026: the seller privacy notice stays hidden until its text is approved. */
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/lib/data', () => ({ FALLBACK_HERO: {}, FALLBACK_IDENTITY: {}, getSiteBasics: vi.fn() }));

import Privacy from '@/app/seller/(auth)/privacy/page';
import { SellerLoginForm } from '@/components/seller/seller-forms';
import { SELLER_PRIVACY_PUBLISHED } from '@/lib/seller/privacy-published';

afterEach(cleanup);

it('is not published: the page is not found and sign-in has no link to it', async () => {
  expect(SELLER_PRIVACY_PUBLISHED).toBe(false);
  await expect(Privacy()).rejects.toThrow('not found');
  render(<SellerLoginForm configured next={null} expired={false} notice={null} />);
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /privacy/i })).toBeNull();
});
