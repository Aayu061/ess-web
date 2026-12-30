'use client';

import { useActionState, useEffect, useId, useRef, useState, useTransition, type FormEvent, type KeyboardEvent, type Ref } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, CircleX, Clock, MessageCircle, Phone, type LucideIcon } from 'lucide-react';
import { closeSellerEnquiry, sendSellerPrice, type SellerEnquiryState } from '@/app/seller/actions/enquiries';
import { Alert } from '@/components/admin/alert';
import { PendingButton } from '@/components/admin/pending-button';
import { useCustomerDetails } from '@/components/seller/fresh-document';
import { Button, buttonStyles } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { ENQUIRY_MESSAGES, NOTE_MAX, closeReasonLabel, telHref, whatsappHref } from '@/lib/admin/enquiries';
import { priceError } from '@/lib/admin/money';
import { formatReceived } from '@/lib/admin/requests';
import { formatInr } from '@/lib/format';
import { normalizeIndianMobile } from '@/lib/request-schema';
import { ENQUIRIES_HEADING_ID, SELLER_CLOSE_REASONS, SELLER_ENQUIRY_TEXT, hasLinkOrPaymentId, type SellerEnquiryLine } from '@/lib/seller/enquiries';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';

/**
 * The seller's enquiry cards (S14 R2.3). A card holds a customer's details: nothing here goes into an address, a page
 * title, the console or browser storage (the Call and WhatsApp links to the customer's own number are the exception).
 */

interface Notice {
  /** reload: the words follow the loading (see SellerEnquiryList). */
  tone: 'done' | 'problem' | 'reload';
  text: string;
}
/** What the list does for its cards: say what happened (the card may leave the tab), and load the list again. */
interface ListActions {
  onNotice: (n: Notice) => void;
  onReload: () => void;
}
type Problem = { text: string; reload?: boolean } | null;

const RELOADING = 'Loading the latest list.';
const RELOADED = 'The list was reloaded.';

/**
 * Turns an action's answer into what the person sees. A success or an account that stopped being active is said above the
 * list and the list is loaded again; anything else stays in the card, with Reload when the card is out of date.
 */
function useOutcome({ onNotice }: ListActions, setProblem: (p: Problem) => void) {
  const router = useRouter();
  return (state: SellerEnquiryState, done: string) => {
    if (state.authError) {
      setProblem({ text: state.error ?? ENQUIRY_MESSAGES.signIn });
      // A full page load, not router.replace: the customer details must not stay in this document.
      window.location.replace(`${SELLER_LOGIN_PATH}?expired=1`);
    } else if (state.passwordStep) {
      setProblem({ text: state.error ?? ENQUIRY_MESSAGES.signIn });
      window.location.replace(SELLER_PASSWORD_STEP);
    } else if (state.ok) {
      setProblem(null);
      onNotice({ tone: 'done', text: state.unchanged ? ENQUIRY_MESSAGES.priceUnchanged : done });
      router.refresh();
    } else if (state.readOnly) {
      onNotice({ tone: 'problem', text: state.error ?? ENQUIRY_MESSAGES.forbidden });
      router.refresh();
    } else if (state.error) {
      setProblem({ text: state.error, reload: Boolean(state.conflict || state.notFound) });
    } else {
      setProblem(null);
    }
  };
}

