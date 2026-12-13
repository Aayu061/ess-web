'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createSellerAction, updateSellerAction, type SellerActionState } from '@/app/admin/actions/sellers';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { handleAdminAccess } from '@/lib/admin/access-redirect';
import {
  EMPTY_SELLER_FORM,
  SELLER_MESSAGES,
  changedSellerFields,
  sellerToForm,
  toSellerBody,
  type AdminSeller,
  type SellerField,
  type SellerFieldErrors,
  type SellerFormValues,
} from '@/lib/admin/sellers';
import { cn } from '@/lib/cn';
import { PendingButton } from './pending-button';

/** Adding from a dealer request: the request id (it only picks the PYS route) and the values to start from. */
export type FromRequest = { intakeId: string; initial: Partial<SellerFormValues> };
type Props = { mode: 'create'; fromRequest?: FromRequest } | { mode: 'edit'; seller: AdminSeller };
type Note = { tone: 'done' | 'problem'; text: string };

/**
 * Add a seller, or change one. The seller code is chosen once, when adding (PYS refuses to change
 * it later). PYS checks every value; its messages come back by field. When another seller already
 * has the GSTIN, the form asks first and only then sends again with the confirmation.
 */
export function SellerForm(props: Props) {
  const router = useRouter();
  const edit = props.mode === 'edit';
  const seller = props.mode === 'edit' ? props.seller : null;
  const [values, setValues] = useState<SellerFormValues>(seller ? sellerToForm(seller) : { ...EMPTY_SELLER_FORM, ...(props.mode === 'create' ? props.fromRequest?.initial : undefined) });
  const intakeId = props.mode === 'create' ? props.fromRequest?.intakeId : undefined;
  const [fields, setFields] = useState<SellerFieldErrors>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [note, setNote] = useState<Note | null>(null);
  const [duplicate, setDuplicate] = useState<string[] | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (name: SellerField) => (e: { target: { value: string } }) => {
    // The "save anyway" question was about the GSTIN as it was; a new GSTIN needs a new answer.
    if (name === 'gstin') setDuplicate(null);
    setValues((v) => ({ ...v, [name]: e.target.value }));
  };
  const focusFirstInvalid = () => requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

  function send(confirmDuplicateGstin: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setNote(null);
    setProblems([]);
    setFields({});
    startTransition(async () => {
      let state: SellerActionState;
      try {
        state = seller ? await updateSellerAction(seller.id, changedSellerFields(seller, values), confirmDuplicateGstin) : await createSellerAction(values, confirmDuplicateGstin, intakeId);
      } catch {
        // A successful "add" ends in a redirect, which Next handles; anything else is a failed call.
        state = { error: SELLER_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (handleAdminAccess(router, state)) {
        setNote({ tone: 'problem', text: state.authError ? SELLER_MESSAGES.signIn : SELLER_MESSAGES.forbidden });
        return;
      }
      if (state.duplicateGstin) {
        setDuplicate(state.duplicateGstin.sellerCodes);
        return;
      }
      setDuplicate(null);
      if (state.ok) {
        if (state.seller) setValues(sellerToForm(state.seller));
        setNote({ tone: 'done', text: 'Saved.' });
        router.refresh();
        return;
      }
      if (state.fields) setFields(state.fields);
      if (state.problems) setProblems(state.problems);
      setNote({ tone: 'problem', text: state.error ?? (state.fields || state.problems ? SELLER_MESSAGES.checkFields : SELLER_MESSAGES.unreachable) });
      if (state.fields) focusFirstInvalid();
    });
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || inFlight.current) return;
    const sending = seller ? changedSellerFields(seller, values) : values;
    if (seller && Object.keys(sending).length === 0) {
      setFields({});
      setProblems([]);
      setDuplicate(null);
      setNote({ tone: 'done', text: SELLER_MESSAGES.nothingToSave });
      return;
    }
    const check = toSellerBody(sending, edit ? 'update' : 'create');
    if (!check.ok) {
      setFields(check.fields);
      setNote({ tone: 'problem', text: SELLER_MESSAGES.checkFields });
      focusFirstInvalid();
      return;
    }
    setDuplicate(null);
    send(false);
  }

  const text = (name: SellerField, label: string, extra: { hint?: string; required?: boolean; max?: number; type?: string; inputMode?: 'tel' | 'email' } = {}) => (
    <Field label={label} hint={extra.hint} error={fields[name]} required={extra.required}>
      {({ id, describedBy, invalid }) => (
        <Input
          id={id}
          name={name}
          type={extra.type ?? 'text'}
          inputMode={extra.inputMode}
          autoComplete="off"
          maxLength={extra.max}
          value={values[name]}
          onChange={set(name)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
        />
      )}
    </Field>
  );

  const area = (name: SellerField, label: string, max: number, hint?: string) => (
    <Field label={label} hint={hint} error={fields[name]}>
      {({ id, describedBy, invalid }) => (
        <Textarea id={id} name={name} maxLength={max} value={values[name]} onChange={set(name)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
      )}
    </Field>
  );

  const clearsVerification = edit && seller && !seller.isFirstParty;

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-label={edit ? 'Seller details' : 'New seller'} className="glass flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      {!edit && text('sellerCode', 'Seller code', { required: true, max: 31, hint: 'Short and fixed once added, like ACME-PUNE. Capital letters, digits and dashes.' })}
      <div className="grid gap-4 md:grid-cols-2">
        {text('legalName', 'Legal name', { required: true, max: 200, hint: clearsVerification ? 'Changing the legal name, GSTIN or address clears the verification.' : undefined })}
        {text('tradeName', 'Trade name', { max: 200, hint: 'The name shoppers see. Leave blank to use the legal name.' })}
        {text('gstin', 'GSTIN', { max: 15, hint: '15 characters. PYS checks the format and state code.' })}
        {text('agreementAcceptedOn', 'Agreement accepted on', { type: 'date', hint: 'The date the seller accepted the marketplace agreement.' })}
        {text('phone', 'Phone', { max: 20, inputMode: 'tel' })}
        {text('email', 'Email', { max: 254, inputMode: 'email' })}
      </div>
      {area('address', 'Address', 500)}
      <div className="grid gap-4 md:grid-cols-3">
        {text('grievanceOfficerName', 'Grievance officer name', { max: 120 })}
        {text('grievanceOfficerEmail', 'Grievance officer email', { max: 254, inputMode: 'email' })}
        {text('grievanceOfficerPhone', 'Grievance officer phone', { max: 20, inputMode: 'tel' })}
      </div>
      {area('returnPolicy', 'Return policy', 2000, 'Shown to shoppers on the seller\u2019s products.')}

      {problems.length > 0 && (
        <ul role="alert" className="list-disc pl-6 font-semibold text-heat-text">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {duplicate && (
        <div role="group" aria-label="Duplicate GSTIN" className="rounded-2xl border border-heat/40 bg-heat/8 p-3">
          <p className="font-semibold break-words">
            Another seller already has this GSTIN{duplicate.length > 0 ? ` (${duplicate.join(', ')})` : ''}. Save it anyway?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <PendingButton type="button" size="sm" pending={pending} pendingLabel="Saving…" onClick={() => send(true)}>
              Save anyway
            </PendingButton>
            <Button variant="glass" size="sm" disabled={pending} onClick={() => setDuplicate(null)}>
              Change the GSTIN
            </Button>
          </div>
        </div>
      )}
      {note && !pending && (
        <p role={note.tone === 'done' ? 'status' : 'alert'} className={cn('font-semibold', note.tone === 'done' ? 'text-cool' : 'text-heat-text')}>
          {note.text}
        </p>
      )}
      <PendingButton pending={pending} pendingLabel="Saving…" className="self-start">
        {edit ? 'Save changes' : 'Add seller'}
      </PendingButton>
    </form>
  );
}
