'use client';

import { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  approveListingAction,
  closeListingAction,
  rejectListingAction,
  withdrawListingAction,
  type ListingActionState,
} from '@/app/admin/actions/listings';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/field';
import { handleAdminAccess } from '@/lib/admin/access-redirect';
import {
  LISTING_MESSAGES,
  STATUS_TONE,
  changedFields,
  fieldLabel,
  formatValue,
  historyHref,
  listingActions,
  statusLabel,
  type ListingPayload,
  type RevisionStatus,
  type RevisionView,
} from '@/lib/admin/listings';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { PhotoThumb } from './photo-thumb';

/** `closed`: ESS closed the seller's draft, which the seller did not withdraw. */
export function ListingStatusBadge({ status, closed = false }: { status: RevisionStatus; closed?: boolean }) {
  return <span className={cn('inline-flex rounded-full px-3 py-0.5 text-sm font-semibold whitespace-nowrap', closed ? 'bg-heat/12 text-heat-text' : STATUS_TONE[status], '[.portal_&]:bg-(--card-solid)')}>{closed ? 'Closed by ESS' : statusLabel(status)}</span>;
}

/** A photo field's value: the picture (or "Photo not available"), with its address beneath for ESS. */
function PhotoValue({ value, which, address }: { value: unknown; which: 'Current' | 'Proposed'; address: boolean }) {
  if (typeof value !== 'string' || value === '') return <>{formatValue('imageUrl', value)}</>;
  return <PhotoThumb value={value} alt={`${which} product photo`} withAddress={address} />;
}

/**
 * The changed fields, each with its current and proposed value. Every value is a React text node
 * (line breaks kept by CSS), so script or HTML typed into a listing is shown as typed (Review Focus 5).
 * `before` null: a new listing has no current value ("New listing"); a finished change (rejected or
 * withdrawn) was not given one by PYS ("Not recorded"); callers pass `noBefore`.
 * ESS sees a photo's address under the picture; `forSeller` leaves it out.
 */
