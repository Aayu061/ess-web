import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ProductNewScreen } from '@/components/admin/products-view';

export const metadata: Metadata = { title: 'Add a product' };

/** /admin/products/new: draft a new listing for a seller. After saving, the draft opens; an ESS Admin approves it. */
export default function AdminNewProductPage() {
  return (
    <>
      <Link href="/admin/products" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All products
      </Link>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Add a product</h1>
      <p className="mt-2 max-w-3xl text-muted">Choose the seller and fill in the details. It is saved as a draft; it appears in the shop only after an ESS Admin approves it.</p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p role="status" className="text-muted">
              Loading sellers…
            </p>
          }
        >
          <ProductNewScreen />
        </Suspense>
      </div>
    </>
  );
}
