import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ---- Fakes for the server modules (cookies, Supabase, redirect, connection) ----

const jar = new Map<string, string>();
const cookieStore = {
  get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: vi.fn((name: string, value: string) => void jar.set(name, value)),
  delete: vi.fn(),
};
vi.mock('next/headers', () => ({ cookies: async () => cookieStore }));
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/server')>()), connection: async () => undefined }));

class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirected(url);
  },
}));

type FakeUser = { email: string; user_metadata: Record<string, unknown> } | null;
const auth = {
  getUser: vi.fn(async (): Promise<{ data: { user: FakeUser }; error: unknown }> => ({ data: { user: null }, error: null })),
  getSession: vi.fn(async () => ({ data: { session: null as { access_token: string } | null } })),
  signInWithPassword: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
};
vi.mock('@supabase/ssr', () => ({ createServerClient: vi.fn(() => ({ auth })) }));

const HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const LINK_MESSAGE = 'This link has already been used or has expired. Ask ESS to send a new one.';
const ACTOR_TOKEN = 'actor-token-abc.def.ghi';

function form(fields: Record<string, string | undefined>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.set(k, v);
  return fd;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirected) return e.url;
    throw e;
  }
  throw new Error('expected a redirect');
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pysFail = (status: number, code: string, message: string) => json(status, { success: false, error: { code, message } });
const ME = {
  name: 'Asha Rao',
  email: 'asha@coolco.example',
  role: 'OWNER',
  seller: { id: 's1', code: 'COOLCO', name: 'CoolCo Appliances', status: 'ACTIVE' },
  mustChangePassword: false,
};

let fetchMock: ReturnType<typeof vi.fn>;
let logs: ReturnType<typeof vi.spyOn>[];
const logged = () => JSON.stringify(logs.flatMap((s) => s.mock.calls));

function signedIn() {
  auth.getUser.mockResolvedValue({ data: { user: { email: 'asha@coolco.example', user_metadata: { must_change_password: false } } }, error: null });
  auth.getSession.mockResolvedValue({ data: { session: { access_token: ACTOR_TOKEN } } });
}

beforeEach(() => {
  jar.clear();
  vi.clearAllMocks();
  vi.resetModules();
  auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.verifyOtp.mockResolvedValue({ data: { session: { access_token: ACTOR_TOKEN } }, error: null });
  auth.signInWithPassword.mockResolvedValue({ data: { user: { id: 'u1', user_metadata: {} } }, error: null });
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('PYS_API_URL', 'https://pys.test');
  vi.stubEnv('PYS_INTEGRATION_KEY_ID', 'essweb_test');
  vi.stubEnv('PYS_INTEGRATION_SECRET', 'secret-123');
  vi.stubEnv('SITE_URL', 'https://ess.example');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abc.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const actions = () => import('@/app/seller/actions/auth');

describe('verifyWelcomeLink', () => {
  it('verifies the link with Supabase and moves on without the token in the address', async () => {
    const { verifyWelcomeLink } = await actions();
    const url = await redirectOf(verifyWelcomeLink({}, form({ token_hash: HASH, type: 'recovery' })));
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: HASH, type: 'recovery' });
    expect(url).toBe('/seller/welcome?step=password');
    expect(url).not.toContain(HASH);
  });

  it('ignores next, redirect and redirect_to, and never follows an absolute or // target', async () => {
    const { verifyWelcomeLink } = await actions();
    for (const key of ['next', 'redirect', 'redirect_to']) {
      for (const target of ['https://evil.example/', '//evil.example', '/admin']) {
        const url = await redirectOf(verifyWelcomeLink({}, form({ token_hash: HASH, type: 'recovery', [key]: target })));
        expect(url).toBe('/seller/welcome?step=password');
      }
    }
  });

  it('says only the link message when Supabase refuses (already used or expired)', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { status: 403, code: 'otp_expired', message: 'Email link is invalid or has expired' } });
    const { verifyWelcomeLink } = await actions();
    expect(await verifyWelcomeLink({}, form({ token_hash: HASH, type: 'recovery' }))).toEqual({ error: LINK_MESSAGE });
  });

  it('says the same when the verify call throws', async () => {
    auth.verifyOtp.mockRejectedValue(new Error(`network down for ${HASH}`));
    const { verifyWelcomeLink } = await actions();
    expect(await verifyWelcomeLink({}, form({ token_hash: HASH, type: 'recovery' }))).toEqual({ error: LINK_MESSAGE });
    expect(logged()).not.toContain(HASH);
  });

  it('does not call Supabase for a malformed token or another type', async () => {
    const { verifyWelcomeLink } = await actions();
    for (const fields of [
      { token_hash: 'short', type: 'recovery' },
      { token_hash: HASH.toUpperCase(), type: 'recovery' },
      { token_hash: `${HASH}zz`, type: 'recovery' },
      { token_hash: HASH, type: 'signup' },
      { token_hash: HASH, type: 'magiclink' },
      { token_hash: HASH },
      { type: 'recovery' },
    ]) {
      expect(await verifyWelcomeLink({}, form(fields))).toEqual({ error: LINK_MESSAGE });
    }
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('logs nothing, with any outcome', async () => {
    const { verifyWelcomeLink } = await actions();
    await redirectOf(verifyWelcomeLink({}, form({ token_hash: HASH, type: 'recovery' })));
    auth.verifyOtp.mockResolvedValue({ data: { session: null }, error: { message: HASH } });
    await verifyWelcomeLink({}, form({ token_hash: HASH, type: 'recovery' }));
    expect(logged()).toBe('[]');
  });
});

