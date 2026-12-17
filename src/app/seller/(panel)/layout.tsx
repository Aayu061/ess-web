import { SellerSignOutForm } from '@/components/seller/seller-forms';

/** Every signed-in seller screen: a plain page with the sign-out button. */
export default function SellerPanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-8">
      {children}
      <SellerSignOutForm />
    </main>
  );
}
