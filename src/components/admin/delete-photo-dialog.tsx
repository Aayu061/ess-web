'use client';

import { useEffect, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';

/**
 * "Delete this photo?": a deleted photo cannot be brought back, so it always asks first. The same modal dialog as
 * withdraw-dialog.tsx: the focus stays inside, starts on "Keep photo" and Escape keeps the photo. `busy`: the delete is
 * on its way, so both buttons are off.
 */
export function DeletePhotoDialog({ open, busy, onCancel, onConfirm }: { open: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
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
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={() => {
        if (open && !busy) onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-[24px] border border-line bg-surface p-5 text-ink backdrop:bg-black/40"
    >
      <h2 id={title} className="text-lg font-bold">
        Delete this photo?
      </h2>
      <p id={text} className="mt-2 text-muted">
        It is removed for good and cannot be brought back.
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <Button type="button" variant="glass" disabled={busy} onClick={onCancel}>
          Keep photo
        </Button>
        <Button type="button" disabled={busy} onClick={onConfirm}>
          Delete photo
        </Button>
      </div>
    </dialog>
  );
}