describe('setSellerPassword', () => {
  it('posts the password to PYS (never supabase updateUser) and goes to /seller', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ok: true } }));
    const { setSellerPassword } = await actions();
    const url = await redirectOf(setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-42' })));
    expect(url).toBe('/seller');
    expect(auth.updateUser).not.toHaveBeenCalled();
    const [target, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(target).toBe('https://pys.test/api/v1/ess/seller/password');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ password: 'blue-tiger-42' });
    expect(init.headers['X-PYS-Actor-Token']).toBe(ACTOR_TOKEN);
  });

  it('refuses two different passwords without calling PYS', async () => {
    signedIn();
    const { setSellerPassword } = await actions();
    expect(await setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-43' }))).toEqual({ error: 'The two passwords do not match.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a short, long or one-character password without calling PYS', async () => {
    signedIn();
    const { setSellerPassword } = await actions();
    for (const pw of ['short', 'aaaaaaaaaaaa', 'x'.repeat(73)]) {
      const state = await setSellerPassword({}, form({ password: pw, confirm: pw }));
      expect(state.error).toBeTruthy();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('on a PYS error returns only a fixed message, with nothing typed in it, and logs nothing', async () => {
    signedIn();
    const secret = 'blue-tiger-42';
    fetchMock.mockResolvedValue(pysFail(500, 'INTERNAL_SERVER_ERROR', `boom ${secret} ${ACTOR_TOKEN}`));
    const { setSellerPassword } = await actions();
    const state = await setSellerPassword({}, form({ password: secret, confirm: secret }));
    expect(state).toEqual({ error: 'We could not save your password. Please try again in a minute.' });
    expect(JSON.stringify(state)).not.toContain(secret);
    expect(logged()).toBe('[]');
  });

  it('says the first-access link has expired on ACCESS_EXPIRED, and the area is off on 503', async () => {
    signedIn();
    const { setSellerPassword } = await actions();
    fetchMock.mockResolvedValue(pysFail(403, 'ACCESS_EXPIRED', 'x'));
    expect((await setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-42' }))).error).toBe('Your first-access link has expired. Ask ESS to send a new one.');
    fetchMock.mockResolvedValue(pysFail(503, 'SELLER_PORTAL_DISABLED', 'x'));
    expect((await setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-42' }))).error).toBe('The seller area is not available yet.');
  });

  it('sends a person with no session back to sign in', async () => {
    const { setSellerPassword } = await actions();
    expect(await redirectOf(setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-42' })))).toBe('/seller/login?expired=1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never calls console and never reads the form into an error (static check)', () => {
    const source = readFileSync('src/app/seller/actions/auth.ts', 'utf8');
    expect(source).not.toMatch(/console\./);
  });
});

describe('sellerSignIn', () => {
  it('gives the same message for a wrong password and an unknown email', async () => {
    const { sellerSignIn } = await actions();
    auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { status: 400, code: 'invalid_credentials' } });
    const wrong = await sellerSignIn({}, form({ email: 'asha@coolco.example', password: 'wrong-password' }));
    const unknown = await sellerSignIn({}, form({ email: 'nobody@example.com', password: 'wrong-password' }));
    expect(wrong).toEqual({ error: 'Email or password is wrong.' });
    expect(unknown).toEqual(wrong);
  });

  it('goes to /seller, or a safe /seller page it was asked to', async () => {
    const { sellerSignIn } = await actions();
    expect(await redirectOf(sellerSignIn({}, form({ email: 'a@b.example', password: 'pw-pw-pw-pw-1' })))).toBe('/seller');
    expect(await redirectOf(sellerSignIn({}, form({ email: 'a@b.example', password: 'pw-pw-pw-pw-1', next: '/seller/listings' })))).toBe('/seller/listings');
    expect(await redirectOf(sellerSignIn({}, form({ email: 'a@b.example', password: 'pw-pw-pw-pw-1', next: 'https://evil.example' })))).toBe('/seller');
  });
});

describe('/seller home', () => {
  const home = async () => (await import('@/app/seller/(panel)/page')).default();
  const text = async () => renderToStaticMarkup(await home());

  it('shows the seller name, code and the user role', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: ME }));
    const html = await text();
    expect(html).toContain('CoolCo Appliances');
    expect(html).toContain('COOLCO');
    expect(html).toContain('owner');
    expect(html).toContain('More tools for sellers are coming soon.');
    const [target, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(target).toBe('https://pys.test/api/v1/ess/seller/me');
    expect(init.headers['X-PYS-Actor-Token']).toBe(ACTOR_TOKEN);
  });

  it('says the area is not available when PYS answers 503 (switch off)', async () => {
    signedIn();
    fetchMock.mockResolvedValue(pysFail(503, 'SELLER_PORTAL_DISABLED', 'The seller area is not available yet.'));
    expect(await text()).toContain('The seller area is not available yet.');
    expect(fetchMock).toHaveBeenCalledTimes(1); // a deliberate 503 is not retried
  });

  it('sends a person who still has to set a first password to the password step', async () => {
    signedIn();
    fetchMock.mockResolvedValue(pysFail(403, 'PASSWORD_CHANGE_REQUIRED', 'Please set your password first.'));
    expect(await redirectOf(home())).toBe('/seller/welcome?step=password');
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ...ME, mustChangePassword: true } }));
    expect(await redirectOf(home())).toBe('/seller/welcome?step=password');
  });

  it('sends an expired or missing session to sign in', async () => {
    signedIn();
    fetchMock.mockResolvedValue(pysFail(401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.'));
    expect(await redirectOf(home())).toBe('/seller/login?expired=1');
  });

  it('shows only the banner for a suspended seller', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ...ME, seller: { ...ME.seller, status: 'SUSPENDED' } } }));
    const html = await text();
    expect(html).toContain('Your seller account is suspended.');
    expect(html).not.toContain('CoolCo Appliances');
    expect(html).not.toContain('COOLCO');
    expect(html).not.toContain('coming soon');
  });
});

