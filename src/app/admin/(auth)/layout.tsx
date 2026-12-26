import { ReloadAfterEnquiries } from '@/components/seller/fresh-document';

/** Sign-in pages: one card in the middle of a plain page (no photo, no effects). */
export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      {/* Reached without a page load from the panel (the session ended), the page is loaded afresh. */}
      <ReloadAfterEnquiries />
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
