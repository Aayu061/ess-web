'use client';

import { useActionState, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Alert } from '@/components/admin/alert';
import { SlowNote } from '@/components/admin/slow-note';
import { SELLER_PRIVACY_PATH } from '@/lib/seller/gate';
import { SELLER_PRIVACY_PUBLISHED } from '@/lib/seller/privacy-published';
import { passwordProblem } from '@/lib/seller/messages';
import { sellerSignIn, setSellerPassword, verifyWelcomeLink, type SellerFormState } from '@/app/seller/actions/auth';

export function SellerCard({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="p-card rounded-[30px] p-6 text-ink sm:p-8">
      <h1 className="text-2xl font-bold">{title}</h1>
      {intro && <p className="mt-2 text-muted">{intro}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

/** The Server Action is the form's own `action`: a tap before the script loads is still a POST (typed details never reach the address bar). */
function useCheckedAction(action: (prev: SellerFormState, fd: FormData) => Promise<SellerFormState>) {
  const [state, formAction, pending] = useActionState(action, {});
  const guard = (e: FormEvent<HTMLFormElement>, ok: boolean) => {
    if (!ok || pending) e.preventDefault();
  };
  return { state, pending, formAction, guard };
}

export function SellerLoginForm({ configured, next, expired = false, notice = null }: { configured: boolean; next: string | null; expired?: boolean; notice?: string | null }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const { state, pending, formAction, guard } = useCheckedAction(sellerSignIn);

  function submit(e: FormEvent<HTMLFormElement>) {
    const found = {
      email: email.trim() ? undefined : 'Enter your email address.',
      password: password ? undefined : 'Enter your password.',
    };
    setErrors(found);
    guard(e, !found.email && !found.password);
  }

  return (
    <SellerCard title="Sign in to the seller area" intro="Use the email and password you set when ESS invited you.">
      {!configured ? (
        <p role="status" className="rounded-2xl bg-cool/10 px-4 py-3 text-sm font-semibold text-ink">
          Sign-in isn&apos;t set up yet. Please ask the person who looks after the website.
        </p>
      ) : (
        <form action={formAction} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {next && <input type="hidden" name="next" value={next} />}
          {notice && (
            <p role="status" className="rounded-2xl bg-cool/10 px-4 py-3 text-sm font-semibold text-ink">
              {notice}
            </p>
          )}
          {expired && !notice && (
            <p role="status" className="rounded-2xl bg-cool/10 px-4 py-3 text-sm font-semibold text-ink">
              Please sign in again.
            </p>
          )}
          <Field label="Email" error={errors.email}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} name="email" type="email" autoComplete="username" inputMode="email" spellCheck={false} aria-describedby={describedBy} aria-invalid={invalid || undefined} value={email} onChange={(e) => setEmail(e.target.value)} />
            )}
          </Field>
          <Field label="Password" error={errors.password}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} name="password" type="password" autoComplete="current-password" aria-describedby={describedBy} aria-invalid={invalid || undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
          {state.error && <Alert>{state.error}</Alert>}
          <div className="flex flex-col">
            <Button type="submit" disabled={pending}>
              {pending ? 'Signing in…' : 'Sign in'}
            </Button>
            <SlowNote waiting={pending} />
          </div>
        </form>
      )}
      {/* A new tab: a full page load would empty the form. */}
      {SELLER_PRIVACY_PUBLISHED && (
        <a href={SELLER_PRIVACY_PATH} target="_blank" rel="noopener noreferrer" aria-label="Seller privacy notice (opens in a new tab)" className="mt-4 inline-flex min-h-11 items-center text-cool underline-offset-4 hover:underline">
          Seller privacy notice
        </a>
      )}
    </SellerCard>
  );
}

/**
 * The invite link's last step. The link only holds the token; nothing is used up until the person taps "Continue", so a
 * mail scanner that opens the link does not spend it. The fields are posted to the server, never put in an address.
 */
export function WelcomeLinkForm({ tokenHash }: { tokenHash: string }) {
  const { state, pending, formAction } = useCheckedAction(verifyWelcomeLink);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value="recovery" />
      {state.error && <Alert>{state.error}</Alert>}
      <Button type="submit" disabled={pending}>
        {pending ? 'Opening…' : 'Continue'}
      </Button>
    </form>
  );
}

export function SellerPasswordForm() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const { state, pending, formAction, guard } = useCheckedAction(setSellerPassword);

  function submit(e: FormEvent<HTMLFormElement>) {
    const problem = passwordProblem(password);
    const found = {
      password: problem ?? undefined,
      confirm: !problem && confirm !== password ? 'The two passwords do not match.' : undefined,
    };
    setErrors(found);
    guard(e, !found.password && !found.confirm);
  }

  return (
    <form action={formAction} onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="New password" hint="10 to 72 characters." error={errors.password}>
        {({ id, describedBy, invalid }) => (
          <Input id={id} name="password" type="password" autoComplete="new-password" aria-describedby={describedBy} aria-invalid={invalid || undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
        )}
      </Field>
      <Field label="Type it again" error={errors.confirm}>
        {({ id, describedBy, invalid }) => (
          <Input id={id} name="confirm" type="password" autoComplete="new-password" aria-describedby={describedBy} aria-invalid={invalid || undefined} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        )}
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      <p className="text-sm text-muted">
        By continuing you confirm that you have read the{' '}
        <a href={SELLER_PRIVACY_PATH} target="_blank" rel="noopener noreferrer" aria-label="seller privacy notice (opens in a new tab)" className="text-cool underline underline-offset-4">
          seller privacy notice
        </a>
        .
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save password'}
      </Button>
    </form>
  );
}

/** A plain form post to /seller/sign-out (like the admin one). The menu styles the button. */
export function SellerSignOutForm({ children }: { children: ReactNode }) {
  return (
    <form method="post" action="/seller/sign-out">
      <button type="submit">{children}</button>
    </form>
  );
}
