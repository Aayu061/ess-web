import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ListingDetailScreen } from '@/components/admin/listings-view';

export const metadata: Metadata = { title: 'Listing' };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** /admin/listings/<id>: a draft opens its form, anything else the review with before / after. Read per request inside <Suspense>. */
export default function AdminListingPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <>
      <Link href="/admin/listings" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All listings
      </Link>
      <Suspense
        fallback={
          <p role="status" className="text-muted">
            Loading the listing…
          </p>
        }
      >
        <ListingDetailScreen params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
