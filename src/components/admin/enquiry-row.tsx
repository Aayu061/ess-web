'use client';

import { useActionState, useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { MessageCircle, Phone } from 'lucide-react';
import { closeEnquiry, getHandoverText, handoverAction, removeCustomerAction, saveNote, sendPrice, type EnquiryActionState } from '@/app/admin/actions/enquiries';
import { Button, buttonStyles } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { CLOSE_REASONS, ENQUIRY_MESSAGES, NOTE_MAX, closeReasonLabel, dueLabel, telHref, whatsappHref } from '@/lib/admin/enquiries';
import { priceError } from '@/lib/admin/money';
import { formatReceived } from '@/lib/admin/requests';
import { sellerStatusLabel, type SellerStatus } from '@/lib/admin/sellers';
import type { AdminEnquiryLine } from '@/lib/admin/types';
import { formatInr } from '@/lib/format';
import { normalizeIndianMobile } from '@/lib/request-schema';
import { PendingButton } from './pending-button';
import { sendToNoAccess, sendToSignInAgain } from '@/lib/admin/access-redirect';
import { Alert } from './alert';

export interface EnquiryNotice {
  tone: 'done' | 'problem';
  text: string;
}

type Result = (state: EnquiryActionState, done: string) => void;

/**
 * What to do with an action's answer. An ended session goes to sign in again (coming back to this
 * page and tab); no access goes to the no-access page; a line changed elsewhere refreshes the list.
 * The address used for "next" is this page's own (/admin/enquiries?tab=…), never customer data.
 */
function useResult(onNotice: ((n: EnquiryNotice) => void) | undefined, setMessage: (m: string | null) => void): Result {
  const router = useRouter();
  return (state, done) => {
    if (state.authError) {
      setMessage(ENQUIRY_MESSAGES.signIn);
      const next = `${window.location.pathname}${window.location.search}`;
      sendToSignInAgain(router, next);
    } else if (state.forbidden) {
      setMessage(ENQUIRY_MESSAGES.forbidden);
      sendToNoAccess(router);
    } else if (state.conflict) {
      const text = state.error ?? ENQUIRY_MESSAGES.alreadyUpdated;
      if (onNotice) onNotice({ tone: 'problem', text });
      else setMessage(text);
      router.refresh();
    } else if (state.ok) {
      setMessage(null);
      onNotice?.({ tone: 'done', text: state.unchanged ? ENQUIRY_MESSAGES.priceUnchanged : state.alreadySent ? ENQUIRY_MESSAGES.alreadyHandedOver : done });
    } else if (state.error) {
      setMessage(state.error);
    }
  };
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <Alert>
      {children}
    </Alert>
  );
}

/**
 * "Send price": the price per AC (GST included) and an optional note the customer sees.
 * S08: also "Change price" for a line already priced (starts with the price and note sent; the customer is emailed
 * the updated price).
 */
