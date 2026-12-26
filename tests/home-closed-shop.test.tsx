// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

// A new AC is asked for through the contact form while the marketplace is closed: it cannot go in the same request as
// a service or an AMC plan (owner, 27 Dec 2026).

afterEach(() => {
  cleanup();
  vi.doUnmock('@/lib/shop-mode');
  vi.resetModules();
});

async function renderWhy(open: boolean) {
  vi.resetModules();
  vi.doMock('@/lib/shop-mode', async (orig) => ({ ...(await orig<typeof import('@/lib/shop-mode')>()), SHOP_OPEN: open }));
  const { WhyEss } = await import('@/components/home/why-ess');
  render(<WhyEss warrantyDays={45} />);
}

describe('"One request for everything"', () => {
  it('shop closed: a service and an AMC plan only', async () => {
    await renderWhy(false);
    expect(screen.getByText('A service and an AMC plan can go in the same request.')).toBeTruthy();
    expect(screen.queryByText(/new AC can go/)).toBeNull();
  });

  it('shop open: as before', async () => {
    await renderWhy(true);
    expect(screen.getByText('A service, an AMC plan and a new AC can go in the same request.')).toBeTruthy();
  });
});
