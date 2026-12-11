import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListingsScreen } from '@/components/admin/listings-view';

export const metadata: Metadata = { title: 'Listings' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** /admin/listings: new listings and changes, by tab (?tab=review|drafts|rejected), read per request inside <Suspense>. */
export default function AdminListingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Listings</h1>
      <p className="mt-2 max-w-3xl text-muted">
        Product changes wait here for an ESS Admin. Nothing goes on the website until it is approved.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p role="status" className="text-muted">
              Loading listings…
            </p>
          }
        >
          <ListingsScreen searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
