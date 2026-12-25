import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { connectionIp, hashClientIp } from '@/lib/client-ip';

// S14 R2.5: the website asks PYS before each password check. The real signed client runs here; only fetch is faked.

const IP = '203.0.113.7';
const EMAIL = 'asha@coolco.example';
const TOKEN = 'new-token-abc.def.ghi';
const SECRET = 'secret-123';
const UNREACHABLE = { ok: false, reason: 'unreachable', error: 'We could not reach the sign-in service. Please try again in a minute.' };

let reqHeaders: Headers;
vi.mock('next/headers', () => ({ headers: async () => reqHeaders }));

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pysOk = (data: unknown) => json(200, { success: true, data });
const pysFail = (status: number, code: string, details?: unknown) => json(status, { success: false, error: { code, message: `PYS text for ${EMAIL}`, details } });

type Call = [string, RequestInit & { headers: Record<string, string> }];
let fetchMock: ReturnType<typeof vi.fn>;
let logs: ReturnType<typeof vi.spyOn>[];
const call = (i = 0) => fetchMock.mock.calls[i] as Call;
const sent = (i = 0) => JSON.parse(call(i)[1].body as string);

/** A server that never answers: only the caller's own time limit ends the wait. */
const hangs = (_url: string, init: RequestInit) =>
  new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

beforeEach(() => {
  vi.resetModules();
  reqHeaders = new Headers({ 'x-forwarded-for': `${IP}, 10.0.0.1` });
  vi.stubEnv('PYS_API_URL', 'https://pys.test');
  vi.stubEnv('PYS_INTEGRATION_KEY_ID', 'essweb_test');
  vi.stubEnv('PYS_INTEGRATION_SECRET', SECRET);
  fetchMock = vi.fn(async () => pysOk({ allowed: true }));
  vi.stubGlobal('fetch', fetchMock);
  logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
});
afterEach(() => {
  // Nothing is written to the console, whatever happened in the test.
  const logged = logs.flatMap((s) => s.mock.calls);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(logged).toEqual([]);
});

const lib = () => import('@/lib/sign-in-limit');

