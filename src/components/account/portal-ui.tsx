import Image from 'next/image';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { ChevronRight, LogOut } from 'lucide-react';
import type { Crumb } from '@/components/site/page-banner';
import { PortalShell, ShellPhoto } from '@/components/shell/portal-shell';
import { buttonStyles } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SignInForm } from '@/components/account/sign-in-form';
import { ForgetEndedSession } from '@/components/account/forget-ended-session';
import { signOut } from '@/app/account/actions';
import { cn } from '@/lib/cn';
import { accountToken, type PortalResult } from '@/lib/account';
import { CUSTOMER_BAR, CUSTOMER_MENU } from '@/lib/shell/menu';

/** S11b: shared building blocks of the signed-in account pages (server components; no customer data in scripts). */

/** A titled glass card. `id` labels the region for screen readers. */
export function Panel({ id, title, children, className, action }: { id: string; title: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section aria-labelledby={id} className={cn('glass rounded-3xl p-5 text-ink sm:p-6', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-xl sm:text-2xl">
          {title}
        </h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Label / value pairs (specs, dates). Empty values are left out. */
export function InfoList({ items, className }: { items: Array<[string, ReactNode | null | undefined]>; className?: string }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!shown.length) return null;
  return (
    <dl className={cn('grid gap-x-6 gap-y-3 sm:grid-cols-2', className)}>
      {shown.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-sm text-muted">{k}</dt>
          <dd className="break-words font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An empty list that says what happens next, with one helpful action. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="glass rounded-3xl p-6 text-ink sm:p-8">
      <p className="text-xl font-extrabold">{title}</p>
      {children && <p className="mt-2 text-muted">{children}</p>}
      {action && (
        <Link href={action.href} className={`${buttonStyles({ size: 'md' })} mt-5`}>
          {action.label}
        </Link>
      )}
    </div>
  );
}

export const linkClass = 'font-semibold text-cool underline-offset-4 hover:underline';

/** Shown while customer accounts are switched off in PYS (PORTAL_ENABLED), exactly as before S11. */
export function ComingSoon() {
  return (
    <div className="p-card max-w-2xl p-6 text-ink sm:p-8">
      <h2 className="text-2xl">Customer login is coming soon</h2>
      <p className="mt-3 text-muted">Until then you can track any request with its tracking code and mobile number.</p>
      <Link href="/track" className="p-btn mt-5">
        Track a request
      </Link>
    </div>
  );
}

/** PYS could not answer (it may be waking up on its free server) or something else went wrong. */
export function AccountError() {
  return (
    <div role="alert" className="p-card max-w-xl p-6 text-ink">
      <p className="font-semibold">We could not load your account right now.</p>
      <p className="mt-2 text-muted">
        Our system may be waking up, which can take up to a minute. Please refresh the page, or{' '}
        <Link href="/track" className={linkClass}>
          track a request
        </Link>{' '}
        with its code.
      </p>
    </div>
  );
}

/** Below the sign-in form: who accounts are for. */
export function AccountFootnote() {
  return (
    <p className="p-card mt-4 max-w-xl px-5 py-4 text-sm text-muted">
      Website accounts are for our AMC and regular customers. Not set up yet? Ask us when we next visit, or{' '}
      <Link href="/contact" className={linkClass}>
        contact us
      </Link>
      . Read our{' '}
      <Link href="/legal/privacy" className={linkClass}>
        privacy notice
      </Link>{' '}
      and{' '}
      <Link href="/legal/terms" className={linkClass}>
        terms
      </Link>
      .
    </p>
  );
}
/** Everything an account page shows when it has no data to show: sign-in, coming soon or the error box. */
export function PortalFallback({ result }: { result: Exclude<PortalResult<unknown>, { kind: 'ok' }> }) {
  if (result.kind === 'off') return <ComingSoon />;
  if (result.kind === 'error' || result.kind === 'not-found') return <AccountError />;
  return (
    <>
      {result.ended && (
        <>
          <ForgetEndedSession />
          <p role="status" className="mb-4 max-w-xl rounded-2xl bg-cyan-wash px-4 py-3 text-ink">
            You have been signed out. Please sign in again to see your account.
          </p>
        </>
      )}
      <SignInForm />
      <AccountFootnote />
    </>
  );
}

/** The shape of an account page while PYS answers. */
export function AccountSkeleton() {
  return (
    <div aria-busy="true" role="status" aria-label="Loading your account" className="p-card p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-36 rounded-3xl" />
        <Skeleton className="h-36 rounded-3xl" />
        <Skeleton className="h-36 rounded-3xl" />
        <Skeleton className="h-36 rounded-3xl" />
      </div>
      <p className="mt-4 text-sm text-muted">Loading your account…</p>
      {/* Shown only after a few seconds: most loads are quick, and only a sleeping system takes this long. */}
      <p className="late-show mt-1 text-sm text-muted">This can take up to a minute if our system is waking up.</p>
    </div>
  );
}

/** "Back to My ACs" style link above a detail page. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <p className="no-print mb-4">
      <Link href={href} className={linkClass}>
        <span aria-hidden="true">← </span>
        {children}
      </Link>
    </p>
  );
}

const COLUMN = 'mx-auto w-full max-w-[1200px]';

/** The page's h1 and where it sits, on a card (no text straight on the room photo). The home has only a hidden h1. */
function FrameHead({ title, crumbs }: { title: string; crumbs: Crumb[] }) {
  if (crumbs.length === 0) return <h1 className="sr-only">{title}</h1>;
  const trail = [{ href: '/account', label: 'Your account' }, ...crumbs];
  return (
    <div className="p-card no-print mb-4 px-5 py-4">
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <ol className="flex flex-wrap items-center gap-1">
          {trail.map((c, i) => (
            <li key={c.href} className="flex items-center gap-1">
              {i > 0 && <ChevronRight aria-hidden="true" size={14} />}
              {i === trail.length - 1 ? (
                <span aria-current="page" className="text-ink">
                  {c.label}
                </span>
              ) : (
                <Link href={c.href} className="inline-flex min-h-11 items-center hover:text-cool hover:underline">
                  {c.label}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <h1 className="mt-1 text-2xl sm:text-3xl">{title}</h1>
    </div>
  );
}

/**
 * Signed out: the same look, a way to the website, no account menu. `waiting` is while the sign-in cookie is being
 * read: no header then, or a signed-in customer would see it for a moment before the menu.
 */
export function BareFrame({ children, waiting }: { children: ReactNode; waiting?: boolean }) {
  return (
    <div className="portal" data-photo="">
      <ShellPhoto />
      {!waiting && (
        <header className="no-print px-3.5 pt-3.5">
          <Link href="/" className="p-card inline-flex min-h-11 items-center gap-2 py-1.5 pr-4 pl-2 font-extrabold">
            <Image src="/brand/ess-icon-192.png" alt="" width={34} height={34} className="rounded-full bg-white" />
            Extreme Sales &amp; Services
          </Link>
        </header>
      )}
      <main id="main" className="px-3.5 py-6 sm:px-6">
        <div className={COLUMN}>{children}</div>
      </main>
    </div>
  );
}

interface FrameProps {
  title: string;
  crumbs?: Crumb[];
  children: ReactNode;
}

/** With the sign-in cookie: the customer menu round the page. Without it: no menu. */
export async function AccountShell({ title, crumbs = [], children }: FrameProps) {
  const page = (
    <>
      <FrameHead title={title} crumbs={crumbs} />
      {children}
    </>
  );
  if (!(await accountToken())) return <BareFrame>{page}</BareFrame>;
  return (
    <PortalShell
      area="customer"
      photo
      title="Your account"
      groups={CUSTOMER_MENU}
      bar={CUSTOMER_BAR}
      signOut={
        <form action={signOut}>
          <button type="submit">
            <LogOut aria-hidden="true" size={20} />
            Sign out
          </button>
        </form>
      }
    >
      <div className={COLUMN}>{page}</div>
    </PortalShell>
  );
}

/** Every account page. */
export function AccountFrame({ title, crumbs = [], children }: FrameProps) {
  return (
    <Suspense
      fallback={
        <BareFrame waiting>
          <FrameHead title={title} crumbs={crumbs} />
          <AccountSkeleton />
        </BareFrame>
      }
    >
      <AccountShell title={title} crumbs={crumbs}>
        {children}
      </AccountShell>
    </Suspense>
  );
}
