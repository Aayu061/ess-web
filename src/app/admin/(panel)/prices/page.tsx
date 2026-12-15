import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PriceScreen } from '@/components/admin/price-view';

export const metadata: Metadata = { title: 'Prices' };

/**
 * /admin/prices (ESS Staff read, ESS Admin edit): service and AMC plan prices. Who is signed in
 * and PYS's prices are read per request inside <Suspense>.
 */
export default function AdminPricesPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted">
          Loading the prices…
        </p>
      }
    >
      <PriceScreen />
    </Suspense>
  );
}
