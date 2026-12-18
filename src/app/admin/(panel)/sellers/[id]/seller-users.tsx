'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { inviteSellerUser, reissueSellerAccess, revokeSellerUser, type SellerUserActionState } from '@/app/admin/actions/seller-users';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { PendingButton } from '@/components/admin/pending-button';
import { handleAdminAccess } from '@/lib/admin/access-redirect';
import {
  SELLER_MESSAGES,
  SELLER_USER_MESSAGES,
  sellerUserStateLabel,
  toSellerUserInviteBody,
  type SellerUserFieldErrors,
  type SellerUserRole,
  type SellerUserView,
} from '@/lib/admin/sellers';
import { cn } from '@/lib/cn';

type Note = { tone: 'done' | 'problem'; text: string };

/** The one-time link, kept in this component's memory only. Never in an address, cookie, storage or log. */
interface ShownLink {
  userId: string;
  name: string;
  email: string;
  role: SellerUserRole;
  url: string;
  expiresAt: string;
}

const ROLE_LABEL: Record<SellerUserRole, string> = { OWNER: 'Owner', MEMBER: 'Member' };

/** Which confirm is open: Reissue access (ends the password and sessions) or Remove access. */
type Confirming = { id: string; action: 'reissue' | 'revoke' } | null;

/**
 * Seller users on the admin seller page (ESS Admin only; the page does not render this for anyone else).
 * Invite, Reissue access and Remove access (both ask first). The link PYS returns is shown once, with a Copy button.
 * `loadFailed`: the list could not be read (for example on the refresh after an invite). The page still renders this
 * component in the same place, so a link that is on screen stays on screen.
 */
