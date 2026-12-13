import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { NewSellerScreen } from '@/components/admin/sellers-view';

export const metadata: Metadata = { title: 'Add a seller' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * /admin/sellers/new: add a seller. It starts as "Pending review"; after adding, its own page opens.
 * With ?fromRequest=<dealer request id> it starts from that request (read per request inside <Suspense>).
 */
export default function AdminNewSellerPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <Link href="/admin/sellers" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All sellers
      </Link>
      <Suspense
        fallback={
          <p role="status" className="text-muted">
            Loading…
          </p>
        }
      >
        <NewSellerScreen searchParams={searchParams} />
      </Suspense>
    </>
  );
}
