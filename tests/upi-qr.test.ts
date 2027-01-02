import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { upiQrPath } from '@/lib/upi-qr';

/** Paints the drawn code dot by dot and reads it back, as a phone would. */
function scan({ side, d }: { side: number; d: string }): string | null {
  const scale = 4;
  const px = new Uint8ClampedArray((side * scale) ** 2 * 4).fill(255);
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < Number(w) * scale; dx++) {
        const i = ((Number(y) * scale + dy) * side * scale + Number(x) * scale + dx) * 4;
        px[i] = px[i + 1] = px[i + 2] = 0;
      }
    }
  }
  return jsQR(px, side * scale, side * scale)?.data ?? null;
}

describe('UPI payment code', () => {
  it('reads back as the same pay link, amount and bill number included', () => {
    const link = 'upi://pay?pa=7977805245-1@okbizaxis&pn=Extreme%20Sales%20and%20Services&am=8493.64&cu=INR&tn=Invoice%20PAY-2027-1F4FE410';
    expect(scan(upiQrPath(link)!)).toBe(link);
  });

  it('a link that does not fit in a code gives none', () => {
    expect(upiQrPath(`upi://pay?pa=${'x'.repeat(4000)}`)).toBeNull();
  });
});
