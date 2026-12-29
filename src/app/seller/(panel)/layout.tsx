import { LogOut } from 'lucide-react';
import { Suspense } from 'react';
import { SellerDocument } from '@/components/seller/fresh-document';
import { SellerSignOutForm } from '@/components/seller/seller-forms';
import { UnreadBadge } from '@/components/seller/unread-badge';
import { PortalShell } from '@/components/shell/portal-shell';
import { SELLER_MESSAGES_PATH } from '@/lib/seller/messages-page';
import { SELLER_BAR, SELLER_MENU } from '@/lib/shell/menu';

/** Every signed-in seller screen: the menu of the new look. Its links are plain <a> (full page loads): a seller's pages
 * must not stay in the browser for the next person (see components/seller/fresh-document). */
export default function SellerPanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalShell
      area="seller"
      title="Seller area"
      groups={SELLER_MENU}
      bar={SELLER_BAR}
      plainLinks
      badges={{
        [SELLER_MESSAGES_PATH]: (
          <Suspense fallback={null}>
            <UnreadBadge />
          </Suspense>
        ),
      }}
      signOut={
        <SellerSignOutForm>
          <LogOut aria-hidden="true" size={20} />
          Sign out
        </SellerSignOutForm>
      }
    >
      <SellerDocument />
      <div className="p-seller">{children}</div>
    </PortalShell>
  );
}