export function SellerUsers({ sellerId, users, canInvite, loadFailed = false }: { sellerId: string; users: SellerUserView[]; canInvite: boolean; loadFailed?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<SellerUserRole>('MEMBER');
  const [fields, setFields] = useState<SellerUserFieldErrors>({});
  const [showRemoved, setShowRemoved] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [link, setLink] = useState<ShownLink | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  const [result, setResult] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);

  // A new link takes the focus (and is selected), so a screen reader user hears it at once.
  useEffect(() => {
    if (link) linkInput.current?.focus();
  }, [link]);

  const removed = users.filter((u) => u.state === 'REVOKED');
  const shown = showRemoved ? users : users.filter((u) => u.state !== 'REVOKED');

  function run(work: () => Promise<SellerUserActionState>, onOk: (state: SellerUserActionState) => void, onFields?: (f: SellerUserFieldErrors) => void) {
    if (pending || inFlight.current) return;
    inFlight.current = true;
    setResult(null);
    setCopied(null);
    startTransition(async () => {
      let state: SellerUserActionState;
      try {
        state = await work();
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
        onOk(state);
        router.refresh();
        return;
      }
      if (state.fields && onFields) onFields(state.fields);
      setResult({ tone: 'problem', text: state.error ?? SELLER_MESSAGES.checkFields });
    });
  }

  function showLink(state: SellerUserActionState) {
    if (!state.user || !state.link) return;
    // The role comes from PYS's answer: a retried half-finished invite keeps the stored role.
    setLink({
      userId: state.user.id,
      name: state.user.name ?? state.user.email ?? 'This user',
      email: state.user.email ?? '',
      role: state.user.role,
      url: state.link.url,
      expiresAt: state.link.expiresAt,
    });
  }

  function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const check = toSellerUserInviteBody({ email, fullName, role });
    setResult(null);
    if (!check.ok) {
      setFields(check.fields);
      return;
    }
    setFields({});
    setConfirming(null);
    run(
      () => inviteSellerUser(sellerId, check.body),
      (state) => {
        showLink(state);
        setEmail('');
        setFullName('');
        setRole('MEMBER');
      },
      setFields,
    );
  }

  function reissue(user: SellerUserView) {
    run(
      () => reissueSellerAccess(sellerId, user.id),
      (state) => {
        setConfirming(null);
        showLink(state);
      },
    );
  }

  function revoke(user: SellerUserView) {
    run(
      () => revokeSellerUser(sellerId, user.id),
      () => {
        setConfirming(null);
        if (link?.userId === user.id) setLink(null);
        setResult({ tone: 'done', text: `${user.name ?? user.email ?? 'The user'} was removed.` });
      },
    );
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <section aria-label="Seller users" className="glass flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
      <h2 className="text-xl font-bold">Seller users</h2>
      <p className="text-muted">Up to 3 people can sign in for this seller. You send each one a link; they set their own password.</p>

      {loadFailed ? (
        <p role="alert" className="font-semibold text-heat-text">
          {SELLER_USER_MESSAGES.loadFailed}
        </p>
      ) : shown.length === 0 ? (
        <p className="text-muted">No users yet.</p>
      ) : (
        <ul aria-label="Users" className="flex flex-col rounded-2xl border border-line">
          {shown.map((u) => (
            <li key={u.id} className="flex flex-col gap-2 border-t border-line px-3 py-3 first:border-t-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold break-words">{u.name ?? u.email ?? 'Unnamed user'}</p>
                  {u.email && u.name && <p className="text-sm break-words text-muted">{u.email}</p>}
                </div>
                <span className="text-sm font-semibold">{ROLE_LABEL[u.role]}</span>
                <span className={cn('text-sm font-semibold', u.state === 'ACTIVE' ? 'text-cool' : u.state === 'REVOKED' ? 'text-muted' : 'text-heat-text')}>{sellerUserStateLabel(u.state)}</span>
              </div>
              {u.state !== 'REVOKED' && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="glass" size="sm" disabled={pending} aria-label={`Reissue access for ${u.name ?? u.email ?? 'this user'}`} onClick={() => setConfirming({ id: u.id, action: 'reissue' })}>
                    Reissue access
                  </Button>
                  <Button variant="glass" size="sm" disabled={pending} aria-label={`Remove access for ${u.name ?? u.email ?? 'this user'}`} onClick={() => setConfirming({ id: u.id, action: 'revoke' })}>
                    Remove access
                  </Button>
                </div>
              )}
              {confirming?.id === u.id && confirming.action === 'reissue' && (
                <div role="group" aria-label="Confirm: reissue access" className="rounded-2xl border border-heat/40 bg-heat/8 p-3">
                  <p className="font-semibold">{SELLER_USER_MESSAGES.reissueConfirm}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <PendingButton type="button" size="sm" pending={pending} pendingLabel="Making the link…" onClick={() => reissue(u)}>
                      Yes, make a new link
                    </PendingButton>
                    <Button variant="glass" size="sm" disabled={pending} onClick={() => setConfirming(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
              {confirming?.id === u.id && confirming.action === 'revoke' && (
                <div role="group" aria-label="Confirm: remove access" className="rounded-2xl border border-heat/40 bg-heat/8 p-3">
                  <p className="font-semibold">{SELLER_USER_MESSAGES.revokeConfirm}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <PendingButton type="button" size="sm" pending={pending} pendingLabel="Removing…" onClick={() => revoke(u)}>
                      Yes, remove access
                    </PendingButton>
                    <Button variant="glass" size="sm" disabled={pending} onClick={() => setConfirming(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {removed.length > 0 && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} className="h-6 w-6 accent-[var(--cool)]" />
          <span>Show removed users ({removed.length})</span>
        </label>
      )}

      {link && (
        <div role="region" aria-label="One-time link" className="flex flex-col gap-2 rounded-2xl border border-cool/40 p-3">
          <p className="font-semibold break-words">
            Link for {link.name} ({ROLE_LABEL[link.role]})
          </p>
          <label htmlFor="seller-user-link" className="text-sm font-semibold text-muted">
            One-time link
          </label>
          <input ref={linkInput} id="seller-user-link" readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} className="min-h-12 w-full rounded-2xl border border-line bg-surface/85 px-3 text-sm" />
          <p>{SELLER_USER_MESSAGES.linkNote}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={copy}>
              Copy
            </Button>
            <Button type="button" variant="glass" size="sm" onClick={() => { setLink(null); setCopied(null); }}>
              Done
            </Button>
            {copied === 'done' && (
              <span role="status" className="font-semibold text-cool">
                Copied.
              </span>
            )}
            {copied === 'failed' && (
              <span role="alert" className="font-semibold text-heat-text">
                Could not copy. Select the link and copy it by hand.
              </span>
            )}
          </div>
        </div>
      )}

      {canInvite && !loadFailed && (
        <form onSubmit={invite} noValidate aria-label="Invite a user" className="flex flex-col gap-4 rounded-2xl border border-line p-3">
          <h3 className="text-lg font-bold">Invite a user</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Full name" error={fields.fullName}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} maxLength={120} autoComplete="off" value={fullName} onChange={(e) => setFullName(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
              )}
            </Field>
            <Field label="Email" error={fields.email}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} type="email" maxLength={254} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
              )}
            </Field>
            <Field label="Role" error={fields.role}>
              {({ id, describedBy, invalid }) => (
                <Select id={id} value={role} onChange={(e) => setRole(e.target.value as SellerUserRole)} aria-describedby={describedBy} aria-invalid={invalid || undefined}>
                  <option value="MEMBER">Member</option>
                  <option value="OWNER">Owner</option>
                </Select>
              )}
            </Field>
          </div>
          <PendingButton pending={pending} pendingLabel="Inviting…" className="self-start">
            Invite user
          </PendingButton>
        </form>
      )}

      {result && !pending && (
        <p role={result.tone === 'done' ? 'status' : 'alert'} className={cn('font-semibold break-words', result.tone === 'done' ? 'text-cool' : 'text-heat-text')}>
          {result.text}
        </p>
      )}
    </section>
  );
}
