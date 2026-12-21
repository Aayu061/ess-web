import { cookies } from 'next/headers';
import { createSupabaseServer } from '@/lib/admin/supabase-server';
import { SELLER_DEV_COOKIE } from '@/lib/seller/dev-login';
import { SELLER_LOGIN_PATH, SELLER_RESPONSE_HEADERS } from '@/lib/seller/gate';

/**
 * "Sign out" (a plain form post, like the admin one). Ends the Supabase session on this device only, then answers 303
 * to the sign-in page so the browser loads a whole new page. Never cached.
 */
export async function POST(): Promise<Response> {
  const supabase = await createSupabaseServer();
  if (supabase) await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  (await cookies()).delete(SELLER_DEV_COOKIE);
  return new Response(null, { status: 303, headers: { ...SELLER_RESPONSE_HEADERS, Location: SELLER_LOGIN_PATH } });
}
