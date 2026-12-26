'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { ConsentFields, type ConsentValue } from './consent-fields';
import { startsOverAfterSend, useRequestSubmit } from './use-request-submit';
import { NEW_AC_SUBJECT, NEW_AC_TOPIC } from '@/lib/shop-mode';

export interface PersonValue {
  name: string;
  phone: string;
  email: string;
}

/** Name, mobile and email: the same three fields on every form. */
export function PersonFields({ value, onChange, errors }: { value: PersonValue; onChange: (v: PersonValue) => void; errors: Record<string, string> }) {
  return (
    <>
      <Field label="Your name" required error={errors['contact.name']}>
        {({ id, describedBy, invalid }) => <Input id={id} autoComplete="name" aria-describedby={describedBy} aria-invalid={invalid || undefined} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />}
      </Field>
      <Field label="Mobile number" required error={errors['contact.phone']}>
        {({ id, describedBy, invalid }) => (
          <Input id={id} type="tel" inputMode="tel" autoComplete="tel" className="tabular" aria-describedby={describedBy} aria-invalid={invalid || undefined} value={value.phone} onChange={(e) => onChange({ ...value, phone: e.target.value })} />
        )}
      </Field>
      <div className="sm:col-span-2">
        <Field label="Email (optional)" error={errors['contact.email']}>
          {({ id, describedBy, invalid }) => <Input id={id} type="email" autoComplete="email" aria-describedby={describedBy} aria-invalid={invalid || undefined} value={value.email} onChange={(e) => onChange({ ...value, email: e.target.value })} />}
        </Field>
      </div>
    </>
  );
}

export const EMPTY_PERSON: PersonValue = { name: '', phone: '', email: '' };
export const EMPTY_CONSENT: ConsentValue = { privacy: false, marketing: false, hp: '' };

/** First line of the message for /contact?topic=new-ac ("Ask us about a new AC"); the visitor can edit it. */
export const NEW_AC_PREFILL = `${NEW_AC_SUBJECT}

`;

/**
 * A message the customer has typed is never replaced. Next keeps one form for every model, so the line for a newly
 * chosen model is added under their words; an emptied box takes the prefill again.
 */
function withModel(typed: string | null, line: string): string | null {
  if (!typed?.trim()) return null;
  return typed.includes(line.trim()) ? typed : `${typed.replace(/\n*$/, '\n')}${line}`;
}

// The address's ?topic and ?model, read in the browser only (the server page is cached without the query, so it
// renders the plain form and the browser fills in the message after hydration). Read again whenever the form is drawn
// or shown again, so a page Next kept hidden follows the address it is opened at.
const noSubscribe = () => () => {};
const addressQuery = () => window.location.search;
const onServer = () => '';

/**
 * The prefill for "New AC" questions: "New AC Enquiry", and for "Ask for a price" on a listed model (&model=<id>) the
 * line naming it. Only an id in the list is used, and nothing from the address is ever shown. The list is loaded only
 * then, so it stays out of the /contact page's first load. `onModel` gets the line when the address turns to another
 * model and the customer had already typed something by then; words typed while the list is still loading just win.
 */
function usePrefill(typed: boolean, onModel: (line: string) => void): string {
  const query = new URLSearchParams(useSyncExternalStore(noSubscribe, addressQuery, onServer));
  const newAc = query.get('topic') === NEW_AC_TOPIC;
  const modelId = newAc ? query.get('model') : null;
  const [asked, setAsked] = useState<{ id: string; line: string } | null>(null);
  const told = useRef<string | null>(null);
  const hasTyped = useRef(typed);
  // Kept above the effect below, which must see the latest value without running again for each letter.
  useEffect(() => {
    hasTyped.current = typed;
  }, [typed]);
  useEffect(() => {
    if (!modelId) return;
    let wanted = true;
    const hadWords = hasTyped.current;
    import('@/lib/ac-models')
      .then(({ acModelById, acModelPriceMessage }) => {
        const model = acModelById(modelId);
        if (!wanted || !model) return;
        const line = acModelPriceMessage(model);
        setAsked({ id: modelId, line });
        if (hadWords && told.current !== modelId) onModel(line);
        told.current = modelId;
      })
      // Not loaded (weak connection): the plain "New AC Enquiry" stays and the visitor writes the model.
      .catch(() => {});
    return () => {
      wanted = false;
    };
  }, [modelId, onModel]);
  if (!newAc) return '';
  return NEW_AC_PREFILL + (asked && asked.id === modelId ? asked.line : '');
}

/**
 * "Send us a message" on /contact; lands in the PYS approval inbox as a CONTACT request. Opened from "Ask us about a
 * new AC" or "Ask for a price" (?topic=new-ac), the message is filled in: the same message field, nothing new collected.
 */
function ContactFields({ startOver }: { startOver: () => void }) {
  const submit = useRequestSubmit(undefined, startOver);
  const [person, setPerson] = useState<PersonValue>(EMPTY_PERSON);
  // null until the visitor types: until then the message is the prefill (or empty).
  const [typed, setMessage] = useState<string | null>(null);
  const addModel = useCallback((line: string) => setMessage((now) => withModel(now, line)), []);
  const prefill = usePrefill(typed !== null, addModel);
  const message = typed ?? prefill;
  const [consent, setConsent] = useState<ConsentValue>(EMPTY_CONSENT);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit.send((ref) => ({
      kind: 'CONTACT',
      ref,
      contact: person,
      message,
      consent: { privacy: consent.privacy as true, marketing: consent.marketing },
      hp: consent.hp,
      elapsedMs: submit.elapsedMs(),
    }));
  }

  if (submit.state === 'done' && submit.result) {
    return (
      <p role="status" className="pop-in rounded-2xl bg-cool/10 p-5 font-semibold text-ink">
        {`Message sent. Your reference is ${submit.result.trackingCode}. We'll reply within our opening hours.`}
      </p>
    );
  }

  const f = submit.fields;
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <PersonFields value={person} onChange={setPerson} errors={f} />
      <div className="sm:col-span-2">
        <Field label="Message" required error={f.message}>
          {({ id, describedBy, invalid }) => <Textarea id={id} maxLength={2000} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={message} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
      </div>
      <div className="sm:col-span-2">
        <ConsentFields value={consent} onChange={setConsent} error={f['consent.privacy']} />
      </div>
      {submit.error && (
        <p role="alert" className="rounded-2xl bg-heat/10 px-4 py-3 text-sm font-semibold text-heat-text sm:col-span-2">
          {submit.error}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" size="md" disabled={submit.state === 'sending'}>
          {submit.state === 'sending' ? 'Sending… this can take up to a minute' : 'Send message'}
        </Button>
      </div>
    </form>
  );
}

export const ContactForm = startsOverAfterSend(ContactFields);
