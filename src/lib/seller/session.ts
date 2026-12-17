import 'server-only';
import { cache } from 'react';
import { createSupabaseServer } from '@/lib/admin/supabase-server';

export interface SellerSession {
  /** Sent to PYS as X-PYS-Actor-Token. Never shown or logged. */
  accessToken: string;
}

/**
 * The signed-in seller user, or null. Like getAdminSession: the user is checked with Supabase
 * (getUser), not just read from the cookie. Nothing from user_metadata is read: who the person is
 * and what they may do comes from PYS (GET /seller/me), never from the browser-editable profile.
 */
export const getSellerSession = cache(async (): Promise<SellerSession | null> => {
  const supabase = await createSupabaseServer();
  if (!supabase) return null;
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) return null;
  return { accessToken: session.access_token };
});
