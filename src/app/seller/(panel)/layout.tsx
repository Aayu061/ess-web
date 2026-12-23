import Link from 'next/link';
import { SellerSignOutForm } from '@/components/seller/seller-forms';
import { SELLER_ENQUIRIES_PATH } from '@/lib/seller/enquiries';
import { SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';

const navLink = 'inline-flex min-h-11 items-center rounded-full px-3 font-semibold text-cool underline-offset-4 hover:underline';

/** Every signed-in seller screen: a plain page with the seller menu (Home, Products, Enquiries) and the sign-out button. */
export default function SellerPanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-8">
      <nav aria-label="Seller area">
        <ul className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/seller" className={navLink}>
              Home
            </Link>
          </li>
          <li>
            <Link href={SELLER_PRODUCTS_PATH} className={navLink}>
              Products
            </Link>
          </li>
          <li>
            <Link href={SELLER_ENQUIRIES_PATH} className={navLink}>
              Enquiries
            </Link>
          </li>
        </ul>
      </nav>
      {children}
      <SellerSignOutForm />
    </main>
  );
}
