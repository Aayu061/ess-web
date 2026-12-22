// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoThumb } from '@/components/admin/photo-thumb';
import { PhotoImage } from '@/components/shop/photo-image';

const URL1 = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos/2026-12-23/11111111-2222-4333-8444-555555555555.png';
const asked: Array<{ src: string; onerror: (() => void) | null }> = [];

/** What Chrome reports for a lazy picture that is in memory but not drawn yet, and for one that failed early. */
beforeEach(() => {
  asked.length = 0;
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(0);
  Object.defineProperty(HTMLImageElement.prototype, 'currentSrc', { configurable: true, get: () => URL1 });
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      onerror: (() => void) | null = null;
      constructor() {
        asked.push(this);
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (HTMLImageElement.prototype as { currentSrc?: string }).currentSrc;
});

describe.each([
  ['shop picture', () => render(<PhotoImage src={URL1} alt="AC" width={10} height={10} unoptimized fallback={<p>Photo not available</p>} />)],
  ['listing picture', () => render(<PhotoThumb value={URL1} alt="AC" />)],
])('%s: "complete with no width"', (_name, show) => {
  it('is not taken as broken on its own; only a real error is', () => {
    show();
    expect(screen.queryByText('Photo not available')).toBeNull();
    expect(asked.map((a) => a.src)).toEqual([URL1]);
    act(() => asked[0].onerror!());
    expect(screen.getByText('Photo not available')).toBeTruthy();
  });

  it('an answer after the picture is gone does nothing', () => {
    show().unmount();
    expect(asked[0].onerror).toBeNull();
  });
});
