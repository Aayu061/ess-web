import { ReloadAfterEnquiries } from '@/components/seller/fresh-document';

/** Sign-in pages: one card in the middle of a page in the new look, without the menu. */
export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="portal" data-area="admin">
      <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
        {/* Reached without a page load from the panel (the session ended), the page is loaded afresh. */}
        <ReloadAfterEnquiries />
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
