'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  putBackSellerProductAction,
  setSellerStockAction,
  takeDownSellerProductAction,
  withdrawSellerListingAction,
  type SellerListingState,
} from '@/app/seller/actions/listings';
import { Alert } from '@/components/admin/alert';
import { PendingButton } from '@/components/admin/pending-button';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { LISTING_MESSAGES } from '@/lib/admin/listings';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { SELLER_LISTING_TEXT, type AuthorKind } from '@/lib/seller/listings';
import { WithdrawDialog } from './withdraw-dialog';

type Note = { tone: 'done' | 'problem'; text: string; reload?: boolean };

/**
 * Runs one seller action at a time and turns its answer into a note: an ended session goes to sign-in, a first
 * password to the password step; anything else is the fixed sentence the action chose.
 */
function useSellerRun() {
  const router = useRouter();
  const [note, setNote] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);

  function run(call: () => Promise<SellerListingState>, done: (state: SellerListingState) => string, after?: (state: SellerListingState) => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setNote(null);
    startTransition(async () => {
      let state: SellerListingState;
      try {
        state = await call();
      } catch {
        state = { error: LISTING_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (state.authError) {
        setNote({ tone: 'problem', text: SELLER_LISTING_TEXT.signIn });
        router.replace(`${SELLER_LOGIN_PATH}?expired=1`);
      } else if (state.passwordStep) {
        setNote({ tone: 'problem', text: SELLER_LISTING_TEXT.passwordFirst });
        router.replace(SELLER_PASSWORD_STEP);
      } else if (state.ok) {
        after?.(state);
        setNote({ tone: 'done', text: done(state) });
        router.refresh();
      } else {
        setNote({ tone: 'problem', text: state.error ?? LISTING_MESSAGES.notSaved, reload: Boolean(state.conflict || state.notFound || state.readOnly) });
      }
    });
  }
  return { run, note, pending, refresh: () => router.refresh() };
}

/**
 * The answer to the last press. A pressed button can be disabled or replaced while the action runs, which drops the
 * keyboard focus on the page itself: the focus then moves here, so a keyboard user hears and keeps their place.
 */
function NoteLine({ note, onReload }: { note: Note | null; onReload: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (note && (document.activeElement === document.body || document.activeElement === null)) ref.current?.focus();
  }, [note]);
  if (!note) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {note.tone === 'done' ? (
        <p ref={ref} tabIndex={-1} role="status" className="p-say font-semibold text-cool outline-none focus-visible:ring-3 focus-visible:ring-cool">
          {note.text}
        </p>
      ) : (
        <Alert ref={ref} tabIndex={-1}>
          {note.text}
        </Alert>
      )}
      {note.reload && (
        <Button type="button" variant="glass" size="sm" onClick={onReload}>
          Reload
        </Button>
      )}
    </div>
  );
}

const wholeNumber = (typed: string): number | null => (/^\d{1,6}$/.test(typed.trim()) && Number(typed) <= 100_000 ? Number(typed) : null);

/**
 * Stock and take down / put back: they take effect at once, with no approval. A product ESS took down shows the fixed
 * sentence and no Put back (PYS refuses it too: 409 TAKEN_DOWN_BY_ESS).
 */
export function ProductControls({ productId, stock, isPublished, takenDownBy }: { productId: string; stock: number; isPublished: boolean; takenDownBy: AuthorKind | null }) {
  const { run, note, pending, refresh } = useSellerRun();
  const [typed, setTyped] = useState(String(stock));
  const [stockError, setStockError] = useState<string | undefined>();
  const essTookItDown = !isPublished && takenDownBy === 'STAFF';

  function saveStock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = wholeNumber(typed);
    if (value === null) {
      setStockError(LISTING_MESSAGES.stock);
      return;
    }
    setStockError(undefined);
    run(
      () => setSellerStockAction(productId, value),
      () => SELLER_LISTING_TEXT.stockSaved,
      (state) => state.product && setTyped(String(state.product.stock)),
    );
  }

  return (
    <section aria-labelledby="stock-heading" className="p-card flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      <h2 id="stock-heading" className="text-lg font-bold">
        Stock and website
      </h2>
      <form onSubmit={saveStock} noValidate className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Field label="Units in stock" error={stockError}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} name="stock" inputMode="numeric" autoComplete="off" className="tabular-nums" value={typed} onChange={(e) => setTyped(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
            )}
          </Field>
        </div>
        <PendingButton pending={pending} pendingLabel="Saving…" variant="glass">
          Save stock
        </PendingButton>
      </form>
      {essTookItDown ? (
        <p className="font-semibold text-heat-text">{SELLER_LISTING_TEXT.takenDownByEss}</p>
      ) : isPublished ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-muted">Shown on the website.</p>
          <Button type="button" variant="glass" disabled={pending} onClick={() => run(() => takeDownSellerProductAction(productId), () => SELLER_LISTING_TEXT.takenDownDone)}>
            Take down
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-muted">{takenDownBy === 'SELLER' ? 'Not on the website. You took it down.' : 'Not on the website.'}</p>
          <Button type="button" variant="glass" disabled={pending} onClick={() => run(() => putBackSellerProductAction(productId), () => SELLER_LISTING_TEXT.putBackDone)}>
            Put back
          </Button>
        </div>
      )}
      <NoteLine note={note} onReload={refresh} />
    </section>
  );
}

/** Withdraw a listing waiting for review (the seller's own). Asks first. */
export function WithdrawButton({ id }: { id: string }) {
  const { run, note, pending, refresh } = useSellerRun();
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button type="button" variant="glass" disabled={pending} onClick={() => setAsking(true)}>
          Withdraw
        </Button>
      </div>
      <WithdrawDialog
        open={asking}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          run(() => withdrawSellerListingAction(id), () => LISTING_MESSAGES.withdrawn);
        }}
      />
      <NoteLine note={note} onReload={refresh} />
    </div>
  );
}