describe('askToSignIn', () => {
  it.each(['seller', 'admin'] as const)('asks the signed %s route, with no session token', async (area) => {
    const { askToSignIn } = await lib();
    expect(await askToSignIn(area, EMAIL)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = call();
    expect(url).toBe(`https://pys.test/api/v1/ess/${area}/sign-in/attempt`);
    expect(init.method).toBe('POST');
    expect(init.headers['X-PYS-Signature']).toBeTruthy();
    expect(init.headers).not.toHaveProperty('X-PYS-Actor-Token');
  });

  it('sends the visitor fingerprint from hashClientIp, never the address', async () => {
    const { askToSignIn } = await lib();
    await askToSignIn('seller', EMAIL);
    expect(sent()).toEqual({ email: EMAIL, clientIpHash: hashClientIp(reqHeaders, SECRET) });
    expect(sent().clientIpHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(call())).not.toContain(IP);
  });

  it.each([
    [14, 'Too many tries. Try again in 14 minutes.'],
    [1, 'Too many tries. Try again in 1 minute.'],
  ])('limited for %s: says when to try again', async (retryAfterMinutes, error) => {
    fetchMock.mockImplementation(async () => pysFail(429, 'SIGN_IN_LIMITED', { retryAfterMinutes }));
    const { askToSignIn } = await lib();
    expect(await askToSignIn('seller', EMAIL)).toEqual({ ok: false, reason: 'limited', error });
  });

  it('the seller switch off and a refused email have their own texts', async () => {
    const { askToSignIn } = await lib();
    fetchMock.mockImplementation(async () => pysFail(503, 'SELLER_PORTAL_DISABLED'));
    expect(await askToSignIn('seller', EMAIL)).toEqual({ ok: false, reason: 'off', error: 'The seller area is not available yet.' });
    fetchMock.mockImplementation(async () => pysFail(422, 'VALIDATION_ERROR', [{ field: 'email', message: 'Invalid email' }]));
    expect(await askToSignIn('seller', 'not-an-email')).toEqual({ ok: false, reason: 'invalid', error: 'Email or password is wrong.' });
  });

  const answers: Array<[string, () => Promise<Response>]> = [
    ['Render 429 without a code', async () => new Response('<html>Too Many Requests</html>', { status: 429 })],
    ['RATE_LIMIT_EXCEEDED', async () => pysFail(429, 'RATE_LIMIT_EXCEEDED')],
    ['SIGN_IN_LIMITED without details', async () => pysFail(429, 'SIGN_IN_LIMITED')],
    ['SIGN_IN_LIMITED with text for minutes', async () => pysFail(429, 'SIGN_IN_LIMITED', { retryAfterMinutes: 'soon' })],
    ['SIGN_IN_LIMITED with another status', async () => pysFail(400, 'SIGN_IN_LIMITED', { retryAfterMinutes: 5 })],
    ['404', async () => pysFail(404, 'NOT_FOUND')],
    ['401 bad signature', async () => pysFail(401, 'INVALID_SIGNATURE')],
    ['counting failed', async () => pysFail(503, 'SIGN_IN_CHECK_UNAVAILABLE')],
    ['network down', async () => Promise.reject(new TypeError(`fetch failed for ${EMAIL}`))],
    ['200 that is not from PYS', async () => new Response('<html>Waking up</html>', { status: 200 })],
    ['200 without allowed', async () => pysOk({})],
  ];
  it.each(answers)('%s -> the not-reachable text, never "undefined minutes", asked once', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    const { askToSignIn } = await lib();
    expect(await askToSignIn('seller', EMAIL)).toEqual(UNREACHABLE);
    expect(fetchMock).toHaveBeenCalledTimes(1); // a retry would count the try twice
  });

  it('timeout -> the not-reachable text after 55 seconds, asked once', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(hangs);
    const { askToSignIn } = await lib();
    const done = vi.fn();
    const asked = askToSignIn('seller', EMAIL).then(done);
    await vi.advanceTimersByTimeAsync(54_900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await asked;
    expect(done).toHaveBeenCalledWith(UNREACHABLE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('no PYS key on this server -> not reachable, nothing sent', async () => {
    vi.stubEnv('PYS_INTEGRATION_SECRET', '');
    const { askToSignIn } = await lib();
    expect(await askToSignIn('admin', EMAIL)).toEqual(UNREACHABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('signInWorked', () => {
  it.each(['seller', 'admin'] as const)('tells the %s route with the new token; success gets the same fingerprint as the attempt', async (area) => {
    const { askToSignIn, signInWorked } = await lib();
    await askToSignIn(area, EMAIL);
    await signInWorked(area, TOKEN);
    const [url, init] = call(1);
    expect(url).toBe(`https://pys.test/api/v1/ess/${area}/sign-in/success`);
    expect(init.method).toBe('POST');
    expect(init.headers['X-PYS-Actor-Token']).toBe(TOKEN);
    expect(sent(1)).toEqual({ clientIpHash: sent(0).clientIpHash });
    expect(sent(1).clientIpHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never throws, whatever PYS answers', async () => {
    const { signInWorked } = await lib();
    for (const answer of [async () => pysFail(401, 'UNAUTHORIZED'), async () => pysFail(503, 'SIGN_IN_CHECK_UNAVAILABLE'), async () => Promise.reject(new TypeError('down'))]) {
      fetchMock.mockImplementation(answer);
      await expect(signInWorked('seller', TOKEN)).resolves.toBeUndefined();
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('waits 5 seconds at most', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(hangs);
    const { signInWorked } = await lib();
    const done = vi.fn();
    const told = signInWorked('seller', TOKEN).then(done);
    await vi.advanceTimersByTimeAsync(4_900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await told;
    expect(done).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('the visitor fingerprint counts one connection once', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:12:34:aaaa:bbbb:cccc:dddd', '2001:db8:12:34::/64'],
    ['2001:DB8:0012:0034::1', '2001:db8:12:34::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['::ffff:1.2.3.4', '1.2.3.4'],
    ['::FFFF:102:304', '1.2.3.4'],
    ['0:0:0:0:0:ffff:0102:0304', '1.2.3.4'],
    ['unknown', undefined],
    ['999.1.1.1', undefined],
    ['2001:db8::1::2', undefined],
    ['', undefined],
  ])('connectionIp(%s) -> %s', (ip, expected) => {
    expect(connectionIp(ip)).toBe(expected);
  });

  /** What the attempt and the success call send for a visitor at this address. */
  async function fingerprint(ip?: string): Promise<string | undefined> {
    reqHeaders = new Headers(ip === undefined ? {} : { 'x-forwarded-for': ip });
    fetchMock.mockClear();
    const { askToSignIn, signInWorked } = await lib();
    await askToSignIn('seller', EMAIL);
    await signInWorked('seller', TOKEN);
    expect(sent(1).clientIpHash).toBe(sent(0).clientIpHash);
    return sent(0).clientIpHash;
  }

  it('same /64 -> same fingerprint, another /64 -> another; attempt and success send the same', async () => {
    const one = await fingerprint('2001:db8:12:34::1');
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint('2001:db8:12:34:ffff:1:2:3')).toBe(one);
    expect(await fingerprint('2001:db8:12:35::1')).not.toBe(one);
  });

  it('::ffff:1.2.3.4 counts as 1.2.3.4', async () => {
    const plain = await fingerprint('1.2.3.4');
    expect(plain).toMatch(/^[0-9a-f]{64}$/);
    expect(await fingerprint('::ffff:1.2.3.4')).toBe(plain);
    expect(await fingerprint('::ffff:102:304')).toBe(plain);
  });

  it('an unreadable or missing address sends no fingerprint', async () => {
    expect(await fingerprint('unknown')).toBeUndefined();
    expect(await fingerprint()).toBeUndefined();
  });

  it('hashClientIp itself is unchanged for its other callers (full address, as written)', () => {
    for (const ip of ['1.2.3.4', '2001:db8:12:34::1', '::ffff:1.2.3.4', 'unknown']) {
      expect(hashClientIp(new Headers({ 'x-forwarded-for': `${ip}, 10.0.0.1` }), SECRET)).toBe(createHash('sha256').update(`${ip}${SECRET}`).digest('hex'));
    }
    expect(hashClientIp(new Headers({ 'x-real-ip': '1.2.3.4' }), SECRET)).toBe(createHash('sha256').update(`1.2.3.4${SECRET}`).digest('hex'));
    expect(hashClientIp(new Headers(), SECRET)).toBeUndefined();
  });
});

it('no console call in the sign-in files (static check)', () => {
  for (const file of ['src/lib/sign-in-limit.ts', 'src/app/seller/actions/auth.ts', 'src/app/admin/actions/auth.ts']) {
    expect(readFileSync(file, 'utf8')).not.toMatch(/console\./);
  }
});
