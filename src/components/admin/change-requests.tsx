'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { applyChangeRequestAction, rejectChangeRequestAction, type ChangeRequestActionState } from '@/app/admin/actions/change-requests';
import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/field';
import { handleAdminAccess } from '@/lib/admin/access-redirect';
import { CHANGE_REQUEST_TEXT } from '@/lib/admin/change-requests';
import { formatReceived } from '@/lib/admin/requests';
import { SELLER_MESSAGES, duplicateGstinQuestion, sellerHref, sellerStatusLabel, type SellerStatus } from '@/lib/admin/sellers';
import type { AdminChangeRequest } from '@/lib/admin/types';
import { companyFieldLabel } from '@/lib/seller/company';
import { Alert } from './alert';
import { PendingButton } from './pending-button';

const RELOADING = 'Loading the latest list.';
const RELOADED = 'The list was reloaded.';
/** The notice that follows the reload itself. */
const RELOAD = Symbol('reload');

interface ListActions {
  onDone: (text: string) => void;
  /** A failure to say above the list, only if the request is no longer in it. */
  onFailed: (requestId: string, text: string) => void;
  onReload: () => void;
}

/** A new object each time, so that the same words take the focus again. */
interface Notice {
  text: string | typeof RELOAD;
  unlessListed?: string;
}

