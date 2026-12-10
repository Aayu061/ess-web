import type { Metadata } from 'next';
import Link from 'next/link';
import { SellerForm } from '@/components/admin/seller-form';

export const metadata: Metadata = { title: 'Add a seller' };

/** /admin/sellers/new: add a seller. It starts as "Pending review"; after adding, its own page opens. */
export default function AdminNewSellerPage() {
  return (
    <>
      <Link href="/admin/sellers" className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
        All sellers
      </Link>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Add a seller</h1>
      <p className="mt-2 max-w-3xl text-muted">Only the code and legal name are needed to start. The rest must be filled in before the seller can be activated.</p>
      <div className="mt-6 max-w-4xl">
        <SellerForm mode="create" />
      </div>
    </>
  );
}
