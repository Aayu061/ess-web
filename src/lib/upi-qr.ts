import QRCode from 'qrcode';

/** White border every scanner needs around a code, in code squares. */
const QUIET = 4;

/**
 * A "upi://pay?…" link as one SVG path: sharp at any size, on screen and in a saved PDF. Same drawing as PYS's
 * UpiQrCode. Null when the link is too long for a code; the page then shows the UPI ID only.
 */
export function upiQrPath(link: string): { side: number; d: string } | null {
  try {
    const { modules } = QRCode.create(link, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (!modules.get(y, x)) continue;
        const from = x;
        while (x + 1 < modules.size && modules.get(y, x + 1)) x++;
        const w = x - from + 1;
        d += `M${from + QUIET} ${y + QUIET}h${w}v1h-${w}z`;
      }
    }
    return { side: modules.size + QUIET * 2, d };
  } catch {
    return null;
  }
}
