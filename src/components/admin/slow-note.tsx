'use client';

import { useEffect, useState } from 'react';

const SLOW_AFTER_MS = 5_000;

/**
 * For the forms that ask PYS first (S14 R2.5): PYS may need most of a minute to wake up, so after 5 seconds of waiting
 * this says so. The live region is always there, so a screen reader hears the text when it comes; the focus stays put.
 */
export function SlowNote({ waiting }: { waiting: boolean }) {
  return <div aria-live="polite">{waiting && <AfterAWhile />}</div>;
}

/** Mounted only while waiting, so every wait starts at zero. */
function AfterAWhile() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow ? <p className="mt-3 text-sm text-muted">This can take up to a minute.</p> : null;
}
