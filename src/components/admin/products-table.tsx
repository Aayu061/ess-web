'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { putBackAction, setDisplayOrderAction, setStockAction, takeDownAction, type ListingActionState } from '@/app/admin/actions/listings';
import { LISTING_MESSAGES, TAKEN_DOWN_LABEL, historyHref, listingHref } from '@/lib/admin/listings';
import { editHref } from '@/lib/admin/product-form';
import type { AdminProduct } from '@/lib/admin/types';
import { cn } from '@/lib/cn';
import { formatInr } from '@/lib/format';
import { Input } from '@/components/ui/field';
import { PendingButton } from './pending-button';
import { sendToNoAccess, sendToSignInAgain } from '@/lib/admin/access-redirect';

const linkStyles = 'inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline';

function ShownBadge({ shown }: { shown: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-3 py-0.5 text-sm font-semibold whitespace-nowrap',
        shown ? 'border-cool/40 bg-cool/12 text-cool [.portal_&]:bg-(--card-solid)' : 'border-heat/40 bg-heat/12 text-heat-text',
      )}
    >
      {shown ? 'Shown' : 'Hidden'}
    </span>
  );
}

/** Small label in front of a value, only on phones (the table header says it on wide screens). */
function CellLabel({ children }: { children: string }) {
  return <span className="mr-2 text-sm text-muted lg:hidden">{children}</span>;
}

/** A whole number as typed ("12"), or null. */
const wholeNumber = (typed: string): number | null => (/^\d{1,6}$/.test(typed.trim()) && Number(typed) <= 100_000 ? Number(typed) : null);

/**
 * One AC: name, price, shown or hidden, a pending change, and its controls. Stock, Take down /
 * Put back and the display order (ESS Admin) take effect at once, with no approval, and call PYS
 * once per press. Edit opens the details as a draft change that an ESS Admin approves.
 */
