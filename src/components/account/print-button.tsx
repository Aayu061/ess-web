'use client';

import { Printer } from 'lucide-react';

/** The browser's own print dialog (laid out for A4 by the print styles); "Save as PDF" is one of its printers. */
export function PrintButton({ label = 'Print / Save as PDF' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="no-print p-btn-quiet">
      <Printer aria-hidden="true" size={18} />
      {label}
    </button>
  );
}