function PriceForm({
  line,
  actions,
  onSent,
  onCancel,
}: {
  line: SellerEnquiryLine;
  actions: ListActions;
  /** Change price: closes the form after a save. */
  onSent?: () => void;
  onCancel?: () => void;
}) {
  const change = line.quote !== null;
  const initial = { total: line.quote ? String(line.quote.total) : '', note: line.quote?.note ?? '' };
  const [problem, setProblem] = useState<Problem>(null);
  const [checked, setChecked] = useState<{ total?: string; note?: string }>({});
  // What was last sent, so a refused price stays in the box after the form resets.
  const [sent, setSent] = useState(initial);
  const inFlight = useRef(false);
  const totalRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const problemRef = useRef<HTMLParagraphElement>(null);
  const outcome = useOutcome(actions, setProblem);

  const [state, formAction, pending] = useActionState(async (prev: SellerEnquiryState, fd: FormData): Promise<SellerEnquiryState> => {
    let result: SellerEnquiryState;
    try {
      // The price time goes back exactly as PYS sent it (null: no price yet).
      result = await sendSellerPrice(line.lineId, line.quote?.at ?? null, prev, fd);
    } catch {
      result = { error: ENQUIRY_MESSAGES.unreachable };
    } finally {
      inFlight.current = false;
    }
    if (result.ok) onSent?.();
    outcome(result, change ? ENQUIRY_MESSAGES.priceUpdated : ENQUIRY_MESSAGES.priceSent);
    return result;
  }, {});

  // "Change price" was pressed: the focus goes into the form that replaced the button.
  useEffect(() => {
    if (onCancel) totalRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the form opens
  }, []);
  // The button was disabled while sending, which drops the focus: move it to what needs attention.
  useEffect(() => {
    if (state.fields?.total) totalRef.current?.focus();
    else if (state.fields?.note) noteRef.current?.focus();
  }, [state]);
  useEffect(() => {
    if (problem) problemRef.current?.focus();
  }, [problem]);

  function submit(e: FormEvent<HTMLFormElement>) {
    if (pending || inFlight.current) {
      e.preventDefault();
      return;
    }
    const fd = new FormData(e.currentTarget);
    const total = String(fd.get('total') ?? '');
    const note = String(fd.get('note') ?? '').trim();
    const errors = {
      total: priceError(total) ?? undefined,
      note: note.length > NOTE_MAX ? SELLER_ENQUIRY_TEXT.noteTooLong : hasLinkOrPaymentId(note) ? SELLER_ENQUIRY_TEXT.noteBlocked : undefined,
    };
    setChecked(errors);
    setProblem(null);
    if (errors.total || errors.note) {
      e.preventDefault();
      (errors.total ? totalRef : noteRef).current?.focus();
      return;
    }
    inFlight.current = true;
    setSent({ total, note: String(fd.get('note') ?? '') });
  }

  const keep = state.ok ? initial : sent;
  return (
    <form
      action={formAction}
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onCancel && !pending) onCancel();
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      <Field label="Price per AC (incl. GST)" hint="For one AC, GST included, e.g. 40,500." error={checked.total ?? state.fields?.total} required>
        {({ id, describedBy, invalid }) => (
          <Input id={id} ref={totalRef} name="total" inputMode="decimal" autoComplete="off" className="tabular-nums" defaultValue={keep.total} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
        )}
      </Field>
      <Field label="Note for the customer" hint="Optional. No links, email addresses or payment IDs." error={checked.note ?? state.fields?.note}>
        {({ id, describedBy, invalid }) => (
          <Textarea id={id} ref={noteRef} name="note" rows={2} maxLength={NOTE_MAX} defaultValue={keep.note} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
        )}
      </Field>
      <p className="text-sm text-muted">The customer gets this price and note by email.</p>
      <div className="flex flex-wrap gap-3">
        <PendingButton pending={pending} pendingLabel="Sending…" size="sm">
          {change ? 'Send updated price' : 'Send price'}
        </PendingButton>
        {onCancel && (
          <Button type="button" variant="glass" size="sm" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {problem && (
        <ProblemLine
          problem={problem}
          ref={problemRef}
          onReload={() => {
            setProblem(null);
            actions.onReload();
          }}
        />
      )}
    </form>
  );
}

/** A refusal inside a card. Reload loads the list again, so the card shows the latest. */
function ProblemLine({ problem, ref, onReload }: { problem: NonNullable<Problem>; ref: Ref<HTMLParagraphElement>; onReload: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert ref={ref} tabIndex={-1}>
        {problem.text}
      </Alert>
      {problem.reload && (
        <Button type="button" variant="glass" size="sm" onClick={onReload}>
          Reload
        </Button>
      )}
    </div>
  );
}

/** "Change price" for a price already sent. */
function ChangePrice({ line, actions }: { line: SellerEnquiryLine; actions: ListActions }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  if (!open) {
    return (
      <Button ref={openerRef} variant="glass" size="sm" className="self-start" onClick={() => setOpen(true)}>
        Change price
      </Button>
    );
  }
  return (
    <PriceForm
      line={line}
      actions={actions}
      onSent={() => setOpen(false)}
      onCancel={() => {
        setOpen(false);
        requestAnimationFrame(() => openerRef.current?.focus());
      }}
    />
  );
}

type CloseResult = 'SOLD' | 'NOT_TAKEN';
const CLOSE_TEXT: Record<CloseResult, { button: string; question: string; yes: string; done: string }> = {
  SOLD: { button: 'Sold', question: 'Mark as sold?', yes: 'Yes, mark as sold', done: ENQUIRY_MESSAGES.sold },
  NOT_TAKEN: { button: 'Not taken', question: 'Mark as not taken?', yes: 'Yes, mark as not taken', done: ENQUIRY_MESSAGES.notTaken },
};
const CLOSE_RESULTS = Object.keys(CLOSE_TEXT) as CloseResult[];

/** "Sold" and "Not taken", each asking first. "Not taken" needs a reason; "Other" needs a note for ESS. */
function CloseButtons({ lineId, actions }: { lineId: string; actions: ListActions }) {
  const [asking, setAsking] = useState<CloseResult | null>(null);
  const [closing, startClosing] = useTransition();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ reason?: string; note?: string }>({});
  const [problem, setProblem] = useState<Problem>(null);
  const inFlight = useRef(false);
  const questionId = useId();
  const yesRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLSelectElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const problemRef = useRef<HTMLParagraphElement>(null);
  const openers = useRef<Partial<Record<CloseResult, HTMLButtonElement | null>>>({});
  const outcome = useOutcome(actions, setProblem);

  useEffect(() => {
    if (asking === 'SOLD') yesRef.current?.focus();
    if (asking === 'NOT_TAKEN') reasonRef.current?.focus();
  }, [asking]);
  useEffect(() => {
    if (problem) problemRef.current?.focus();
  }, [problem]);

  function back() {
    const from = asking;
    if (closing || !from) return;
    setAsking(null);
    setErrors({});
    requestAnimationFrame(() => openers.current[from]?.focus());
  }

  function close(result: CloseResult) {
    if (inFlight.current) return;
    if (result === 'NOT_TAKEN') {
      if (!reason) {
        setErrors({ reason: SELLER_ENQUIRY_TEXT.chooseReason });
        reasonRef.current?.focus();
        return;
      }
      const tooLong = note.trim().length > NOTE_MAX;
      if (tooLong || (reason === 'OTHER' && !note.trim())) {
        setErrors({ note: tooLong ? SELLER_ENQUIRY_TEXT.noteTooLong : SELLER_ENQUIRY_TEXT.noteForEss });
        noteRef.current?.focus();
        return;
      }
    }
    setErrors({});
    inFlight.current = true;
    startClosing(async () => {
      let state: SellerEnquiryState;
      try {
        state = await closeSellerEnquiry(lineId, result, result === 'NOT_TAKEN' ? { reason, note } : {});
      } catch {
        state = { error: ENQUIRY_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (state.fields?.note) setErrors({ note: state.fields.note });
      // A passing failure keeps the question open, with what was typed, to press again.
      else if (state.ok || state.conflict || state.notFound) setAsking(null);
      outcome(state, CLOSE_TEXT[result].done);
    });
  }

  // An error goes once its field is right.
  function changeReason(value: string) {
    setReason(value);
    // The note's error depends on the reason: another reason may not need one.
    setErrors((e) => ({ reason: value ? undefined : e.reason, note: value === 'OTHER' && !note.trim() ? e.note : undefined }));
  }
  function changeNote(value: string) {
    setNote(value);
    if (value.trim().length <= NOTE_MAX && (reason !== 'OTHER' || value.trim())) setErrors((e) => ({ ...e, note: undefined }));
  }

  const refusal = problem && (
    <ProblemLine
      problem={problem}
      ref={problemRef}
      onReload={() => {
        setProblem(null);
        actions.onReload();
      }}
    />
  );

  if (asking) {
    const text = CLOSE_TEXT[asking];
    return (
      <div
        role="group"
        aria-labelledby={questionId}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === 'Escape') back();
        }}
        className="flex flex-col gap-3 rounded-2xl border border-line p-4"
      >
        <p id={questionId} className="font-semibold">
          {text.question}
        </p>
        {asking === 'NOT_TAKEN' && (
          <>
            <p className="text-sm text-muted">The customer&apos;s details are removed from your account.</p>
            <Field label="Why was it not taken?" error={errors.reason} required>
              {({ id, describedBy, invalid }) => (
                <Select id={id} ref={reasonRef} value={reason} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => changeReason(e.target.value)}>
                  <option value="">Choose a reason</option>
                  {SELLER_CLOSE_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={reason === 'OTHER' ? 'Note for ESS' : 'Note for ESS (optional)'} error={errors.note} required={reason === 'OTHER'}>
              {({ id, describedBy, invalid }) => (
                <Textarea id={id} ref={noteRef} rows={2} maxLength={NOTE_MAX} value={note} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => changeNote(e.target.value)} />
              )}
            </Field>
          </>
        )}
        <div className="flex flex-wrap gap-3">
          <PendingButton ref={yesRef} type="button" size="sm" pending={closing} pendingLabel="Saving…" onClick={() => close(asking)}>
            {text.yes}
          </PendingButton>
          <Button variant="glass" size="sm" disabled={closing} onClick={back}>
            No, go back
          </Button>
        </div>
        {refusal}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        {CLOSE_RESULTS.map((result) => (
          <Button
            key={result}
            ref={(el: HTMLButtonElement | null) => {
              openers.current[result] = el;
            }}
            variant="glass"
            size="sm"
            onClick={() => {
              setReason('');
              setNote('');
              setErrors({});
              setProblem(null);
              setAsking(result);
            }}
          >
            {CLOSE_TEXT[result].button}
          </Button>
        ))}
      </div>
      {refusal}
    </div>
  );
}

/** The customer to call, with Call and WhatsApp. Shown as text; a long street line wraps. */
function Customer({ customer }: { customer: NonNullable<SellerEnquiryLine['customer']> }) {
  const tel = telHref(customer.phone);
  const wa = whatsappHref(customer.phone);
  const mobile = normalizeIndianMobile(customer.phone);
  const place = [customer.area, customer.city, customer.pincode].filter(Boolean).join(', ');
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-sm text-muted">Customer</p>
      <p className="font-semibold wrap-anywhere">{customer.name}</p>
      <p className="tabular-nums">{mobile ? `${mobile.slice(0, 5)} ${mobile.slice(5)}` : customer.phone}</p>
      <div className="flex flex-wrap gap-2">
        {tel && (
          <a href={tel} aria-label={`Call ${customer.name}`} className={buttonStyles({ variant: 'glass', size: 'sm' })}>
            <Phone aria-hidden="true" size={18} />
            Call
          </a>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${customer.name} (opens in a new tab)`} className={buttonStyles({ variant: 'glass', size: 'sm' })}>
            <MessageCircle aria-hidden="true" size={18} />
            WhatsApp
          </a>
        )}
      </div>
      {place && <p className="wrap-anywhere">{place}</p>}
      {customer.message && (
        <div>
          <p className="text-sm text-muted">Message</p>
          <p className="whitespace-pre-line wrap-anywhere">{customer.message}</p>
        </div>
      )}
    </div>
  );
}

function QuoteSummary({ line }: { line: SellerEnquiryLine }) {
  if (!line.quote) return null;
  const { total, note, via } = line.quote;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-lg font-bold tabular-nums">Price sent {formatInr(total)}</p>
      <p className="text-sm text-muted tabular-nums">{line.quantity > 1 ? `Per AC, GST included. For ${line.quantity} ACs: ${formatInr(total * line.quantity)}` : 'Per AC, GST included.'}</p>
      {via === 'STAFF' && <p className="text-sm font-semibold">Price saved by ESS</p>}
      {note && (
        <div className="mt-1">
          <p className="text-sm text-muted">Note shown to the customer</p>
          <p className="wrap-anywhere">{note}</p>
        </div>
      )}
    </div>
  );
}

const STATUS_BADGE: Record<string, { text: string; className: string; icon: LucideIcon }> = {
  FULFILLED: { text: 'Sold', className: 'bg-cool/10 text-cool [.portal_&]:bg-(--card-solid)', icon: CircleCheck },
  CANCELLED: { text: 'Not taken', className: 'bg-line/60 text-ink', icon: CircleX },
};

/** One AC line passed to this seller: what was asked for, the customer to call, and what to do next. */
function SellerEnquiryCard({ line, actions }: { line: SellerEnquiryLine; actions: ListActions }) {
  const badge = STATUS_BADGE[line.status];
  const reason = closeReasonLabel(line.closeReason);
  return (
    <article
      aria-label={`${line.productName}, request ${line.intakeNumber}`}
      // One column; two when the card has room (what was asked and who | what to do); three when it is very wide.
      className="p-card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-[24px] p-4 text-ink sm:p-5 @2xl:grid-cols-[repeat(2,minmax(0,1fr))] @2xl:items-start @2xl:gap-6 @5xl:grid-cols-[repeat(3,minmax(0,1fr))]"
    >
      <div className="flex min-w-0 flex-col gap-4 @5xl:contents">
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-lg font-bold wrap-anywhere">{line.productName}</h2>
          <p className="text-sm text-muted tabular-nums">
            Request <span className="font-semibold text-ink">{line.intakeNumber}</span> · {formatReceived(line.receivedAt)}
          </p>
          {badge && (
            <p className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-sm font-semibold ${badge.className}`}>
              <badge.icon aria-hidden="true" size={15} />
              {badge.text}
            </p>
          )}
          {line.late && (
            <p className="inline-flex items-center gap-1.5 self-start rounded-full bg-heat/10 px-3 py-1 text-sm font-semibold text-heat-text [.portal_&]:bg-(--card-solid)">
              <Clock aria-hidden="true" size={15} />
              Late
            </p>
          )}
          {line.priceDueAt && <p className="text-sm text-muted tabular-nums">Price due by {formatReceived(line.priceDueAt)}</p>}
          <p>Quantity: {line.quantity}</p>
          <p className="tabular-nums">{line.listedPrice !== null ? `Listed at ${formatInr(line.listedPrice)} per AC` : 'No listed price (price on request)'}</p>
          {line.notes && (
            <div>
              <p className="text-sm text-muted">Customer&apos;s note on this AC</p>
              <p className="wrap-anywhere">{line.notes}</p>
            </div>
          )}
        </div>
        {line.customerRemoved ? (
          <p className="text-muted">Customer details were removed by ESS.</p>
        ) : line.customer ? (
          <Customer customer={line.customer} />
        ) : (
          line.status === 'CANCELLED' && <p className="text-muted">Customer details are removed when an enquiry is not taken.</p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4 empty:hidden">
        <QuoteSummary line={line} />
        {reason && <p>Reason: {reason}</p>}
        {line.status === 'QUOTE_PENDING' && <PriceForm line={line} actions={actions} />}
        {/* Keyed by the price time: a newer price closes an open form, which still holds the old one. */}
        {line.status === 'QUOTED' && <ChangePrice key={line.quote?.at ?? ''} line={line} actions={actions} />}
        {(line.status === 'QUOTE_PENDING' || line.status === 'QUOTED') && <CloseButtons lineId={line.lineId} actions={actions} />}
      </div>
    </article>
  );
}

/**
 * The cards of one tab. What was just done is said here, above the list, because a card can leave the tab when the list
 * is loaded again; the focus goes to that message, and Dismiss removes it.
 */
export function SellerEnquiryList({ lines, emptyText }: { lines: readonly SellerEnquiryLine[]; emptyText: string }) {
  const router = useRouter();
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // Stays true until the refreshed list is on the screen.
  const [reloading, startReload] = useTransition();
  useCustomerDetails();
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);
  const actions: ListActions = {
    onNotice: setNotice,
    onReload: () => {
      setNotice({ tone: 'reload', text: '' });
      startReload(() => router.refresh());
    },
  };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {notice && (
        <div className="flex flex-wrap items-center gap-3">
          {notice.tone !== 'problem' ? (
            <p ref={noticeRef} tabIndex={-1} role="status" className="p-say font-semibold text-ink">
              {notice.tone === 'reload' ? (reloading ? RELOADING : RELOADED) : notice.text}
            </p>
          ) : (
            <Alert ref={noticeRef} tabIndex={-1}>
              {notice.text}
            </Alert>
          )}
          <Button
            variant="glass"
            size="sm"
            onClick={() => {
              setNotice(null);
              document.getElementById(ENQUIRIES_HEADING_ID)?.focus();
            }}
          >
            Dismiss
          </Button>
        </div>
      )}
      {lines.length === 0 ? (
        <p className="p-card rounded-[24px] p-6 text-lg font-bold text-ink">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {lines.map((line) => (
            <li key={line.lineId} className="@container min-w-0">
              {/* A card whose status changed starts again, with no half-filled form or old refusal. */}
              <SellerEnquiryCard key={line.status} line={line} actions={actions} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
