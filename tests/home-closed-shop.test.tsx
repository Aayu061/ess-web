// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('next/font/google', () => ({ Archivo: () => ({ variable: '' }) }));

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

/** Loads a module with the shop switch as asked. */
async function withShop(open: boolean) {
  vi.resetModules();
  vi.doMock('@/lib/shop-mode', async (orig) => ({ ...(await orig<typeof import('@/lib/shop-mode')>()), SHOP_OPEN: open, SHOP_NAV_LABEL: open ? 'Shop ACs' : 'New ACs' }));
}

describe.each([
  {
    open: false,
    step: 'A service or an AMC plan. You see the price first.',
    meta: 'Book AC servicing, gas charging, repairs and installation, compare AMC plans and ask for a price on a new AC in Mumbai, Thane and Navi Mumbai. Service and AMC prices shown with GST.',
    book: 'Send one request for AC services and AMC plans. We call you to confirm.',
    empty: 'Add a service or an AMC plan.',
    link: 'New ACs',
  },
  {
    open: true,
    step: 'A service, an AMC plan or a new AC. You see the price first.',
    meta: 'Book AC servicing, gas charging, repairs and installation, compare AMC plans and buy new ACs in Mumbai, Thane and Navi Mumbai. Prices shown with GST.',
    book: 'Send one request for AC services, AMC plans and new ACs. We call you to confirm.',
    empty: 'Add a service, an AMC plan or a new AC.',
    link: 'Shop ACs',
  },
])('public sentences with the shop open = $open', ({ open, step, meta, book, empty, link }) => {
  it('home booking step', async () => {
    await withShop(open);
    const { BookSteps } = await import('@/components/home/book-steps');
    render(<BookSteps warrantyDays={45} />);
    expect(screen.getByText(step)).toBeTruthy();
  });

  it('site and booking page descriptions', async () => {
    await withShop(open);
    expect((await import('@/app/layout')).metadata.description).toBe(meta);
    expect((await import('@/app/(site)/book/page')).metadata.description).toBe(book);
  });

  it('empty request: what can be added, and where the new ACs are', async () => {
    await withShop(open);
    const { StepItems } = await import('@/components/book/step-items');
    const none = () => {};
    render(<StepItems priced={[]} lineErrors={{}} onQty={none} onAc={none} onRemove={none} />);
    expect(screen.getByText(empty)).toBeTruthy();
    expect(screen.getByRole('link', { name: link }).getAttribute('href')).toBe('/shop');
  });

  it('request with items: the link under the list', async () => {
    await withShop(open);
    const { StepItems } = await import('@/components/book/step-items');
    const none = () => {};
    const line = { key: 'SERVICE:x', type: 'SERVICE' as const, ref: 'x', name: 'Jet wash', quantity: 1 };
    render(<StepItems priced={[{ line, status: 'unavailable' } as never]} lineErrors={{}} onQty={none} onAc={none} onRemove={none} />);
    expect(screen.getByRole('link', { name: link }).getAttribute('href')).toBe('/shop');
  });
});
