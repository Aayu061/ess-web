import { Suspense } from 'react';
import { AdminPanel } from '@/components/admin/admin-panel';
import { AdminDocument } from '@/components/seller/fresh-document';

/** Shown while PYS answers (it can take up to a minute to wake up). */
function PanelLoading() {
  return (
    <div className="portal p-shell">
      <div className="p-side p-menu" />
      <div className="p-page">
        <main id="main" className="p-main">
          <p role="status" className="text-muted">
            Loading the admin area…
          </p>
        </main>
      </div>
    </div>
  );
}

/**
 * Every signed-in admin screen (R1: sign-in pages are in (auth) and do not get this). Who the
 * person is depends on the request, so it is read inside <Suspense> and never prerendered.
 */
export default function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdminDocument />
      <Suspense fallback={<PanelLoading />}>
        <AdminPanel>{children}</AdminPanel>
      </Suspense>
    </>
  );
}