function PriceForm({
  lineId,
  onResult,
  initial,
  submitLabel = 'Send price',
  doneText = ENQUIRY_MESSAGES.priceSent,
  onCancel,
  blockedReason,
  expectedQuotedAt,
}: {
  lineId: string;
  /** The price time of the row shown (null: no price yet); undefined with an older PYS. */
  expectedQuotedAt: string | null | undefined;
  onResult: Result;
  /** Why sending is not possible yet (an outside seller has not been given the details). Shown as text. */
  blockedReason?: string;
  initial?: { total: string; note: string };
  submitLabel?: string;
  doneText?: string;
  onCancel?: () => void;
}) {
  // A second submit while one is on its way is ignored: the button is disabled once React has
  // re-rendered, and this ref covers a click that lands before that.
  const inFlight = useRef(false);
  const [checked, setChecked] = useState<{ total?: string }>({});
  // What was last sent, so a refused price stays in the box after the form resets.
  const [sent, setSent] = useState(initial ?? { total: '', note: '' });
  const [state, formAction, pending] = useActionState(async (prev: EnquiryActionState, fd: FormData): Promise<EnquiryActionState> => {
    let result: EnquiryActionState;
    try {
      result = await sendPrice(lineId, prev, fd, expectedQuotedAt);
    } catch {
      result = { error: ENQUIRY_MESSAGES.unreachable };
    } finally {
      inFlight.current = false;
    }
    onResult(result, doneText);
    return result;
  }, {});

  const reasonId = useId();
  function submit(e: FormEvent<HTMLFormElement>) {
    if (pending || inFlight.current || blockedReason) {
      e.preventDefault();
      return;
    }
    const fd = new FormData(e.currentTarget);
    const total = String(fd.get('total') ?? '');
    const problem = priceError(total);
    setChecked({ total: problem ?? undefined });
    if (problem) {
      e.preventDefault();
      return;
    }
    inFlight.current = true;
    setSent({ total, note: String(fd.get('note') ?? '') });
  }

  const totalError = checked.total ?? state.fields?.total;
  const keep = state.ok ? (initial ?? { total: '', note: '' }) : sent;
  return (
    <form action={formAction} onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Price per AC (incl. GST)" hint="For one AC, GST included, e.g. 40,500." error={totalError} required>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            name="total"
            inputMode="decimal"
            autoComplete="off"
            className="tabular-nums"
            defaultValue={keep.total}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
      <Field label="Note for the customer" hint="Shown to the customer" error={state.fields?.note}>
        {({ id, describedBy, invalid }) => (
          <Textarea id={id} name="note" rows={2} maxLength={NOTE_MAX} defaultValue={keep.note} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
        )}
      </Field>
      <div className="flex flex-wrap gap-3">
        {/* aria-disabled, not disabled: it stays reachable by keyboard and its reason is read out. */}
        <PendingButton
          pending={pending}
          pendingLabel="Sending…"
          size="sm"
          aria-disabled={blockedReason ? true : undefined}
          aria-describedby={blockedReason ? reasonId : undefined}
          className={blockedReason ? 'cursor-not-allowed opacity-50' : undefined}
        >
          {submitLabel}
        </PendingButton>
        {onCancel && (
          <Button type="button" variant="glass" size="sm" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {blockedReason && (
        <p id={reasonId} className="text-sm font-semibold text-heat-text">
          {blockedReason}
        </p>
      )}
    </form>
  );
}

type CloseResult = 'SOLD' | 'NOT_TAKEN';
const CLOSE_TEXT: Record<CloseResult, { button: string; question: string; yes: string; done: string }> = {
  SOLD: { button: 'Sold', question: 'Mark as sold?', yes: 'Yes, mark as sold', done: ENQUIRY_MESSAGES.sold },
  NOT_TAKEN: { button: 'Not taken', question: 'Mark as not taken?', yes: 'Yes, mark as not taken', done: ENQUIRY_MESSAGES.notTaken },
};

/**
 * "Sold" / "Not taken", each asking first in the row itself. "Not taken" needs a reason (three choices);
 * "Sold" sends none. Either can carry a short note. A suspended seller's line that is not yet quoted cannot be
 * sold (canSell false), matching the server. A close note replaces an earlier chase note (R10-8), and says so.
 */
function CloseButtons({ lineId, onResult, canSell = true, chaseNote = false }: { lineId: string; onResult: Result; canSell?: boolean; chaseNote?: boolean }) {
  const [asking, setAsking] = useState<CloseResult | null>(null);
  const [closing, startClosing] = useTransition();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<{ reason?: string; note?: string }>({});
  const inFlight = useRef(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLSelectElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (asking === 'SOLD') yesRef.current?.focus();
    if (asking === 'NOT_TAKEN') reasonRef.current?.focus();
  }, [asking]);

  function close(result: CloseResult) {
    if (inFlight.current) return;
    if (result === 'NOT_TAKEN' && !reason) {
      setProblem({ reason: ENQUIRY_MESSAGES.chooseReason });
      reasonRef.current?.focus();
      return;
    }
    if (note.trim().length > NOTE_MAX) {
      setProblem({ note: ENQUIRY_MESSAGES.noteTooLong });
      return;
    }
    setProblem({});
    inFlight.current = true;
    startClosing(async () => {
      let state: EnquiryActionState;
      try {
        state = await closeEnquiry(lineId, result, result === 'NOT_TAKEN' ? { reason, note } : { note });
      } catch {
        state = { error: ENQUIRY_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (state.fields?.note) setProblem({ note: state.fields.note });
      onResult(state, CLOSE_TEXT[result].done);
    });
  }

  if (asking) {
    const text = CLOSE_TEXT[asking];
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
        <p className="font-semibold">{text.question}</p>
        {asking === 'NOT_TAKEN' && (
          <Field label="Why was it not taken?" error={problem.reason} required>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                ref={reasonRef}
                value={reason}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                onChange={(e) => setReason(e.target.value)}
              >
                <option value="">Choose a reason</option>
                {CLOSE_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Note (optional)" error={problem.note}>
          {({ id, describedBy, invalid }) => (
            <Textarea id={id} rows={2} maxLength={NOTE_MAX} value={note} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
        {chaseNote && <p className="text-sm text-muted">This note replaces the chase note.</p>}
        <div className="flex flex-wrap gap-3">
          <PendingButton ref={yesRef} type="button" size="sm" pending={closing} pendingLabel="Saving…" onClick={() => close(asking)}>
            {text.yes}
          </PendingButton>
          <Button
            variant="glass"
            size="sm"
            disabled={closing}
            onClick={() => {
              setAsking(null);
              setProblem({});
              requestAnimationFrame(() => openerRef.current?.focus());
            }}
          >
            No, go back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-3">
      {(Object.keys(CLOSE_TEXT) as CloseResult[]).filter((result) => canSell || result !== 'SOLD').map((result) => (
        <Button
          key={result}
          variant="glass"
          size="sm"
          onClick={(e) => {
            openerRef.current = e.currentTarget;
            setReason('');
            setNote('');
            setAsking(result);
          }}
        >
          {CLOSE_TEXT[result].button}
        </Button>
      ))}
    </div>
  );
}

/**
 * What PYS is told the page showed, with a new price. Only a PYS that sends sellerNotifiedVia accepts it (S14 R2.3);
 * an older one refuses the extra key, so it is left out.
 */
const priceTimeOf = (line: AdminEnquiryLine): string | null | undefined =>
  line.sellerNotifiedVia === undefined ? undefined : line.quote ? (line.quote.at ?? undefined) : null;

/** S08: a line already priced can get a new price; the customer is emailed the updated price. */
function ChangePrice({ line, onResult, blockedReason }: { line: AdminEnquiryLine; onResult: Result; blockedReason?: string }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  if (!line.quote) return null;
  if (!open) {
    return (
      <Button ref={openerRef} variant="glass" size="sm" className="self-start" onClick={() => setOpen(true)}>
        Change price
      </Button>
    );
  }
  return (
    <PriceForm
      lineId={line.lineId}
      expectedQuotedAt={priceTimeOf(line)}
      initial={{ total: String(line.quote.total), note: line.quote.note ?? '' }}
      submitLabel="Send updated price"
      blockedReason={blockedReason}
      doneText={ENQUIRY_MESSAGES.priceUpdated}
      onResult={(state, done) => {
        if (state.ok) setOpen(false);
        onResult(state, done);
      }}
      onCancel={() => {
        setOpen(false);
        requestAnimationFrame(() => openerRef.current?.focus());
      }}
    />
  );
}

function QuoteSummary({ line }: { line: AdminEnquiryLine }) {
  if (!line.quote) return null;
  const { total, note } = line.quote;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-lg font-bold tabular-nums">Price sent {formatInr(total)}</p>
      <p className="text-sm text-muted tabular-nums">
        {line.quantity > 1 ? `Per AC, GST included. For ${line.quantity} ACs: ${formatInr(total * line.quantity)}` : 'Per AC, GST included.'}
      </p>
      {line.quotedVia === 'SELLER' && <p className="text-sm font-semibold">Price from the seller</p>}
      {note && (
        <div className="mt-1">
          <p className="text-sm text-muted">Note shown to the customer</p>
          <p>{note}</p>
        </div>
      )}
    </div>
  );
}

/** An outside seller must be given the details before a price is sent (PYS answers 409 otherwise). */
const isOutside = (line: AdminEnquiryLine): boolean => line.seller !== undefined && !line.seller.isFirstParty;
const needsHandover = (line: AdminEnquiryLine): boolean => isOutside(line) && line.sellerNotifiedAt === null;
const isOpen = (line: AdminEnquiryLine): boolean => line.status === 'QUOTE_PENDING' || line.status === 'QUOTED';

/**
 * Giving an outside seller the details: copy the text (exactly as PYS wrote it), paste it to the seller,
 * then mark it as sent. Nothing is sent to the seller from here.
 */
function Handover({ line, onResult }: { line: AdminEnquiryLine; onResult: Result }) {
  const [copyNote, setCopyNote] = useState<string | null>(null);
  // The text is always shown (plain text) so it can be selected by hand where the browser refuses a copy
  // made after a server round trip (Safari, iOS, a slow wake-up).
  const [shown, setShown] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [copying, startCopying] = useTransition();
  const [marking, startMarking] = useTransition();
  const inFlight = useRef(false);

  function copy() {
    if (inFlight.current) return;
    inFlight.current = true;
    setCopyNote(null);
    setShown(null);
    startCopying(async () => {
      try {
        const state = await getHandoverText(line.lineId).catch((): EnquiryActionState => ({ error: ENQUIRY_MESSAGES.unreachable }));
        if (state.ok && typeof state.text === 'string') {
          setShown(state.text);
          try {
            await navigator.clipboard.writeText(state.text);
            setCopyNote(ENQUIRY_MESSAGES.copied);
          } catch {
            setCopyNote(ENQUIRY_MESSAGES.copyFailed);
            requestAnimationFrame(() => {
              boxRef.current?.focus();
              boxRef.current?.select();
            });
          }
        } else {
          onResult(state, '');
        }
      } finally {
        inFlight.current = false;
      }
    });
  }

  function mark() {
    if (inFlight.current) return;
    inFlight.current = true;
    startMarking(async () => {
      let state: EnquiryActionState;
      try {
        state = await handoverAction(line.lineId);
      } catch {
        state = { error: ENQUIRY_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      onResult(state, ENQUIRY_MESSAGES.handedOver);
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
      <p className="font-semibold wrap-anywhere">Details for {line.seller?.name}</p>
      {line.sellerNotifiedAt ? (
        <p>
          {line.sellerNotifiedVia === 'AUTO' ? "Shown in the seller's account since" : 'Details sent to the seller on'} {formatReceived(line.sellerNotifiedAt)}
        </p>
      ) : (
        <p className="text-sm text-muted">Copy the details, send them to the seller, then mark them as sent.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <PendingButton type="button" variant="glass" size="sm" pending={copying} pendingLabel="Copying…" onClick={copy}>
          Copy details
        </PendingButton>
        {!line.sellerNotifiedAt && (
          <PendingButton type="button" size="sm" pending={marking} pendingLabel="Saving…" onClick={mark}>
            Mark as sent to the seller
          </PendingButton>
        )}
      </div>
      <div role="status">{copyNote && <p className="text-sm font-semibold">{copyNote}</p>}</div>
      {shown !== null && (
        <Field label="Details to send to the seller">
          {({ id }) => <Textarea id={id} ref={boxRef} readOnly rows={8} value={shown} />}
        </Field>
      )}
    </div>
  );
}

/** The chase note: what was tried so far on an open line. It is kept on the line and shown here again. */
function ChaseNote({ line, onResult }: { line: AdminEnquiryLine; onResult: Result }) {
  const [text, setText] = useState(line.closeNote ?? '');
  const [error, setError] = useState<string | undefined>();
  const [saving, startSaving] = useTransition();
  const inFlight = useRef(false);

  function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(undefined);
    startSaving(async () => {
      let state: EnquiryActionState;
      try {
        state = await saveNote(line.lineId, text);
      } catch {
        state = { error: ENQUIRY_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (state.fields?.note) setError(state.fields.note);
      onResult(state, ENQUIRY_MESSAGES.noteSaved);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <Field label="Chase note" hint="For ESS staff only. What you tried and what happens next." error={error}>
        {({ id, describedBy, invalid }) => (
          <Textarea id={id} rows={2} maxLength={NOTE_MAX} value={text} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => setText(e.target.value)} />
        )}
      </Field>
      <PendingButton type="button" variant="glass" size="sm" className="self-start" pending={saving} pendingLabel="Saving…" onClick={save}>
        Save note
      </PendingButton>
    </div>
  );
}

/**
 * After a sale or "not taken", an outside seller can be stopped from seeing the customer (S14 R2.4). It cannot be undone,
 * so it asks first, with the focus on the way back.
 */
function RemoveCustomer({ lineId, onResult }: { lineId: string; onResult: Result }) {
  const [asking, setAsking] = useState(false);
  const [removing, startRemoving] = useTransition();
  const inFlight = useRef(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  // Also after a failed try: the pressed button was disabled, which drops the focus.
  useEffect(() => {
    if (asking && !removing) noRef.current?.focus();
  }, [asking, removing]);

  function back() {
    if (removing) return;
    setAsking(false);
    requestAnimationFrame(() => openerRef.current?.focus());
  }

  function remove() {
    if (inFlight.current) return;
    inFlight.current = true;
    startRemoving(async () => {
      let state: EnquiryActionState;
      try {
        state = await removeCustomerAction(lineId);
      } catch {
        state = { error: ENQUIRY_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      // A failed try keeps the question open, to try again.
      if (state.ok || state.conflict) setAsking(false);
      onResult(state, ENQUIRY_MESSAGES.removed);
    });
  }

  if (!asking) {
    return (
      <Button ref={openerRef} variant="glass" size="sm" className="max-w-full self-start py-2 text-center whitespace-normal" onClick={() => setAsking(true)}>
        Remove customer details from the seller
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      onKeyDown={(e) => {
        if (e.key === 'Escape') back();
      }}
      className="flex flex-col gap-3 rounded-2xl border border-heat/40 bg-heat/8 p-4"
    >
      <p id={questionId} className="font-semibold">
        {ENQUIRY_MESSAGES.removeQuestion}
      </p>
      <p>{ENQUIRY_MESSAGES.removeLimit}</p>
      <div className="flex flex-wrap gap-3">
        <PendingButton type="button" size="sm" pending={removing} pendingLabel="Removing…" onClick={remove}>
          Yes, remove
        </PendingButton>
        <Button ref={noRef} variant="glass" size="sm" disabled={removing} onClick={back}>
          No, go back
        </Button>
      </div>
    </div>
  );
}

/** Where the line stands: seller, how long it has waited, and the deadlines while it is open. */
function Timing({ line }: { line: AdminEnquiryLine }) {
  const open = isOpen(line);
  const badge = open ? dueLabel(line.due) : null;
  return (
    <div className="flex flex-col gap-1">
      {line.seller && <p className="font-semibold wrap-anywhere">Seller: {line.seller.name}</p>}
      {line.seller && line.seller.status !== 'ACTIVE' && <p className="text-sm font-semibold text-heat-text">Seller status: {sellerStatusLabel(line.seller.status as SellerStatus)}</p>}
      {open && line.waitingSince && <p className="text-sm text-muted tabular-nums">Waiting since {formatReceived(line.waitingSince)}</p>}
      {badge && (
        <p className={`self-start rounded-full px-3 py-1 text-sm font-semibold ${badge.tone === 'escalate' ? 'bg-heat/10 text-heat-text' : 'bg-taxi/30 text-ink'}`}>{badge.text}</p>
      )}
      {open && line.due.handoverDueAt && isOutside(line) && !line.sellerNotifiedAt && <p className="text-sm text-muted tabular-nums">Details due to the seller by {formatReceived(line.due.handoverDueAt)}</p>}
      {line.status === 'QUOTE_PENDING' && line.due.priceDueAt && <p className="text-sm text-muted tabular-nums">Price due by {formatReceived(line.due.priceDueAt)}</p>}
      {line.status === 'QUOTE_PENDING' && line.due.escalateAt && <p className="text-sm text-muted tabular-nums">Escalate from {formatReceived(line.due.escalateAt)}</p>}
    </div>
  );
}

const STATUS_BADGE: Record<string, { text: string; className: string }> = {
  FULFILLED: { text: 'Sold', className: 'bg-cool/10 text-cool [.portal_&]:bg-(--card-solid)' },
  CANCELLED: { text: 'Not taken', className: 'bg-line/60 text-ink' },
};

const linkStyles = 'inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline break-all';

/** The customer to call, with Call and WhatsApp (shown only here, behind sign-in). */
function Customer({ customer }: { customer: AdminEnquiryLine['customer'] }) {
  const tel = telHref(customer.phone);
  const wa = whatsappHref(customer.phone);
  const mobile = normalizeIndianMobile(customer.phone);
  const place = [customer.area, customer.city, customer.pincode].filter(Boolean).join(', ');
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">Customer</p>
      <p className="font-semibold">{customer.name}</p>
      <p className="tabular-nums">{mobile ? `${mobile.slice(0, 5)} ${mobile.slice(5)}` : customer.phone}</p>
      <div className="flex flex-wrap gap-2">
        {tel && (
          <a href={tel} aria-label={`Call ${customer.name}`} className={buttonStyles({ variant: 'glass', size: 'sm' })}>
            <Phone aria-hidden="true" size={18} />
            Call
          </a>
        )}
        {wa && (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`WhatsApp ${customer.name} (opens in a new tab)`}
            className={buttonStyles({ variant: 'glass', size: 'sm' })}
          >
            <MessageCircle aria-hidden="true" size={18} />
            WhatsApp
          </a>
        )}
      </div>
      {customer.email && (
        <a href={`mailto:${customer.email}`} className={linkStyles}>
          {customer.email}
        </a>
      )}
      {place && <p>{place}</p>}
      {customer.message && (
        <div>
          <p className="text-sm text-muted">Message</p>
          <p className="whitespace-pre-line">{customer.message}</p>
        </div>
      )}
    </div>
  );
}

/**
 * One AC line: what was asked for, the customer to call, and what to do next (send a price; mark
 * it sold or not taken; or how it ended). A card on phones; three columns on wide screens.
 */
export function EnquiryRow({ line, onNotice }: { line: AdminEnquiryLine; onNotice?: (n: EnquiryNotice) => void }) {
  const [message, setMessage] = useState<string | null>(null);
  const onResult = useResult(onNotice, setMessage);
  const badge = STATUS_BADGE[line.status];

  return (
    <article aria-label={line.productName} className="p-card rounded-[24px] p-5 text-ink">
      <div className="grid items-start gap-5 lg:grid-cols-2 lg:grid-rows-[auto_1fr] xl:grid-cols-3 xl:grid-rows-none">
        <div className="flex min-w-0 flex-col gap-5 lg:row-span-2 xl:row-span-1">
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="text-lg font-bold">{line.productName}</h3>
            <p className="text-sm text-muted tabular-nums">
              Request <span className="font-semibold text-ink">{line.intakeNumber}</span> · {formatReceived(line.receivedAt)}
            </p>
            <p>Quantity: {line.quantity}</p>
            <p className="tabular-nums">{line.listedPrice !== null ? `Listed at ${formatInr(line.listedPrice)} per AC` : 'No listed price (price on request)'}</p>
            {line.notes && (
              <div>
                <p className="text-sm text-muted">Customer&apos;s note on this AC</p>
                <p>{line.notes}</p>
              </div>
            )}
            <Timing line={line} />
          </div>

          <Customer customer={line.customer} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {badge && <p className={`self-start rounded-full px-3 py-1 text-sm font-semibold ${badge.className}`}>{badge.text}</p>}
          {isOpen(line) && isOutside(line) && <Handover line={line} onResult={onResult} />}
          {line.status === 'QUOTE_PENDING' ? (
            <PriceForm lineId={line.lineId} expectedQuotedAt={priceTimeOf(line)} onResult={onResult} blockedReason={needsHandover(line) ? ENQUIRY_MESSAGES.detailsFirst : undefined} />
          ) : (
            <QuoteSummary line={line} />
          )}
          {line.status === 'QUOTED' && <ChangePrice key={line.quote?.at ?? ''} line={line} onResult={onResult} blockedReason={needsHandover(line) ? ENQUIRY_MESSAGES.detailsFirst : undefined} />}
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 xl:col-start-auto">
          {/* S08: a line can be closed while it still waits for a price, as well as after one was sent */}
          {(line.status === 'QUOTED' || line.status === 'QUOTE_PENDING') && <CloseButtons
              lineId={line.lineId}
              onResult={onResult}
              canSell={!line.seller || line.seller.status === 'ACTIVE' || (line.seller.status === 'SUSPENDED' && line.status === 'QUOTED')}
              chaseNote={Boolean(line.closeNote)}
            />}
          {isOpen(line) && <ChaseNote line={line} onResult={onResult} />}
          {!isOpen(line) && (closeReasonLabel(line.closeReason) || line.closeNote) && (
            <div className="flex flex-col gap-1">
              {closeReasonLabel(line.closeReason) && <p>Reason: {closeReasonLabel(line.closeReason)}</p>}
              {line.closeNote && <p className="whitespace-pre-line">{line.closeNote}</p>}
            </div>
          )}
          {line.customerRemovedAt && <p className="font-semibold">Removed from the seller&apos;s view on {formatReceived(line.customerRemovedAt)}</p>}
          {/* Strictly null: an older PYS sends no field and has no way to remove. */}
          {!isOpen(line) && isOutside(line) && line.sellerNotifiedAt !== null && line.customerRemovedAt === null && <RemoveCustomer lineId={line.lineId} onResult={onResult} />}
          {message && <Problem>{message}</Problem>}
        </div>
      </div>
    </article>
  );
}

/**
 * The lines of one tab. What was just done ("Price sent…", "Marked as sold.") is noted here, above
 * the list, because the line itself moves to another tab once the list refreshes.
 */
export function EnquiryList({ lines, emptyText }: { lines: readonly AdminEnquiryLine[]; emptyText: string }) {
  const [notice, setNotice] = useState<EnquiryNotice | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // The row that was acted on is about to leave this tab: keep keyboard focus on what happened.
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);
  return (
    <div className="flex flex-col gap-4">
      <div role="status">
        {notice?.tone === 'done' && (
          <p ref={noticeRef} tabIndex={-1} className="rounded-2xl bg-cool/10 px-4 py-3 font-semibold text-ink">
            {notice.text}
          </p>
        )}
      </div>
      {notice?.tone === 'problem' && (
        <Alert ref={noticeRef} tabIndex={-1}>
          {notice.text}
        </Alert>
      )}
      {lines.length === 0 ? (
        <p className="p-card rounded-[24px] p-6 text-lg font-bold text-ink">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {lines.map((line) => (
            <li key={line.lineId}>
              <EnquiryRow line={line} onNotice={setNotice} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