export function ChangeTable({ fields, before, after, label = 'What changes', noBefore = 'New listing', forSeller = false }: { fields: readonly string[]; before: Record<string, unknown> | null; after: ListingPayload; label?: string; noBefore?: string; forSeller?: boolean }) {
  const a = after as Record<string, unknown>;
  const cell = 'px-3 py-2 align-top break-words whitespace-pre-line';
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full min-w-[32rem] text-left text-ink">
        <thead>
          <tr className="text-sm text-muted">
            <th scope="col" className="px-3 py-2 font-semibold">
              Field
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Current
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Proposed
            </th>
          </tr>
        </thead>
        <tbody>
          {fields.map((key) => (
            <tr key={key} className="border-t border-line">
              <th scope="row" className={cn(cell, 'font-semibold')}>
                {fieldLabel(key)}
              </th>
              <td className={cn(cell, 'text-muted')}>
                {!before ? noBefore : key === 'imageUrl' ? <PhotoValue value={before[key]} which="Current" address={!forSeller} /> : formatValue(key, before[key])}
              </td>
              <td className={cell}>{key === 'imageUrl' ? <PhotoValue value={a[key]} which="Proposed" address={!forSeller} /> : formatValue(key, a[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Note = { tone: 'done' | 'problem'; text: string; reload?: boolean };

/**
 * One submitted (or finished) listing: who and when, what changes (before / after), and what this
 * person may do. Approve carries the `updatedAt` this screen loaded, so PYS refuses if the listing
 * changed since (the admin never approves what they did not see). ESS Staff see no Approve or Reject.
 */
export function ListingReview({ revision: rev, roles }: { revision: RevisionView; roles: readonly string[] }) {
  const router = useRouter();
  const actions = listingActions(rev, roles);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [note, setNote] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const fields = changedFields(rev.kind === 'NEW' ? null : rev.before, rev.payload);

  function run(call: () => Promise<ListingActionState>, done: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setNote(null);
    setReasonError(undefined);
    startTransition(async () => {
      let state: ListingActionState;
      try {
        state = await call();
      } catch {
        state = { error: LISTING_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (handleAdminAccess(router, state)) {
        setNote({ tone: 'problem', text: state.authError ? LISTING_MESSAGES.signIn : LISTING_MESSAGES.forbidden });
      } else if (state.ok) {
        setNote({ tone: 'done', text: done });
        router.refresh();
      } else {
        if (state.fields?.reason) setReasonError(state.fields.reason);
        setNote({ tone: 'problem', text: state.error ?? state.problems?.join(' ') ?? (state.fields ? LISTING_MESSAGES.checkFields : LISTING_MESSAGES.notSaved), reload: state.conflict || state.notFound });
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="p-card flex flex-col gap-2 rounded-[24px] p-4 text-ink sm:p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ListingStatusBadge status={rev.status} closed={rev.closedByEss} />
          <span className="font-semibold">{rev.kind === 'NEW' ? 'New listing' : 'Change to a live product'}</span>
          {rev.kind === 'CHANGE' && (
            <Link href={historyHref(rev.productId)} className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
              History
            </Link>
          )}
        </div>
        <p className="text-sm break-words text-muted">
          Vendor: {rev.sellerName ?? 'Unknown'} · Drafted by {rev.createdByName ?? 'unknown'} on {formatDate(rev.createdAt) ?? rev.createdAt}
          {rev.submittedAt ? ` · Sent for review on ${formatDate(rev.submittedAt) ?? rev.submittedAt}` : ''}
        </p>
        {rev.reviewReason && <p className="break-words text-ink">Reason: {rev.reviewReason}</p>}
        {rev.authorKind === 'SELLER' && actions.includes('approve') && <p className="font-semibold text-ink">{LISTING_MESSAGES.sellerSent}</p>}
        {rev.authorKind === 'SELLER' && rev.status === 'DRAFT' && <p className="font-semibold text-ink">{LISTING_MESSAGES.sellerDraft}</p>}
        {actions.includes('close') && <p className="text-ink">{LISTING_MESSAGES.sellerDraftClose}</p>}
      </div>

      <section aria-label="Changes" className="p-card rounded-[24px] p-2 text-ink sm:p-3">
        {fields.length > 0 ? <ChangeTable fields={fields} before={rev.kind === 'NEW' ? null : rev.before} after={rev.payload} noBefore={rev.kind === 'NEW' ? 'New listing' : 'Not recorded'} /> : <p className="p-3 text-muted">Nothing is different from the live listing.</p>}
      </section>

      {actions.length > 0 && (
        <div className="p-card flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
          {(actions.includes('reject') || actions.includes('close')) && (
            <Field label={actions.includes('close') ? 'Reason (needed to close)' : 'Reason (needed to reject)'} hint={rev.authorKind === 'SELLER' ? 'The vendor sees this reason.' : 'Staff see this reason.'} error={reasonError}>
              {({ id, describedBy, invalid }) => (
                <Textarea id={id} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
              )}
            </Field>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {actions.includes('approve') && (
              <Button type="button" disabled={pending} aria-busy={pending || undefined} onClick={() => run(() => approveListingAction(rev.id, rev.updatedAt), LISTING_MESSAGES.approved)}>
                Approve
              </Button>
            )}
            {actions.includes('reject') && (
              <Button
                type="button"
                variant="glass"
                disabled={pending || reason.trim() === ''}
                onClick={() => run(() => rejectListingAction(rev.id, reason, rev.updatedAt), LISTING_MESSAGES.rejected)}
              >
                Reject
              </Button>
            )}
            {actions.includes('close') && (
              <Button
                type="button"
                variant="glass"
                disabled={pending || reason.trim() === ''}
                onClick={() => run(() => closeListingAction(rev.id, reason, rev.updatedAt), LISTING_MESSAGES.closed)}
              >
                Close draft
              </Button>
            )}
            {actions.includes('withdraw') && (
              <Button type="button" variant="glass" disabled={pending} onClick={() => run(() => withdrawListingAction(rev.id), LISTING_MESSAGES.withdrawn)}>
                Withdraw
              </Button>
            )}
          </div>
        </div>
      )}

      {note && (
        <div className="flex flex-wrap items-center gap-3">
          <p role={note.tone === 'done' ? 'status' : 'alert'} className={cn('font-semibold', note.tone === 'done' ? 'text-cool' : 'text-heat-text')}>
            {note.text}
          </p>
          {note.reload && (
            <Button type="button" variant="glass" size="sm" onClick={() => router.refresh()}>
              Reload
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
