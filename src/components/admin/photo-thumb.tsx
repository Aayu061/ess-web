'use client';

import { useEffect, useRef, useState } from 'react';
import { photoChoiceOf, photoSrc } from '@/lib/product-photo';

/**
 * A listing's photo as a small picture. When the file cannot be shown (deleted, or never uploaded) the words "Photo not
 * available" take its place, never a broken picture. An address that is not one of our photos is never loaded: it is
 * shown as text, so a reviewer sees exactly what was typed. `withAddress` (ESS's review) always adds the address.
 */
export function PhotoThumb({ value, alt, withAddress = false }: { value: string; alt: string; withAddress?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  const choice = photoChoiceOf(value);
  // The picture can fail before the page is interactive, when onError is not listening yet.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0 && img.currentSrc) setFailed(value);
  }, [value]);
  return (
    <div className="space-y-1">
      {choice && failed !== value ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={ref} src={photoSrc(choice)} alt={alt} loading="lazy" onError={() => setFailed(value)} className="h-28 w-40 rounded-xl border border-line bg-surface object-contain" />
      ) : (
        <p className="flex h-28 w-40 items-center justify-center rounded-xl border border-line bg-surface p-2 text-center text-sm text-muted">Photo not available</p>
      )}
      {(withAddress || !choice) && <p className="text-sm break-all text-muted">{value}</p>}
    </div>
  );
}