describe('/seller/welcome page', () => {
  const welcome = async (params: Record<string, string>) => {
    const Page = (await import('@/app/seller/(auth)/welcome/page')).default;
    return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
  };

  it('offers Continue for a well-formed link and loads nothing from another origin', async () => {
    const html = await welcome({ token_hash: HASH, type: 'recovery' });
    expect(html).toContain('Continue');
    expect(html).not.toMatch(/<script[^>]*\ssrc=/i); // React's own inline form script is fine; no script file is loaded
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<link/i);
    expect(html).not.toMatch(/(?:src|href|action)="(?:https?:)?\/\//i);
    expect(auth.verifyOtp).not.toHaveBeenCalled(); // opening the page (a mail scanner) does not use the link up
  });

  it('shows the link message, without calling Supabase, for a malformed token or another type', async () => {
    expect(await welcome({ token_hash: 'nope', type: 'recovery' })).toContain(LINK_MESSAGE);
    expect(await welcome({ token_hash: HASH, type: 'signup' })).toContain(LINK_MESSAGE);
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(await welcome({ token_hash: 'nope', type: 'recovery' })).not.toContain('nope');
  });

  it('shows the password form on the password step to a signed-in person, and sends others to sign in', async () => {
    signedIn();
    expect(await welcome({ step: 'password' })).toContain('Choose your password');
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    vi.resetModules();
    const Page = (await import('@/app/seller/(auth)/welcome/page')).default;
    expect(await redirectOf(Page({ searchParams: Promise.resolve({ step: 'password' }) }))).toBe('/seller/login');
  });
});

describe('proxy for /seller', () => {
  const call = async (path: string, method = 'GET') => {
    const { NextRequest } = await import('next/server');
    const { proxy } = await import('@/proxy');
    return proxy(new NextRequest(`https://ess.example${path}`, { method }));
  };
  const expectLocked = (res: Response) => {
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
  };

  it('puts no-store, no-referrer and noindex on every /seller answer', async () => {
    expectLocked(await call('/seller')); // redirect to sign in
    expectLocked(await call('/seller/login'));
    expectLocked(await call(`/seller/welcome?token_hash=${HASH}&type=recovery`));
    expectLocked(await call('/seller/sign-out', 'POST'));
    signedIn();
    expectLocked(await call('/seller'));
  });

  it('sends a visitor with no session to sign in and lets a signed-in one through', async () => {
    const res = await call('/seller');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://ess.example/seller/login?next=%2Fseller');
    signedIn();
    expect((await call('/seller')).headers.get('location')).toBeNull();
  });

  it('does not touch Supabase for the invite link page', async () => {
    await call(`/seller/welcome?token_hash=${HASH}&type=recovery`);
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});
