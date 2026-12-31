import { LogOut, ShieldCheck } from 'lucide-react';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { PortalShell } from '@/components/shell/portal-shell';
import { ADMIN_PATH_HEADER, SECOND_STEP_PAGE, safeAdminNext } from '@/lib/admin/gate';
import { loadAdmin } from '@/lib/admin/guard';
import { AdminForbiddenError, getMe } from '@/lib/admin/pys-admin';
import { roleLabel } from '@/lib/admin/nav';
import type { AdminMe } from '@/lib/admin/types';
import { adminMenu } from '@/lib/shell/menu';
import { NeedPriceBadge, ToApproveBadge } from './menu-badges';
import { NoAccess } from './no-access';
import { PysUnreachable } from './pys-link';
import { SignOutForm } from './sign-out-form';

/** The person, or null for an account PYS knows but that has no ESS role. */
async function signedInPerson(): Promise<AdminMe | null> {
  try {
    return await getMe();
  } catch (err) {
    if (err instanceof AdminForbiddenError) return null;
    throw err;
  }
}

/**
 * The signed-in part of the admin layout (rendered per request, inside <Suspense>). PYS decides
 * who may come in: an expired session goes back to sign in (and then to the same page); an
 * account without an ESS role sees a short "no access" page with Sign out, and none of the
 * screens (shown here, not by redirecting to /admin/no-access, which has this same layout). If PYS
 * cannot be reached, a plain "We couldn't reach PYS" card with Try again.
 */
export async function AdminPanel({ children }: { children: React.ReactNode }) {
  const result = await loadAdmin(signedInPerson());

  if (!result.ok) {
    // PYS asleep or unreachable: say so plainly instead of the site's general error page.
    const here = safeAdminNext((await headers()).get(ADMIN_PATH_HEADER)) ?? '/admin';
    return (
      <div className="portal" data-area="admin">
        <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
          <div className="w-full max-w-xl">
            <PysUnreachable retryHref={here} />
          </div>
        </main>
      </div>
    );
  }

  const me = result.data;
  if (!me) {
    return (
      <div className="portal" data-area="admin">
        <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
          <NoAccess hasRole={false} />
        </main>
      </div>
    );
  }

  return (
    <PortalShell
      area="admin"
      title="ESS office"
      groups={adminMenu(me.roles)}
      person={{ name: me.name ?? me.email ?? 'Signed in', detail: roleLabel(me.roles) }}
      badges={{
        '/admin/enquiries': (
          <Suspense fallback={null}>
            <NeedPriceBadge />
          </Suspense>
        ),
        '/admin/requests': (
          <Suspense fallback={null}>
            <ToApproveBadge />
          </Suspense>
        ),
      }}
      signOut={
        <>
          <Link href={SECOND_STEP_PAGE}>
            <ShieldCheck aria-hidden="true" size={20} />
            Second sign-in step
          </Link>
          <SignOutForm>
            <button type="submit">
              <LogOut aria-hidden="true" size={20} />
              Sign out
            </button>
          </SignOutForm>
        </>
      }
    >
      {children}
    </PortalShell>
  );
}
