import type { Metadata } from 'next';
import { SellerLoginForm } from '@/components/seller/seller-forms';
import { safeSellerNext } from '@/lib/seller/gate';
import { supabaseConfig } from '@/lib/env';

export const metadata: Metadata = { title: 'Sign in' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SellerLoginPage({ searchParams }: { searchParams: SearchParams }) {
  const { next, expired } = await searchParams;
  return <SellerLoginForm configured={supabaseConfig() !== null} next={safeSellerNext(first(next))} expired={first(expired) === '1'} />;
}
