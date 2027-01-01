'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { changeSellerStatusAction, recordVerificationAction, type SellerActionState } from '@/app/admin/actions/sellers';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { handleAdminAccess } from '@/lib/admin/access-redirect';
import {
  ACTION_TARGET,
  SELLER_MESSAGES,
  isStatusAction,
  missingLabel,
  needsReason,
  sellerActions,
  toVerificationBody,
  type AdminSeller,
  type StatusAction,
  type VerificationFieldErrors,
} from '@/lib/admin/sellers';
import { cn } from '@/lib/cn';
import { PendingButton } from './pending-button';

type Note = { tone: 'done' | 'problem'; text: string };

/**
 * What the ESS Admin checked before approving a seller: the GST portal status and legal name, and
 * how the phone number on record was confirmed. Who recorded it and when come from the session
 * (PYS), never from this form. Changing the seller's legal name, GSTIN or address later clears it.
 */
export function SellerVerificationForm({ seller }: { seller: AdminSeller }) {
  const router = useRouter();
  const [portalActive, setPortalActive] = useState(false);
  const [legalNameSeen, setLegalNameSeen] = useState('');
  const [phoneConfirmedVia, setPhoneConfirmedVia] = useState('');
  const [checkedOn, setCheckedOn] = useState('');
  const [note, setNote] = useState('');
  const [fields, setFields] = useState<VerificationFieldErrors>({});
  const [result, setResult] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || inFlight.current) return;
    const values = { portalActive, legalNameSeen, phoneConfirmedVia, checkedOn, note };
    const check = toVerificationBody(values);
    setResult(null);
    if (!check.ok) {
      setFields(check.fields);
      return;
    }
    setFields({});
    inFlight.current = true;
    startTransition(async () => {
      let state: SellerActionState;
      try {
        state = await recordVerificationAction(seller.id, values);
      } catch {
        state = { error: SELLER_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (handleAdminAccess(router, state)) {
        setResult({ tone: 'problem', text: state.authError ? SELLER_MESSAGES.signIn : SELLER_MESSAGES.forbidden });
        return;
      }
      if (state.ok) {
        setResult({ tone: 'done', text: 'Verification recorded.' });
        setPortalActive(false);
        setLegalNameSeen('');
        setPhoneConfirmedVia('');
        setCheckedOn('');
        setNote('');
        router.refresh();
        return;
      }
      if (state.fields) setFields(state.fields as VerificationFieldErrors);
      setResult({ tone: 'problem', text: state.error ?? (state.problems?.join(' ') || SELLER_MESSAGES.checkFields) });
    });
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Record verification" className="p-card flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      <h2 className="text-xl font-bold">Record verification</h2>
      <p className="text-muted">Check the vendor on the GST portal and by phone, then record what you saw. This replaces any earlier verification.</p>
      <div className="flex flex-col gap-1.5">
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-line px-3 py-2.5 has-checked:border-cool">
          <input
            type="checkbox"
            name="portalActive"
            checked={portalActive}
            onChange={(e) => setPortalActive(e.target.checked)}
            aria-invalid={fields.portalStatus ? true : undefined}
            aria-describedby={fields.portalStatus ? 'portal-status-error' : undefined}
            className="mt-0.5 h-6 w-6 shrink-0 accent-[var(--cool)]"
          />
          <span className="font-semibold">The GST portal shows this GSTIN as Active</span>
        </label>
        {fields.portalStatus && (
          <p id="portal-status-error" className="text-sm font-semibold text-heat-text">
            {fields.portalStatus}
          </p>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Legal name seen on the GST portal" error={fields.legalNameSeen}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} maxLength={200} value={legalNameSeen} onChange={(e) => setLegalNameSeen(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
          )}
        </Field>
        <Field label="How the phone number on record was confirmed" hint="For example: called the number and spoke to the owner." error={fields.phoneConfirmedVia}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} maxLength={200} value={phoneConfirmedVia} onChange={(e) => setPhoneConfirmedVia(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
          )}
        </Field>
        <Field label="Date checked (optional)" hint="Leave blank for today." error={fields.checkedOn}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} type="date" value={checkedOn} onChange={(e) => setCheckedOn(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
          )}
        </Field>
      </div>
      <Field label="Note (optional)" error={fields.note}>
        {({ id, describedBy, invalid }) => (
          <Textarea id={id} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
        )}
      </Field>
      {result && !pending && (
        <p role={result.tone === 'done' ? 'status' : 'alert'} className={cn('font-semibold', result.tone === 'done' ? 'text-cool' : 'text-heat-text')}>
          {result.text}
        </p>
      )}
      <PendingButton pending={pending} pendingLabel="Recording…" className="self-start">
        Record verification
      </PendingButton>
    </form>
  );
}

