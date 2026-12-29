import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcModelsScreen } from '@/components/admin/ac-models-view';

export const metadata: Metadata = { title: 'AC models' };

/** /admin/ac-models: the AC models on the public /shop page (ESS Staff look, ESS Admin changes). */
export default function AdminAcModelsPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted">
          Loading the AC models…
        </p>
      }
    >
      <AcModelsScreen />
    </Suspense>
  );
}
