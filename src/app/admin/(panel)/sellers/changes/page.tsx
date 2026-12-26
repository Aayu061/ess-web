import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ChangeRequestsScreen } from '@/components/admin/change-requests-view';

export const metadata: Metadata = { title: 'Change requests' };

/** /admin/sellers/changes: sellers' requests to change company details (ESS Admin). Read per request inside <Suspense>. */
export default function AdminChangeRequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted">
          Loading change requests…
        </p>
      }
    >
      <ChangeRequestsScreen searchParams={searchParams} />
    </Suspense>
  );
}