const BUTTON_LABEL: Record<StatusAction, string> = { activate: 'Activate', reject: 'Reject', suspend: 'Suspend', reactivate: 'Reactivate', retry: 'Reopen for review' };
const CONFIRM_LABEL: Record<StatusAction, string> = {
  activate: 'Yes, activate',
  reject: 'Yes, reject',
  suspend: 'Yes, suspend',
  reactivate: 'Yes, reactivate',
  retry: 'Yes, reopen',
};
const CONFIRM_TEXT: Record<StatusAction, (name: string) => string> = {
  activate: (n) => `Activate ${n}? Its products can then be listed in the shop.`,
  reject: (n) => `Reject ${n}? It can be reopened for review later.`,
  suspend: (n) => `Suspend ${n}? Its products stop being listed in the shop.`,
  reactivate: (n) => `Reactivate ${n}? Its products can be listed in the shop again.`,
  retry: (n) => `Reopen ${n} for review?`,
};

/**
 * The status buttons this person may use (sellerActions), each asking first, on the page, with
 * the seller's name. Reject and suspend need a reason. What is still missing before activation
 * comes from PYS (`missingForActivation`) and is listed next to Activate; if PYS still refuses,
 * its field messages are shown here too.
 */
export function SellerStatusActions({ seller, roles }: { seller: AdminSeller; roles: readonly string[] }) {
  const router = useRouter();
  const actions = sellerActions(seller, roles).filter(isStatusAction);
  const [confirming, setConfirming] = useState<StatusAction | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [result, setResult] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);

  if (actions.length === 0) return null;
  const activating = actions.includes('activate') || actions.includes('reactivate');
  const missing = activating ? seller.missingForActivation : [];

  function ask(a: StatusAction) {
    setConfirming(a);
    setReason('');
    setReasonError(null);
    setProblems([]);
    setResult(null);
  }

  function confirm(a: StatusAction) {
    if (pending || inFlight.current) return;
    if (needsReason(a) && reason.trim() === '') {
      setReasonError(SELLER_MESSAGES.reason);
      return;
    }
    setReasonError(null);
    setProblems([]);
    inFlight.current = true;
    startTransition(async () => {
      let state: SellerActionState;
      try {
        state = await changeSellerStatusAction(seller.id, a, reason);
      } catch {
        state = { error: SELLER_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (handleAdminAccess(router, state)) {
        setResult({ tone: 'problem', text: state.authError ? SELLER_MESSAGES.signIn : SELLER_MESSAGES.forbidden });
        return;
      }
      if (state.ok) {
        setConfirming(null);
        setResult({ tone: 'done', text: `${seller.name}: now ${ACTION_TARGET[a] === 'ACTIVE' ? 'active' : ACTION_TARGET[a] === 'PENDING_REVIEW' ? 'pending review' : ACTION_TARGET[a].toLowerCase()}.` });
        router.refresh();
        return;
      }
      if (state.fields?.reason) setReasonError(state.fields.reason);
      setProblems([...(state.problems ?? []), ...Object.entries(state.fields ?? {}).filter(([k]) => k !== 'reason').map(([, m]) => String(m))]);
      if (state.error) setResult({ tone: 'problem', text: state.error });
      else if (!state.fields && !state.problems) setResult({ tone: 'problem', text: SELLER_MESSAGES.unreachable });
    });
  }

  return (
    <section aria-label="Status" className="p-card flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      <h2 className="text-xl font-bold">Status</h2>
      {missing.length > 0 && (
        <div role="region" aria-labelledby="missing-h" className="rounded-2xl border border-line p-3">
          <p id="missing-h" className="font-semibold">
            Before this vendor can be activated
          </p>
          <ul className="mt-1 list-disc pl-6 text-muted">
            {missing.map((m) => (
              <li key={m}>{missingLabel(m)}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {actions.map((a) => (
          <Button key={a} variant={a === 'activate' || a === 'reactivate' ? 'taxi' : 'glass'} size="sm" disabled={pending} aria-pressed={confirming === a || undefined} onClick={() => ask(a)}>
            {BUTTON_LABEL[a]}
          </Button>
        ))}
      </div>
      {confirming && (
        <div role="group" aria-label={`Confirm: ${BUTTON_LABEL[confirming]}`} className="rounded-2xl border border-heat/40 bg-heat/8 p-3">
          <p className="font-semibold break-words">{CONFIRM_TEXT[confirming](seller.name)}</p>
          <div className="mt-3">
            <Field label={needsReason(confirming) ? 'Reason' : 'Reason (optional)'}>
              {({ id, describedBy }) => (
                <Textarea
                  id={id}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  aria-describedby={[describedBy, reasonError ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}
                  aria-invalid={reasonError ? true : undefined}
                />
              )}
            </Field>
            {reasonError && (
              <p role="alert" className="mt-1.5 text-sm font-semibold text-heat-text">
                {reasonError}
              </p>
            )}
          </div>
          {problems.length > 0 && (
            <ul role="alert" className="mt-3 list-disc pl-6 font-semibold text-heat-text">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <PendingButton type="button" size="sm" pending={pending} pendingLabel="Saving…" onClick={() => confirm(confirming)}>
              {CONFIRM_LABEL[confirming]}
            </PendingButton>
            <Button variant="glass" size="sm" disabled={pending} onClick={() => setConfirming(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {result && !pending && (
        <p role={result.tone === 'done' ? 'status' : 'alert'} className={cn('font-semibold', result.tone === 'done' ? 'text-cool' : 'text-heat-text')}>
          {result.text}
        </p>
      )}
    </section>
  );
}
