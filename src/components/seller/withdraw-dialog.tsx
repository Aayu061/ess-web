'use client';

import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';

/**
 * "Withdraw this listing?": withdrawing cannot be undone, so it always asks first. The browser's own modal dialog keeps
 * the keyboard inside, Escape cancels, and the focus starts on Cancel and goes back to the button that opened it.
 */
export function WithdrawDialog({ open, onCancel, onConfirm }: { open: boolean; onCancel: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const text = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      aria-describedby={text}
      onClose={() => {
        if (open) onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-[24px] border border-line bg-surface p-5 text-ink backdrop:bg-black/40"
    >
      <h2 id={title} className="text-lg font-bold">
        Withdraw this listing?
      </h2>
      <p id={text} className="mt-2 text-muted">
        Withdrawing will end this listing submission. You can use its details to create a new draft later.
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <Button type="button" variant="glass" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" onClick={onConfirm}>
          Withdraw listing
        </Button>
      </div>
    </dialog>
  );
}
