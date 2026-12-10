import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SellersScreen } from '@/components/admin/sellers-view';

export const metadata: Metadata = { title: 'Sellers' };

/** /admin/sellers: the businesses whose products the shop lists, with their status. Read per request inside <Suspense>. */
export default function AdminSellersPage() {
  return (
    <>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Sellers</h1>
      <p className="mt-2 max-w-3xl text-muted">
        Add a seller, check it on the GST portal, and approve it. Only active sellers&apos; products can be listed in the shop.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p role="status" className="text-muted">
              Loading sellers…
            </p>
          }
        >
          <SellersScreen />
        </Suspense>
      </div>
    </>
  );
}
