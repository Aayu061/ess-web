'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image, { type ImageProps } from 'next/image';

/**
 * next/image with a stand-in: an uploaded photo can be deleted later while a closed listing still points to it, and
 * then `fallback` shows instead of a broken picture.
 */
export function PhotoImage({ fallback, src, alt, ...props }: ImageProps & { fallback: ReactNode }) {
  const [failed, setFailed] = useState<ImageProps['src'] | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  // The picture can fail before the page is interactive, when onError is not listening yet.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0 && img.currentSrc) setFailed(src);
  }, [src]);
  if (failed === src) return fallback;
  return <Image {...props} ref={ref} src={src} alt={alt} onError={() => setFailed(src)} />;
}
