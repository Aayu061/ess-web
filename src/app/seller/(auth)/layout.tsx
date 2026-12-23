import { ReloadAfterEnquiries } from '@/components/seller/fresh-document';

/** Sign-in pages: one card in the middle of a plain page. */
export default function SellerAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <ReloadAfterEnquiries />
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
