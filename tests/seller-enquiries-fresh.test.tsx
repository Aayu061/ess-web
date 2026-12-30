// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

/**
 * Customer details must not stay in the browser's memory of this document. This file has its own module state: nothing
 * has been shown when it starts.
 */
vi.mock('@/app/seller/actions/enquiries', () => ({ sendSellerPrice: vi.fn(), closeSellerEnquiry: vi.fn() }));
// The badge is an async server component with its own tests (seller-messages).
vi.mock('@/components/seller/unread-badge', () => ({ UnreadBadge: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/seller', useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import { SellerEnquiryList } from '@/components/seller/enquiry-card';
import SellerAuthLayout from '@/app/seller/(auth)/layout';

// href: next/image in the menu resolves against it
const page = { href: 'http://localhost/', replace: vi.fn(), reload: vi.fn() };
const signInPages = () =>
  render(
    <SellerAuthLayout>
      <p />
    </SellerAuthLayout>,
  );
const pageshow = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

beforeEach(() => {
  page.reload.mockClear();
  vi.stubGlobal('location', page);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('customer details and the browser', () => {
  it('the sign-in pages do not reload in a document that never showed enquiries', () => {
    signInPages();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('the sign-in pages load afresh when reached in a document that showed enquiries', () => {
    render(<SellerEnquiryList lines={[]} emptyText="None" />);
    cleanup();
    signInPages();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('an enquiries page brought back by the browser from its own memory loads afresh', () => {
    const { unmount } = render(<SellerEnquiryList lines={[]} emptyText="None" />);
    pageshow(false);
    expect(page.reload).not.toHaveBeenCalled();
    pageshow(true);
    expect(page.reload).toHaveBeenCalledTimes(1);
    unmount();
    pageshow(true);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });
});

describe('every signed-in seller page', () => {
  it('marks the document, so reaching sign-in loads afresh, and a restored page reloads', async () => {
    // A fresh document: nothing has been shown in it yet.
    vi.resetModules();
    const { default: PanelLayout } = await import('@/app/seller/(panel)/layout');
    const { default: AuthLayout } = await import('@/app/seller/(auth)/layout');
    const signIn = () =>
      render(
        <AuthLayout>
          <p />
        </AuthLayout>,
      );
    signIn();
    expect(page.reload).not.toHaveBeenCalled();
    cleanup();
    const panel = render(
      <PanelLayout>
        <p />
      </PanelLayout>,
    );
    pageshow(true);
    expect(page.reload).toHaveBeenCalledTimes(1);
    panel.unmount();
    page.reload.mockClear();
    signIn();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });
});
