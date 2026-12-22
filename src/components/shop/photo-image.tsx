'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image, { type ImageProps } from 'next/image';

/**
 * Knows when a picture cannot be shown. It can fail before the page is interactive, when onError is not listening yet.
 * "Complete with no width" alone proves nothing (Chrome also says it for a lazy picture it already has in memory), so
 * then the picture is asked for once more, and only a real error counts.
 */
export function usePhotoFailed<T>(value: T) {
  const [failedValue, setFailedValue] = useState<{ value: T } | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (!img || !img.complete || img.naturalWidth > 0 || !img.currentSrc) return;
    const again = new window.Image();
    again.onerror = () => setFailedValue({ value });
    again.src = img.currentSrc;
    return () => {
      again.onerror = null;
    };
  }, [value]);
  return { ref, failed: failedValue !== null && failedValue.value === value, onError: () => setFailedValue({ value }) };
}

/**
 * next/image with a stand-in: an uploaded photo can be deleted later while a closed listing still points to it, and
 * then `fallback` shows instead of a broken picture.
 */
export function PhotoImage({ fallback, src, alt, ...props }: ImageProps & { fallback: ReactNode }) {
  const { ref, failed, onError } = usePhotoFailed(src);
  if (failed) return fallback;
  return <Image {...props} ref={ref} src={src} alt={alt} onError={onError} />;
}
