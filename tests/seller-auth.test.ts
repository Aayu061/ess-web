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
// As it will be once the text is approved; tests/seller-privacy-hidden.test.tsx has it hidden, as now.
vi.mock('@/lib/seller/privacy-published', () => ({ SELLER_PRIVACY_PUBLISHED: true }));
vi.mock('next/headers', () => ({ cookies: async () => cookieStore, headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }) }));
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/server')>()), connection: async () => undefined }));

class Redirected extends Error {
  constructor(
    public url: string,
    public type?: string,
  ) {
    super(`redirect ${url}`);
  }
}
const redirects: Array<{ url: string; type?: string }> = [];
vi.mock('next/navigation', () => ({
  RedirectType: { push: 'push', replace: 'replace' },
  redirect: (url: string, type?: string) => {
    redirects.push({ url, type });
    throw new Redirected(url, type);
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
  redirects.length = 0;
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
    // replace, not push: the spent token's address does not stay one Back step away (T4-1).
    expect(redirects.at(-1)).toEqual({ url: '/seller/welcome?step=password', type: 'replace' });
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
  it('posts the password to PYS (never supabase updateUser) and goes to sign-in with the fixed "saved" flag (F-2)', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ok: true } }));
    const { setSellerPassword } = await actions();
    const url = await redirectOf(setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-42' })));
    // Saving ends the session on purpose, so the seller signs in again; replace keeps the password step off Back.
    expect(url).toBe('/seller/login?notice=password-saved');
    expect(redirects.at(-1)?.type).toBe('replace');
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
    for (const pw of ['short', 'aaaaaaaaaaaa', 'x'.repeat(73), 'é'.repeat(40)]) {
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

  it('I-2: PYS 409 PASSWORD_ALREADY_SET gives the fixed message', async () => {
    signedIn();
    fetchMock.mockResolvedValue(pysFail(409, 'PASSWORD_ALREADY_SET', 'Your password is already set.'));
    const { setSellerPassword } = await actions();
    expect(await setSellerPassword({}, form({ password: 'blue-tiger-42', confirm: 'blue-tiger-42' }))).toEqual({ error: 'Your password is already set.' });
    expect(logged()).toBe('[]');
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

describe('a 422 sentence', () => {
  it.each([
    ['Change at least one detail.', 'Change at least one detail.'],
    ['What the person typed: ' + 'secret', null],
  ])('keeps only the known one (%s)', async (message, summary) => {
    signedIn();
    fetchMock.mockResolvedValue(pysFail(422, 'VALIDATION_ERROR', message));
    const { sellerRequest } = await import('@/lib/seller/pys-seller');
    await expect(sellerRequest('POST', '/change-requests', {})).rejects.toMatchObject({ name: 'SellerValidationError', summary });
  });
});

describe('sellerSignIn', () => {
  const ATTEMPT = 'https://pys.test/api/v1/ess/seller/sign-in/attempt';
  const SUCCESS = 'https://pys.test/api/v1/ess/seller/sign-in/success';
  const calledUrls = () => fetchMock.mock.calls.map((c) => c[0]);
  type Answer = () => Response | Promise<Response>;
  /** PYS: `attempt` answers the question before the password check, `success` the report after it. */
  const pys = (attempt: Answer, success: Answer = () => json(200, { success: true, data: { ok: true } })) =>
    fetchMock.mockImplementation(async (url: string) => (url === ATTEMPT ? attempt() : success()));
  const allowed = () => json(200, { success: true, data: { allowed: true } });
  const GOOD = { email: 'asha@coolco.example', password: 'pw-pw-pw-pw-1' };

  beforeEach(() => {
    pys(allowed);
    auth.signInWithPassword.mockResolvedValue({ data: { user: { id: 'u1', user_metadata: {} }, session: { access_token: ACTOR_TOKEN } }, error: null });
  });

  it('asks PYS before Supabase', async () => {
    const { sellerSignIn } = await actions();
    let askedFirst: unknown[] = [];
    auth.signInWithPassword.mockImplementation(async () => {
      askedFirst = calledUrls();
      return { data: { user: null }, error: { status: 400 } };
    });
    expect(await sellerSignIn({}, form(GOOD))).toEqual({ error: 'Email or password is wrong.' });
    expect(askedFirst).toEqual([ATTEMPT]);
    expect(calledUrls()).toEqual([ATTEMPT]); // a wrong password is never reported as a success
  });

  it.each<[string, Answer, string]>([
    ['limited', () => json(429, { success: false, error: { code: 'SIGN_IN_LIMITED', message: 'x', details: { retryAfterMinutes: 12 } } }), 'Too many tries. Try again in 12 minutes.'],
    ['unreachable', () => Promise.reject(new TypeError('fetch failed')), 'We could not reach the sign-in service. Please try again in a minute.'],
    ['switched off', () => pysFail(503, 'SELLER_PORTAL_DISABLED', 'x'), 'The seller area is not available yet.'],
  ])('%s -> Supabase is not called', async (_name, attempt, error) => {
    pys(attempt);
    const { sellerSignIn } = await actions();
    expect(await sellerSignIn({}, form(GOOD))).toEqual({ error });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(logged()).toBe('[]');
  });

  it('a good sign-in calls /sign-in/success with the new token; its failure does not stop the sign-in', async () => {
    const { sellerSignIn } = await actions();
    const successes: Array<Answer | undefined> = [undefined, () => pysFail(503, 'SIGN_IN_CHECK_UNAVAILABLE', 'x'), () => Promise.reject(new TypeError('fetch failed'))];
    for (const success of successes) {
      fetchMock.mockClear();
      pys(allowed, success);
      expect(await redirectOf(sellerSignIn({}, form(GOOD)))).toBe('/seller');
      expect(calledUrls()).toEqual([ATTEMPT, SUCCESS]);
      expect(fetchMock.mock.calls[1][1].headers['X-PYS-Actor-Token']).toBe(ACTOR_TOKEN);
    }
    expect(logged()).toBe('[]');
  });

  it('gives the same message for a wrong password and an unknown email', async () => {
    const { sellerSignIn } = await actions();
    auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { status: 400, code: 'invalid_credentials' } });
    const wrong = await sellerSignIn({}, form({ email: 'asha@coolco.example', password: 'wrong-password' }));
    const unknown = await sellerSignIn({}, form({ email: 'nobody@example.com', password: 'wrong-password' }));
    expect(wrong).toEqual({ error: 'Email or password is wrong.' });
    expect(unknown).toEqual(wrong);
  });

  it('a thrown sign-in call is treated as "could not reach the service" (T4-4)', async () => {
    const { sellerSignIn } = await actions();
    auth.signInWithPassword.mockRejectedValue(new Error('fetch failed for pw-pw-pw-pw-1'));
    const state = await sellerSignIn({}, form({ email: 'a@b.example', password: 'pw-pw-pw-pw-1' }));
    expect(state).toEqual({ error: 'We could not reach the sign-in service. Please try again in a minute.' });
    expect(logged()).toBe('[]');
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
    expect(html).toContain('Hello, CoolCo Appliances');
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

  it('M-3: shows only the "not active" banner for a seller waiting for review or refused', async () => {
    signedIn();
    for (const status of ['PENDING_REVIEW', 'REJECTED']) {
      fetchMock.mockResolvedValue(json(200, { success: true, data: { ...ME, seller: { ...ME.seller, status } } }));
      const html = await text();
      expect(html).toContain('Your seller account is not active.');
      expect(html).toMatch(/<h1[^>]*>Seller area<\/h1>/);
      expect(html).not.toContain('CoolCo Appliances');
      expect(html).not.toContain('coming soon');
    }
  });

  it('every message view has a heading (T4-6)', async () => {
    signedIn();
    fetchMock.mockResolvedValue(pysFail(503, 'SELLER_PORTAL_DISABLED', 'x'));
    expect(await text()).toMatch(/<h1[^>]*>Seller area<\/h1>/);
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

describe('/seller/login page (F-2 notice)', () => {
  const login = async (params: Record<string, string | string[]>) => {
    const Page = (await import('@/app/seller/(auth)/login/page')).default;
    return renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
  };
  const SAVED = 'Your password is saved. Please sign in.';

  it('shows the exact sentence for the password-saved flag', async () => {
    const html = await login({ notice: 'password-saved' });
    expect(html).toContain(SAVED);
    expect(html).toMatch(/role="status"[^>]*>Your password is saved\. Please sign in\.</);
  });

  it('shows nothing for an unknown or crafted value, and never echoes it', async () => {
    for (const notice of ['other', 'Your account is locked. Call 0000', '<b>x</b>', 'constructor', '__proto__', 'toString', '']) {
      const html = await login({ notice });
      expect(html).not.toContain(SAVED);
      if (notice) expect(html).not.toContain(notice);
    }
    expect(await login({})).not.toContain(SAVED);
    // Only the first value counts, and it must be the flag itself.
    expect(await login({ notice: ['password-saved', 'x'] })).toContain(SAVED);
    expect(await login({ notice: ['x', 'password-saved'] })).not.toContain(SAVED);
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

  it('the page without a link says the link was sent, not emailed (M-4)', async () => {
    const html = await welcome({});
    expect(html).toContain('Open the link ESS sent you to set up your account.');
    expect(html).not.toContain('emailed');
  });

  it('I-2: the password step is only for a first password; anyone else goes to /seller', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: ME })); // password already set
    const Page = (await import('@/app/seller/(auth)/welcome/page')).default;
    expect(await redirectOf(Page({ searchParams: Promise.resolve({ step: 'password' }) }))).toBe('/seller');
    for (const answer of [pysFail(403, 'ACCESS_EXPIRED', 'x'), pysFail(503, 'SELLER_PORTAL_DISABLED', 'x'), pysFail(500, 'INTERNAL_SERVER_ERROR', 'x')]) {
      fetchMock.mockResolvedValue(answer);
      expect(await redirectOf(Page({ searchParams: Promise.resolve({ step: 'password' }) }))).toBe('/seller');
    }
  });

  it('shows the password form on the password step to a signed-in person, and sends others to sign in', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ...ME, mustChangePassword: true } }));
    expect(await welcome({ step: 'password' })).toContain('Choose your password');
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    vi.resetModules();
    const Page = (await import('@/app/seller/(auth)/welcome/page')).default;
    expect(await redirectOf(Page({ searchParams: Promise.resolve({ step: 'password' }) }))).toBe('/seller/login');
  });
});

describe('seller privacy notice (S14 R2.5)', () => {
  const words = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
  const page = async () => (await import('@/app/seller/(auth)/privacy/page')).default;
  const privacy = async () => renderToStaticMarkup(await (await page())());

  it('shows without a session, and never asks who is there', async () => {
    const html = await privacy();
    expect(words(html)).toContain('Seller privacy notice');
    expect(auth.getUser).not.toHaveBeenCalled();
    expect(auth.getSession).not.toHaveBeenCalled();
  });

  it('says what is kept, for how long, who to contact and what the seller must do with customer details', async () => {
    const text = words(await privacy());
    for (const part of [
      'your name, your email address',
      'one-way',
      'about 2 days',
      'Activity',
      'no automatic deletion',
      'only to answer that enquiry',
      'extremess0121@gmail.com',
      '+91 7977805245',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/anonym|draft/i);
  });

  it('is not indexed and not stored', async () => {
    const { metadata } = await import('@/app/seller/layout');
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect((await import('@/app/seller/(auth)/privacy/page')).metadata.robots).toBeUndefined(); // nothing overrides the layout
    const { NextRequest } = await import('next/server');
    const { proxy } = await import('@/proxy');
    const res = await proxy(new NextRequest('https://ess.example/seller/privacy'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('says where each company works only where that is known', async () => {
    const text = words(await privacy());
    expect(text).toContain('Mumbai, India');
    expect(text).toContain('Render runs our business system in Singapore.');
    expect(text).toContain('Vercel runs this website.');
    expect(text).not.toContain('United States');
  });

  it('says what anyone can see and what a customer receives', async () => {
    const text = words(await privacy());
    for (const part of [
      'anyone can see',
      "your business's name, legal name, address, GSTIN, phone, email",
      'grievance contact (name, email and phone)',
      'return policy',
      'public web address as soon as you upload it',
      'emailed to the customer',
      'if they gave an email address',
      'tracking page',
    ]) {
      expect(text).toContain(part);
    }
  });

  it('shows when it was last updated', async () => {
    expect(words(await privacy())).toContain('Last updated Fri, 25 Dec 2026');
  });

  it('its Back link goes to /seller, which sends each person to the right place', async () => {
    const html = await privacy();
    expect(html).toMatch(/<a [^>]*href="\/seller"[^>]*>Back</);
    expect(html).not.toContain('Back to sign in');

    const { NextRequest } = await import('next/server');
    const { proxy } = await import('@/proxy');
    const open = () => proxy(new NextRequest('https://ess.example/seller'));
    const home = async () => (await import('@/app/seller/(panel)/page')).default();
    // no session: sign in
    expect((await open()).headers.get('location')).toBe('https://ess.example/seller/login?next=%2Fseller');
    signedIn();
    expect((await open()).headers.get('location')).toBeNull();
    // first password due: back to the password step, whichever way PYS says it
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ...ME, mustChangePassword: true } }));
    expect(await redirectOf(home())).toBe('/seller/welcome?step=password');
    fetchMock.mockResolvedValue(pysFail(403, 'PASSWORD_CHANGE_REQUIRED', 'x'));
    expect(await redirectOf(home())).toBe('/seller/welcome?step=password');
    // signed in: the home page
    fetchMock.mockImplementation(async () => json(200, { success: true, data: ME }));
    expect(renderToStaticMarkup(await home())).toContain('CoolCo Appliances');
    // switched off
    fetchMock.mockImplementation(async () => pysFail(503, 'SELLER_PORTAL_DISABLED', 'x'));
    expect(renderToStaticMarkup(await home())).toContain('The seller area is not available yet.');
  });

  it('is linked from the sign-in page', async () => {
    const Page = (await import('@/app/seller/(auth)/login/page')).default;
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/href="\/seller\/privacy"[^>]*>Seller privacy notice</);
  });

  it('is linked from the first password, with the confirm sentence', async () => {
    signedIn();
    fetchMock.mockResolvedValue(json(200, { success: true, data: { ...ME, mustChangePassword: true } }));
    const Page = (await import('@/app/seller/(auth)/welcome/page')).default;
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ step: 'password' }) }));
    expect(words(html)).toContain('By continuing you confirm that you have read the seller privacy notice.');
    expect(html).toMatch(/href="\/seller\/privacy"[^>]*>seller privacy notice</);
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

  it('does not touch Supabase for the invite link page, sign-in or sign-out', async () => {
    await call(`/seller/welcome?token_hash=${HASH}&type=recovery`);
    await call('/seller/login');
    await call('/seller/sign-out', 'POST');
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('refreshes the session on the password step (T4-2), without sending anyone away', async () => {
    signedIn();
    const res = await call('/seller/welcome?step=password');
    expect(auth.getUser).toHaveBeenCalled();
    expect(res.headers.get('location')).toBeNull();
    expectLocked(res);
  });
});

describe('local test sign-in for the seller area (mock PYS only)', () => {
  const call = async (path: string) => {
    const { NextRequest } = await import('next/server');
    const { proxy } = await import('@/proxy');
    return proxy(new NextRequest(`https://ess.example${path}`, { headers: { cookie: 'ess-seller-dev=dev-seller-token' } }));
  };

  it('counts only outside production with PYS on this computer', async () => {
    jar.set('ess-seller-dev', 'dev-seller-token');
    vi.stubEnv('PYS_API_URL', 'http://localhost:4010');
    const { getSellerSession } = await import('@/lib/seller/session');
    expect(await getSellerSession()).toEqual({ accessToken: 'dev-seller-token' });
    expect((await call('/seller/products')).headers.get('location')).toBeNull();
  });

  it('is ignored with a real PYS, in production, or with any other value', async () => {
    jar.set('ess-seller-dev', 'dev-seller-token');
    vi.stubEnv('PYS_API_URL', 'https://pys.test');
    expect(await (await import('@/lib/seller/session')).getSellerSession()).toBeNull();
    expect((await call('/seller/products')).headers.get('location')).toContain('/seller/login');

    vi.resetModules();
    vi.stubEnv('PYS_API_URL', 'http://localhost:4010');
    vi.stubEnv('NODE_ENV', 'production');
    expect(await (await import('@/lib/seller/session')).getSellerSession()).toBeNull();
    expect((await call('/seller/products')).headers.get('location')).toContain('/seller/login');

    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'development');
    jar.set('ess-seller-dev', 'dev-admin-token');
    expect(await (await import('@/lib/seller/session')).getSellerSession()).toBeNull();
  });
});
