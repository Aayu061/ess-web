import type { Metadata } from 'next';
import { SellerLoginForm } from '@/components/seller/seller-forms';
import { safeSellerNext } from '@/lib/seller/gate';
import { supabaseConfig } from '@/lib/env';
import { signInNoticeText } from '@/lib/seller/messages';

export const metadata: Metadata = { title: 'Sign in' };

/** Seconds. The sign-in may wait 55 for a sleeping PYS, then for Supabase, then 5 for PYS again (S14 R2.5). */
export const maxDuration = 90;

/**
 * N-1: this page reads the request (sign-in cookie, address, PYS) on every visit and often sends the person on, so there
 * is no instant shell to show for it: it waits for its data (instant = false, as the shop product page does). The seller
 * layout's <Suspense> stays the loading boundary; Next's dev check for an instant navigation shell does not apply.
 */
export const instant = false;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SellerLoginPage({ searchParams }: { searchParams: SearchParams }) {
  const { next, expired, notice } = await searchParams;
  return (
    <SellerLoginForm
      configured={supabaseConfig() !== null}
      next={safeSellerNext(first(next))}
      expired={first(expired) === '1'}
      // A fixed flag mapped to a fixed sentence; any other value shows nothing (the address never carries the text).
      notice={signInNoticeText(first(notice))}
    />
  );
}
