'use client';

import { useActionState, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { checkSecondStep, startSecondStep } from '@/app/admin/actions/second-step';
import { Alert } from './alert';

function CodeForm({ next }: { next: string | null }) {
  const [state, action, pending] = useActionState(checkSecondStep, {});
  const [code, setCode] = useState('');
  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Code from your authenticator app">
        {({ id, describedBy, invalid }) => (
          <Input id={id} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={code} onChange={(e) => setCode(e.target.value)} />
        )}
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? 'Checking…' : 'Continue'}
      </Button>
    </form>
  );
}

/** `isSetUp`: only the code is asked. Otherwise the set-up, which starts when the person presses Start. */
export function SecondStepForm({ isSetUp, next }: { isSetUp: boolean; next: string | null }) {
  const [state, start, pending] = useActionState(startSecondStep, {});
  if (isSetUp) {
    return (
      <>
        <CodeForm next={next} />
        <p className="mt-4 text-sm text-muted">Lost your phone? Ask the person who looks after the system.</p>
      </>
    );
  }
  if (state.setUp) {
    return (
      <div className="flex flex-col gap-4">
        <p>1. Scan this picture with the app.</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- a picture made for this person, not a file */}
        <img src={state.setUp.picture} alt="Picture to scan with the authenticator app" width={224} height={224} className="p-scan self-center" />
        <p className="text-sm text-muted">
          On the same phone? Type this key into the app instead: <code className="break-all select-all text-ink">{state.setUp.key}</code>
        </p>
        <p>2. Type the 6 numbers that the app shows.</p>
        <CodeForm next={next} />
      </div>
    );
  }
  return (
    <form action={start} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <p>The second step protects your account with a code from your phone.</p>
      <p>Install an authenticator app on your phone (for example Google Authenticator), then press Start.</p>
      <p className="text-sm text-muted">If you are signed in somewhere else, you will have to sign in there again.</p>
      {state.error && <Alert>{state.error}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? 'Starting…' : 'Start'}
      </Button>
    </form>
  );
}
