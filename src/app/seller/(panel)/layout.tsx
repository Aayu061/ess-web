import { Suspense } from 'react';
import { SellerDocument } from '@/components/seller/fresh-document';
import { SellerSignOutForm } from '@/components/seller/seller-forms';
import { UnreadBadge } from '@/components/seller/unread-badge';
import { SELLER_ACTIVITY_PATH } from '@/lib/seller/activity';
import { SELLER_COMPANY_PATH } from '@/lib/seller/company';
import { SELLER_ENQUIRIES_PATH } from '@/lib/seller/enquiries';
import { SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';
import { SELLER_MESSAGES_PATH } from '@/lib/seller/messages-page';

const navLink = 'inline-flex min-h-11 items-center rounded-full px-3 font-semibold text-cool underline-offset-4 hover:underline';

const MENU = [
  { href: '/seller', label: 'Home' },
  { href: SELLER_PRODUCTS_PATH, label: 'Products' },
  { href: SELLER_ENQUIRIES_PATH, label: 'Enquiries' },
  { href: SELLER_MESSAGES_PATH, label: 'Messages' },
  { href: SELLER_ACTIVITY_PATH, label: 'Activity' },
  { href: SELLER_COMPANY_PATH, label: 'Company' },
];

/** Every signed-in seller screen: a plain page with the seller menu and the sign-out button. The menu is plain <a> (full page
 * loads): a seller's pages must not stay in the browser for the next person (see components/seller/fresh-document). */
export default function SellerPanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <SellerDocument />
      <nav aria-label="Seller area">
        <ul className="flex flex-wrap items-center gap-2">
          {MENU.map((item) => (
            <li key={item.href}>
              <a href={item.href} className={navLink}>
                {item.label}
                {item.href === SELLER_MESSAGES_PATH && (
                  <Suspense fallback={null}>
                    <UnreadBadge />
                  </Suspense>
                )}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {children}
      <SellerSignOutForm />
    </main>
  );
}
