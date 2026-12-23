// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

/**
 * Customer details must not stay in the browser's memory of this document. This file has its own module state: nothing
 * has been shown when it starts.
 */
vi.mock('@/app/seller/actions/enquiries', () => ({ sendSellerPrice: vi.fn(), closeSellerEnquiry: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import { SellerEnquiryList } from '@/components/seller/enquiry-card';
import SellerAuthLayout from '@/app/seller/(auth)/layout';

const page = { replace: vi.fn(), reload: vi.fn() };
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
