'use client';

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { sendChangeRequest, type CompanyState } from '@/app/seller/actions/company';
import { Alert } from '@/components/admin/alert';
import { PendingButton } from '@/components/admin/pending-button';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { formatReceived } from '@/lib/admin/requests';
import {
  COMPANY_FIELDS,
  COMPANY_TEXT,
  IDENTITY_FIELDS,
  changedCompanyFields,
  companyFieldLabel,
  type ChangeRequest,
  type CompanyChanges,
  type CompanyDetails,
  type CompanyField,
} from '@/lib/seller/company';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';

const UNREACHABLE = 'We could not send your request. Please try again in a minute.';

/** Old → new, one row per field, in words for a screen reader. */
function Changes({ changes }: { changes: ReadonlyArray<{ field: string; from: string | null; to: string | null }> }) {
  return (
    <dl className="flex flex-col gap-3">
      {changes.map((c) => (
        <div key={c.field}>
          <dt className="font-semibold">{companyFieldLabel(c.field)}</dt>
          <dd className="whitespace-pre-line wrap-anywhere">
            <span className="sr-only">Now: </span>
            <span className="text-muted">{c.from || 'Not set'}</span>
            <span aria-hidden="true"> → </span>
            <span className="sr-only">. New: </span>
            <span className="font-semibold">{c.to || 'Not set'}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The open request, or (for the owner of an active seller) the form to send one: edit, see old → new, confirm. Only the
 * fields that were changed are sent.
 */
export function CompanyForm({ company, pending, canRequest }: { company: CompanyDetails; pending: ChangeRequest | null; canRequest: boolean }) {
  const router = useRouter();
  // Only what was typed is kept: every other box follows what ESS holds, also after the page is loaded again.
  const [edits, setEdits] = useState<Partial<Record<CompanyField, string>>>({});
  const values = Object.fromEntries(COMPANY_FIELDS.map((f) => [f.key, edits[f.key] ?? company[f.key] ?? ''])) as Record<CompanyField, string>;
  const [step, setStep] = useState<'edit' | 'confirm' | 'sent'>('edit');
  const [state, setState] = useState<CompanyState>({});
  const [sending, start] = useTransition();
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const reviewRef = useRef<HTMLButtonElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const questionId = useId();
  const formHeading = useRef<HTMLHeadingElement>(null);
  const waitingHeading = useRef<HTMLHeadingElement>(null);
  const reloaded = useRef(false);
  const waiting = pending !== null;

  const changes: CompanyChanges = changedCompanyFields(company, values);
  const checkedAgain = IDENTITY_FIELDS.some((f) => changes[f] !== undefined);

  useEffect(() => {
    if (step === 'confirm') yesRef.current?.focus();
    if (step === 'sent') messageRef.current?.focus();
  }, [step]);
  useEffect(() => {
    if (state.fields) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    else if (state.error) messageRef.current?.focus();
  }, [state]);
  // A read-only refusal takes the form away once the page is loaded again: the focus goes to the sentence that stays.
  useEffect(() => {
    if (!canRequest && state.readOnly) messageRef.current?.focus();
  }, [canRequest, state]);
  useEffect(() => {
    if (waiting && reloaded.current) {
      reloaded.current = false;
      waitingHeading.current?.focus();
    }
  }, [waiting]);

  function review(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (Object.keys(changes).length === 0) {
      setState({ error: COMPANY_TEXT.nothing });
      return;
    }
    setState({});
    setStep('confirm');
  }

  function back() {
    if (sending) return;
    setStep('edit');
    requestAnimationFrame(() => reviewRef.current?.focus());
  }

  function send() {
    if (inFlight.current) return;
    inFlight.current = true;
    // A Reload that brought no waiting request must not take the focus from what this send says.
    reloaded.current = false;
    start(async () => {
      let result: CompanyState;
      try {
        result = await sendChangeRequest(changes);
      } catch {
        result = { error: UNREACHABLE };
      } finally {
        inFlight.current = false;
      }
      // Full page loads: nothing of this seller's stays in the document.
      if (result.authError) return window.location.replace(`${SELLER_LOGIN_PATH}?expired=1`);
      if (result.passwordStep) return window.location.replace(SELLER_PASSWORD_STEP);
      setState(result);
      setStep(result.ok ? 'sent' : 'edit');
      if (result.ok || result.readOnly) router.refresh();
    });
  }

  const sentMessage = step === 'sent' && (
    <p ref={messageRef} tabIndex={-1} role="status" className="rounded-2xl bg-cool/10 px-4 py-3 font-semibold text-ink">
      {COMPANY_TEXT.sent}
    </p>
  );

  if (pending) {
    return (
      <>
        {sentMessage}
        <section aria-labelledby={questionId} className="glass flex flex-col gap-3 rounded-[24px] p-4 text-ink sm:p-5">
          <h2 ref={waitingHeading} tabIndex={-1} id={questionId} className="text-lg font-bold">
            Waiting for ESS
          </h2>
          <p className="text-sm text-muted">Sent on {formatReceived(pending.at)}. Nothing changes until ESS decides.</p>
          <Changes changes={pending.changes} />
        </section>
      </>
    );
  }
  if (step === 'sent') return sentMessage;
  if (!canRequest) {
    return state.readOnly && state.error ? (
      <Alert ref={messageRef} tabIndex={-1}>
        {state.error}
      </Alert>
    ) : null;
  }

  if (step === 'confirm') {
    return (
      <div
        role="group"
        aria-labelledby={questionId}
        onKeyDown={(e) => {
          if (e.key === 'Escape') back();
        }}
        className="glass flex flex-col gap-3 rounded-[24px] p-4 text-ink sm:p-5"
      >
        <h2 id={questionId} className="text-lg font-bold">
          Send these changes to ESS?
        </h2>
        <Changes changes={COMPANY_FIELDS.filter((f) => changes[f.key] !== undefined).map((f) => ({ field: f.key, from: company[f.key], to: changes[f.key] ?? null }))} />
        {checkedAgain && <p className="font-semibold">{COMPANY_TEXT.checkedAgain}</p>}
        <div className="flex flex-wrap gap-3">
          <PendingButton ref={yesRef} type="button" size="sm" pending={sending} pendingLabel="Sending…" onClick={send}>
            Yes, send to ESS
          </PendingButton>
          <Button variant="glass" size="sm" disabled={sending} onClick={back}>
            No, go back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form ref={form} onSubmit={review} noValidate className="glass flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      <h2 ref={formHeading} tabIndex={-1} className="text-lg font-bold">
        Ask ESS for a change
      </h2>
      <p className="text-sm text-muted">Change what is wrong below. ESS checks your request before anything changes.</p>
      {COMPANY_FIELDS.map((f) => (
        <Field key={f.key} label={f.label} error={state.fields?.[f.key]}>
          {({ id, describedBy, invalid }) => {
            const props = {
              id,
              maxLength: f.max,
              value: values[f.key],
              autoComplete: 'off',
              'aria-describedby': describedBy,
              'aria-invalid': invalid || undefined,
              onChange: (e: { target: { value: string } }) => setEdits((v) => ({ ...v, [f.key]: e.target.value })),
            };
            return f.rows ? <Textarea rows={f.rows} {...props} /> : <Input {...props} />;
          }}
        </Field>
      ))}
      {checkedAgain && <p className="font-semibold">{COMPANY_TEXT.checkedAgain}</p>}
      {state.error && (
        <div className="flex flex-col items-start gap-3">
          <Alert ref={messageRef} tabIndex={-1}>
            {state.error}
          </Alert>
          {state.conflict && (
            <Button
              type="button"
              variant="glass"
              size="sm"
              onClick={() => {
                // Start again from what ESS holds now; a request that is waiting takes the focus when it arrives.
                reloaded.current = true;
                setState({});
                setEdits({});
                formHeading.current?.focus();
                router.refresh();
              }}
            >
              Reload
            </Button>
          )}
        </div>
      )}
      <Button ref={reviewRef} type="submit" size="sm" className="self-start">
        Review changes
      </Button>
    </form>
  );
}
