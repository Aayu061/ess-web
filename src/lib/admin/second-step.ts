/**
 * The second sign-in step: a code from an authenticator app, checked by Supabase. The set-up is shared with the PYS
 * dashboard. PYS decides who needs it; this only chooses what the page shows.
 */
interface Factor {
  status: string;
}

/** The level in a token Supabase gave us: 'aal2' = password and code. Anything unclear counts as password only. */
export function tokenLevel(token: string): 'aal1' | 'aal2' {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).aal === 'aal2' ? 'aal2' : 'aal1';
  } catch {
    return 'aal1';
  }
}

/** `factors` is left out by Supabase when there is none. */
export const hasSecondStep = (user: { factors?: Factor[] }) => user.factors?.some((f) => f.status === 'verified') ?? false;

/** Supabase gives a plain svg after "data:image/svg+xml;utf-8,": encoded, so that no sign in it can end the address. */
export const qrPicture = (raw: string) =>
  `data:image/svg+xml;utf-8,${encodeURIComponent(raw.replace(/^data:image\/svg\+xml;utf-8,/, ''))}`;
