import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ProductHistoryScreen } from '@/components/admin/listings-view';

export const metadata: Metadata = { title: 'Product history' };

type Params = Promise<{ id: string }>;

/** /admin/products/<id>/history: every change to one product, with who decided and why. Read per request inside <Suspense>. */
export default function AdminProductHistoryPage({ params }: { params: Params }) {
  return (
    <>
      <Link href="/admin/products" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All products
      </Link>
      <Suspense
        fallback={
          <p role="status" className="text-muted">
            Loading the history…
          </p>
        }
      >
        <ProductHistoryScreen params={params} />
      </Suspense>
    </>
  );
}
