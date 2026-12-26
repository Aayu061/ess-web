// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

/** Old staff pages must not be shown again after sign-out or to the next person in the same tab (S14 R2.4). */
vi.mock('@/components/admin/admin-panel', () => ({ AdminPanel: () => null }));

const page = { replace: vi.fn(), reload: vi.fn() };
const pageshow = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

beforeEach(() => {
  // A fresh document: nothing has been shown in it yet.
  vi.resetModules();
  page.reload.mockClear();
  vi.stubGlobal('location', page);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const layouts = async () => {
  const { default: PanelLayout } = await import('@/app/admin/(panel)/layout');
  const { default: AuthLayout } = await import('@/app/admin/(auth)/layout');
  return {
    signIn: () =>
      render(
        <AuthLayout>
          <p />
        </AuthLayout>,
      ),
    panel: () =>
      render(
        <PanelLayout>
          <p />
        </PanelLayout>,
      ),
  };
};

describe('the admin area and the browser', () => {
  it('the sign-in pages do not reload in a fresh document', async () => {
    const { signIn } = await layouts();
    signIn();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('every panel page marks the document: a restored page reloads, and reaching sign-in loads afresh', async () => {
    const { signIn, panel } = await layouts();
    const shown = panel();
    pageshow(false);
    expect(page.reload).not.toHaveBeenCalled();
    pageshow(true);
    expect(page.reload).toHaveBeenCalledTimes(1);
    shown.unmount();
    page.reload.mockClear();
    signIn();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('a seller page marks the document for the admin sign-in too', async () => {
    const { signIn } = await layouts();
    const { SellerDocument } = await import('@/components/seller/fresh-document');
    render(<SellerDocument />);
    cleanup();
    signIn();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });
});
