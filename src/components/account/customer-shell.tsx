import type { ReactNode } from 'react';
import { LogOut } from 'lucide-react';
import { PortalShell } from '@/components/shell/portal-shell';
import { signOut } from '@/app/account/actions';
import { CUSTOMER_BAR, CUSTOMER_MENU } from '@/lib/shell/customer-menu';

/** The customer menu round a page. No server-only parts and no customer data: the error page uses it too. */
export function CustomerShell({ children }: { children: ReactNode }) {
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
      {children}
    </PortalShell>
  );
}
