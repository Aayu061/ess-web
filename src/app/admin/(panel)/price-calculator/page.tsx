import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcPriceScreen } from '@/components/admin/ac-price-view';

export const metadata: Metadata = { title: 'Price calculator' };

/** /admin/price-calculator: ESS Staff and ESS Admin work out a customer's AC price. Nothing is stored or sent. */
export default function AdminPriceCalculatorPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted">
          Loading the calculator…
        </p>
      }
    >
      <AcPriceScreen />
    </Suspense>
  );
}
