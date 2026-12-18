import type { Metadata } from 'next';
import { Suspense } from 'react';

/** Everything under /seller stays out of search engines. The public site's menu, footer and analytics are not here. */
export const metadata: Metadata = {
  title: { absolute: 'Seller area | Extreme Sales & Services' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** Who is signed in depends on the request, so the pages read it inside <Suspense> and are never prerendered. */
export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
          <p role="status" className="text-muted">
            Loading…
          </p>
        </main>
      }
    >
      {children}
    </Suspense>
  );
}
