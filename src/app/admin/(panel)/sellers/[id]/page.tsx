import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SellerDetailScreen } from '@/components/admin/sellers-view';

export const metadata: Metadata = { title: 'Seller' };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** /admin/sellers/<id>: one seller, read per request inside <Suspense>; an unknown id shows the admin "not found". */
export default function AdminSellerPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <>
      <Link href="/admin/sellers" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All sellers
      </Link>
      <Suspense
        fallback={
          <p role="status" className="text-muted">
            Loading the seller…
          </p>
        }
      >
        <SellerDetailScreen params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