/** Old, asked and current values, as plain text only (they are what the seller typed). */
function Values({ request }: { request: AdminChangeRequest }) {
  const rows = [
    ['When sent', 'from'],
    ['Asked for', 'to'],
    ['Now', 'current'],
  ] as const;
  return (
    <dl className="flex flex-col gap-4">
      {request.changes.map((change) => (
        <div key={change.field} className="flex min-w-0 flex-col gap-1">
          <dt className="font-semibold">{companyFieldLabel(change.field)}</dt>
          {rows.map(([label, key]) => (
            <dd key={key} className="grid gap-x-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <span className="text-sm text-muted">{label}</span>
              <span className={`min-w-0 whitespace-pre-line wrap-anywhere ${key === 'to' ? 'font-semibold' : ''}`}>{change[key] || 'Not set'}</span>
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

/** Apply or Reject, each asking first. */
function Decision({ request, headingId, onDone, onFailed, onReload }: { request: AdminChangeRequest; headingId: string } & ListActions) {
  const router = useRouter();
  const [asking, setAsking] = useState<'apply' | 'reject' | null>(null);
  const [state, setState] = useState<ChangeRequestActionState>({});
  const [reason, setReason] = useState('');
  const [sending, start] = useTransition();
  const inFlight = useRef(false);
  const applyRef = useRef<HTMLButtonElement>(null);
  const rejectRef = useRef<HTMLButtonElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const anywayRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const problemRef = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const { name } = request.seller;

  useEffect(() => {
    if (asking === 'apply') yesRef.current?.focus();
    if (asking === 'reject') reasonRef.current?.focus();
  }, [asking]);
  // A disabled button cannot take the focus: wait until the call is over.
  useEffect(() => {
    if (state.duplicateGstin && !sending) anywayRef.current?.focus();
  }, [state, sending]);
  useEffect(() => {
    if (state.duplicateGstin) return;
    if (state.fields?.reason) reasonRef.current?.focus();
    else if (state.error || state.missing) problemRef.current?.focus();
  }, [state]);

  function ask(what: 'apply' | 'reject') {
    setState({});
    setReason('');
    setAsking(what);
  }

  function back() {
    if (sending) return;
    const opener = asking === 'reject' ? rejectRef : applyRef;
    setAsking(null);
    setState({});
    requestAnimationFrame(() => opener.current?.focus());
  }

  function send(action: () => Promise<ChangeRequestActionState>, done: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    start(async () => {
      let result: ChangeRequestActionState;
      try {
        result = await action();
      } catch {
        result = { error: SELLER_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (handleAdminAccess(router, result)) {
        setState({ error: result.authError ? SELLER_MESSAGES.signIn : SELLER_MESSAGES.forbidden });
        return;
      }
      setState(result);
      // A wrong reason keeps the question open; anything else is answered below the buttons.
      if (!result.fields) setAsking(null);
      if (result.ok) onDone(done);
      // The page may come back without this request (a saved change whose answer was lost).
      else if (result.error) onFailed(request.id, `${name}: ${result.error}`);
    });
  }

  const apply = (confirmDuplicateGstin: boolean) =>
    send(
      () => applyChangeRequestAction(request.id, confirmDuplicateGstin),
      `${name}: the changes are saved. The vendor gets a message.${request.clearsVerification ? ' Verify the vendor again.' : ''}`,
    );

  function reject() {
    if (!reason.trim()) {
      setState({ fields: { reason: CHANGE_REQUEST_TEXT.reason } });
      return;
    }
    send(() => rejectChangeRequestAction(request.id, reason), `${name}: request rejected. The vendor will see your reason.`);
  }

  const escape = (e: { key: string }) => {
    if (e.key === 'Escape') back();
  };

  return (
    <div className="flex flex-col gap-3">
      {!asking && !state.duplicateGstin && (
        <div className="flex flex-wrap gap-3">
          <Button ref={applyRef} size="sm" aria-describedby={headingId} disabled={sending} onClick={() => ask('apply')}>
            Apply
          </Button>
          <Button ref={rejectRef} variant="glass" size="sm" aria-describedby={headingId} disabled={sending} onClick={() => ask('reject')}>
            Reject
          </Button>
        </div>
      )}
      {asking === 'apply' && (
        <div role="group" aria-labelledby={id} onKeyDown={escape} className="flex flex-col gap-3 rounded-2xl border border-line p-4">
          <p id={id} className="font-semibold wrap-anywhere">
            Apply these changes to {name}?
          </p>
          <div className="flex flex-wrap gap-3">
            <PendingButton ref={yesRef} type="button" size="sm" pending={sending} pendingLabel="Saving…" onClick={() => apply(false)}>
              Yes, apply
            </PendingButton>
            <Button variant="glass" size="sm" disabled={sending} onClick={back}>
              No, go back
            </Button>
          </div>
        </div>
      )}
      {asking === 'reject' && (
        <div role="group" aria-labelledby={id} onKeyDown={escape} className="flex flex-col gap-3 rounded-2xl border border-heat/40 bg-heat/8 p-4">
          <p id={id} className="font-semibold wrap-anywhere">
            Reject the request of {name}?
          </p>
          <Field label="Reason" hint={CHANGE_REQUEST_TEXT.reasonHint} error={state.fields?.reason} required>
            {({ id: fieldId, describedBy, invalid }) => (
              <Textarea
                id={fieldId}
                ref={reasonRef}
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-3">
            <PendingButton type="button" size="sm" pending={sending} pendingLabel="Saving…" onClick={reject}>
              Yes, reject
            </PendingButton>
            <Button variant="glass" size="sm" disabled={sending} onClick={back}>
              No, go back
            </Button>
          </div>
        </div>
      )}
      {state.duplicateGstin && (
        <div role="group" aria-label="Duplicate GSTIN" className="flex flex-col gap-3 rounded-2xl border border-heat/40 bg-heat/8 p-4">
          <p className="font-semibold wrap-anywhere">
            {duplicateGstinQuestion(state.duplicateGstin.sellerCodes)}
          </p>
          <div className="flex flex-wrap gap-3">
            <PendingButton ref={anywayRef} type="button" size="sm" pending={sending} pendingLabel="Saving…" onClick={() => apply(true)}>
              Save anyway
            </PendingButton>
            <Button
              variant="glass"
              size="sm"
              disabled={sending}
              onClick={() => {
                setState({});
                requestAnimationFrame(() => applyRef.current?.focus());
              }}
            >
              No, go back
            </Button>
          </div>
        </div>
      )}
      {state.error && (
        <Alert ref={problemRef} tabIndex={-1}>
          {state.error}
        </Alert>
      )}
      {state.missing && (
        <div ref={problemRef} tabIndex={-1} role="alert" className="font-semibold text-heat-text">
          <p>{CHANGE_REQUEST_TEXT.keepDetails}</p>
          <ul className="list-disc pl-6">
            {state.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {state.missing && (
        <Link href={sellerHref(request.seller.id)} className="inline-flex min-h-11 items-center self-start font-semibold text-cool underline-offset-4 hover:underline">
          Open the vendor’s page
        </Link>
      )}
      {state.conflict && (
        <Button
          variant="glass"
          size="sm"
          className="self-start"
          onClick={() => {
            setState({});
            onReload();
          }}
        >
          Reload
        </Button>
      )}
    </div>
  );
}

function RequestCard({ request, onDone, onFailed, onReload }: { request: AdminChangeRequest } & ListActions) {
  const headingId = useId();
  const { seller, status } = request;
  return (
    <article aria-labelledby={headingId} className="p-card flex min-w-0 flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id={headingId} className="text-lg font-bold wrap-anywhere">
          <Link href={sellerHref(seller.id)} className="inline-flex min-h-11 items-center text-cool underline-offset-4 hover:underline">
            {seller.name}
          </Link>
        </h2>
        <p className="text-sm text-muted tabular-nums">
          <span translate="no">{seller.code}</span> · Sent on {formatReceived(request.at)}
        </p>
        {seller.status !== 'ACTIVE' && <p className="text-sm font-semibold text-heat-text">Vendor status: {sellerStatusLabel(seller.status as SellerStatus)}</p>}
        {status !== 'PENDING' && request.decidedAt && (
          <p className="font-semibold">
            {status === 'APPLIED' ? 'Applied' : 'Rejected'} on {formatReceived(request.decidedAt)}
          </p>
        )}
        {status === 'REJECTED' && request.reason && <p className="whitespace-pre-line wrap-anywhere">Reason: {request.reason}</p>}
      </div>
      <Values request={request} />
      {status === 'PENDING' && (
        <>
          {request.clearsVerification && <p className="font-semibold text-heat-text">{CHANGE_REQUEST_TEXT.clearsVerification}</p>}
          <Decision request={request} headingId={headingId} onDone={onDone} onFailed={onFailed} onReload={onReload} />
        </>
      )}
    </article>
  );
}

/** One page of requests. What was just done is said above the list, because a decided request leaves the open list. */
export function ChangeRequestList({ requests, emptyText }: { requests: readonly AdminChangeRequest[]; emptyText: string }) {
  const router = useRouter();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [reloading, startReload] = useTransition();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const said = notice && !requests.some((r) => r.id === notice.unlessListed) ? notice : null;
  useEffect(() => {
    if (said) noticeRef.current?.focus();
  }, [said]);

  const done = (text: string) => setNotice({ text });
  const failed = (unlessListed: string, text: string) => setNotice({ text, unlessListed });
  const reload = () => {
    setNotice({ text: RELOAD });
    startReload(() => router.refresh());
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div role="status">
        {said && (
          <p ref={noticeRef} tabIndex={-1} className="rounded-2xl bg-cool/10 px-4 py-3 font-semibold text-ink wrap-anywhere">
            {said.text === RELOAD ? (reloading ? RELOADING : RELOADED) : said.text}
          </p>
        )}
      </div>
      {requests.length === 0 ? (
        <p className="p-card rounded-[24px] p-6 text-lg font-bold text-ink">{emptyText}</p>
      ) : (
        <ul aria-label="Change requests" className="flex flex-col gap-4">
          {requests.map((r) => (
            <li key={r.id} className="min-w-0">
              <RequestCard request={r} onDone={done} onFailed={failed} onReload={reload} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