function ProductRow({ product: p, roles, onDone }: { product: AdminProduct; roles: readonly string[]; onDone: (text: string) => void }) {
  const router = useRouter();
  const admin = roles.includes('ESS_ADMIN');
  const staff = admin || roles.includes('ESS_STAFF');
  // Follows the list after a refresh; changes straight away after a successful press.
  const [seen, setSeen] = useState(`${p.isPublished}|${p.stock}|${p.displayOrder}`);
  const [shown, setShownNow] = useState(p.isPublished);
  const [stock, setStock] = useState(String(p.stock));
  const [order, setOrder] = useState(String(p.displayOrder));
  if (seen !== `${p.isPublished}|${p.stock}|${p.displayOrder}`) {
    setSeen(`${p.isPublished}|${p.stock}|${p.displayOrder}`);
    setShownNow(p.isPublished);
    setStock(String(p.stock));
    setOrder(String(p.displayOrder));
  }
  const [busy, startBusy] = useTransition();
  const inFlight = useRef(false);
  const [note, setNote] = useState<{ tone: 'done' | 'problem'; text: string } | null>(null);

  function run(call: () => Promise<ListingActionState>, done: () => string) {
    if (inFlight.current) return;
    inFlight.current = true;
    startBusy(async () => {
      let state: ListingActionState;
      try {
        state = await call();
      } catch {
        state = { error: LISTING_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (state.authError) {
        setNote({ tone: 'problem', text: LISTING_MESSAGES.signIn });
        const back = `${window.location.pathname}${window.location.search}`;
        sendToSignInAgain(router, back);
      } else if (state.forbidden) {
        setNote({ tone: 'problem', text: LISTING_MESSAGES.forbidden });
        sendToNoAccess(router);
      } else if (state.ok) {
        setNote(null);
        // Said above the list: with a shown/hidden filter on, this row leaves the list on refresh.
        onDone(done());
        router.refresh();
      } else {
        setNote({ tone: 'problem', text: state.error ?? LISTING_MESSAGES.unreachable });
        if (state.notFound || state.conflict) router.refresh();
      }
    });
  }

  const toggle = () => {
    const next = !shown;
    run(
      () => (next ? putBackAction(p.id) : takeDownAction(p.id)),
      () => {
        setShownNow(next);
        return next ? `${p.name} is back on the website.` : `${p.name} is taken down from the website.`;
      },
    );
  };
  // S14 R2.2b: the seller hid it. ESS can take that over, so the seller can no longer put it back; it stays hidden throughout.
  const sellerHid = !shown && !p.isPublished && p.takenDownBy === 'SELLER';
  const takeOver = () => run(() => takeDownAction(p.id), () => `${p.name} is now taken down by ESS. The vendor cannot put it back.`);
  const saveStock = () => {
    const n = wholeNumber(stock);
    if (n === null) return setNote({ tone: 'problem', text: LISTING_MESSAGES.stock });
    run(() => setStockAction(p.id, n), () => `Stock of ${p.name} is now ${n}.`);
  };
  const saveOrder = () => {
    const n = wholeNumber(order);
    if (n === null) return setNote({ tone: 'problem', text: LISTING_MESSAGES.displayOrder });
    run(() => setDisplayOrderAction(p.id, n), () => `${p.name} now sits at ${n} in the shop.`);
  };

  return (
    <tr className="border-line max-lg:mb-3 max-lg:block max-lg:rounded-[24px] max-lg:border max-lg:bg-surface/85 max-lg:p-4 lg:border-t">
      <td className="align-middle max-lg:block lg:px-4 lg:py-3">
        <Link href={editHref(p.id)} className="font-semibold break-words text-ink underline-offset-4 hover:text-cool hover:underline">
          {p.name}
        </Link>
        <p className="text-sm break-words text-muted">{[p.brand, p.modelNumber].filter(Boolean).join(' · ') || p.id}</p>
      </td>
      <td className="align-middle whitespace-nowrap max-lg:mt-2 max-lg:block lg:px-4 lg:py-3">
        <CellLabel>Price</CellLabel>
        {p.price !== null && p.price > 0 && !p.isCustomQuote ? <span className="tabular-nums">{formatInr(p.price)}</span> : <span>Price on request</span>}
      </td>
      <td className="align-middle max-lg:mt-2 max-lg:block lg:px-4 lg:py-3">
        <CellLabel>On the website</CellLabel>
        <span className="inline-flex flex-wrap items-center gap-2">
          <ShownBadge shown={shown} />
          {sellerHid && <span className="text-sm text-muted">{TAKEN_DOWN_LABEL.SELLER}</span>}
          {p.pendingRevision && (
            <Link
              href={listingHref(p.pendingRevision.id)}
              className="inline-flex min-h-11 items-center rounded-full border border-taxi/60 bg-taxi/25 px-3 py-0.5 text-sm font-semibold whitespace-nowrap text-ink underline-offset-4 hover:underline"
            >
              Change pending
            </Link>
          )}
        </span>
      </td>
      <td className="align-middle max-lg:mt-2 max-lg:block lg:px-4 lg:py-3">
        <div className="flex flex-col gap-2 xl:min-w-56">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* The accessible names start with the visible word and say which AC. */}
            <Link href={editHref(p.id)} aria-label={`Edit ${p.name}`} className={`${linkStyles} min-w-11`}>
              Edit
            </Link>
            <Link href={historyHref(p.id)} aria-label={`History of ${p.name}`} className={linkStyles}>
              History
            </Link>
            {staff && (
              <PendingButton
                type="button"
                variant="glass"
                size="sm"
                pending={busy}
                pendingLabel="Saving…"
                aria-label={busy ? undefined : `${shown ? 'Take down' : 'Put back'} ${p.name}`}
                onClick={toggle}
              >
                {shown ? 'Take down' : 'Put back'}
              </PendingButton>
            )}
            {staff && sellerHid && (
              <PendingButton type="button" variant="glass" size="sm" pending={busy} pendingLabel="Saving…" aria-label={busy ? undefined : `Keep down as ESS: ${p.name}`} onClick={takeOver}>
                Keep down as ESS
              </PendingButton>
            )}
          </div>
          {staff && (
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label={`Stock of ${p.name}`} inputMode="numeric" className="w-24 tabular-nums" value={stock} onChange={(e) => setStock(e.target.value)} />
              <PendingButton type="button" variant="glass" size="sm" pending={busy} pendingLabel="Saving…" aria-label={busy ? undefined : `Set stock of ${p.name}`} onClick={saveStock}>
                Set stock
              </PendingButton>
            </div>
          )}
          {admin && (
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label={`Shop order of ${p.name}`} inputMode="numeric" className="w-24 tabular-nums" value={order} onChange={(e) => setOrder(e.target.value)} />
              <PendingButton type="button" variant="glass" size="sm" pending={busy} pendingLabel="Saving…" aria-label={busy ? undefined : `Set shop order of ${p.name}`} onClick={saveOrder}>
                Set order
              </PendingButton>
            </div>
          )}
        </div>
        {note && (
          <p role="alert" className="mt-2 text-sm font-semibold text-heat-text">
            {note.text}
          </p>
        )}
      </td>
    </tr>
  );
}

/**
 * The products, in shop order. One table: rows on wide screens, stacked cards on phones (each value
 * then has its own small label), so nothing scrolls sideways.
 *
 * "Shown / hidden" notices appear above the list, because with a filter on the row leaves the list
 * when it refreshes; keyboard focus then moves to the notice. `empty` is shown when no product is
 * left, so the notice stays on screen even then.
 */
export function ProductsTable({ products, filtered = false, empty, roles = [] }: { products: readonly AdminProduct[]; filtered?: boolean; empty?: ReactNode; roles?: readonly string[] }) {
  const [done, setDone] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  function onDone(text: string) {
    setDone(text);
    if (filtered) requestAnimationFrame(() => noticeRef.current?.focus());
  }
  return (
    <div className="flex flex-col gap-3">
      <p ref={noticeRef} tabIndex={-1} role="status" className={cn('p-say font-semibold text-cool outline-none focus-visible:ring-3 focus-visible:ring-cool', !done && 'sr-only')}>
        {done}
      </p>
      {products.length === 0 ? (
        empty
      ) : (
        <ProductList products={products} roles={roles} onDone={onDone} />
      )}
    </div>
  );
}

function ProductList({ products, roles, onDone }: { products: readonly AdminProduct[]; roles: readonly string[]; onDone: (text: string) => void }) {
  return (
    <div className="p-card rounded-[24px] max-lg:contents">
      <table className="w-full text-left text-ink max-lg:block">
        <thead className="max-lg:sr-only">
          <tr className="text-sm text-muted">
            <th scope="col" className="px-4 py-3 font-semibold">
              AC
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Price (incl. GST)
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              On the website
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Change now
            </th>
          </tr>
        </thead>
        <tbody className="max-lg:block">
          {products.map((p) => (
            <ProductRow key={p.id} product={p} roles={roles} onDone={onDone} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
