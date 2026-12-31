// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';

class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: () => undefined,
}));
let seenPath: string | null = null;
vi.mock('next/headers', () => ({ headers: async () => new Headers(seenPath ? { 'x-ess-admin-path': seenPath } : {}) }));
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ connection: async () => undefined }));

const token = (aal?: string) => `h.${Buffer.from(JSON.stringify({ aal })).toString('base64url')}.s`;
type App = { id: string; factor_type: string; status: string };
let apps: App[];
let person: { factors?: App[] } | null;
let access: string;
const mfa = {
  listFactors: vi.fn(async (): Promise<unknown> => ({ data: { all: apps }, error: null })),
  unenroll: vi.fn(async () => ({ data: {}, error: null })),
  enroll: vi.fn(async () => ({ data: { id: 'new', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg fill="#000"/>', secret: 'KEY234' } }, error: null })),
  challengeAndVerify: vi.fn(async (): Promise<{ error: unknown }> => ({ error: null })),
};
const updateUser = vi.fn(async (): Promise<unknown> => ({ error: { code: 'insufficient_aal' } }));
vi.mock('@/lib/admin/supabase-server', () => ({
  createSupabaseServer: async () => ({
    auth: {
      mfa,
      updateUser,
      getUser: async () => ({ data: { user: person } }),
      getSession: async () => ({ data: { session: person && { access_token: access } } }),
    },
  }),
}));
vi.mock('@/lib/admin/session', () => ({ getAdminSession: async () => ({ accessToken: access }) }));
const pysRequest = vi.fn();
vi.mock('@/lib/pys/client', async (load) => ({ ...(await load<typeof import('@/lib/pys/client')>()), pysRequest: (...a: unknown[]) => pysRequest(...a) }));

import { checkSecondStep, startSecondStep } from '@/app/admin/actions/second-step';
import { setNewPassword } from '@/app/admin/actions/auth';
import AdminSecondStepPage from '@/app/admin/(auth)/second-step/page';
import { adminGate } from '@/lib/admin/gate';
import { guardAdmin } from '@/lib/admin/guard';
import { AdminAuthError, adminRequest } from '@/lib/admin/pys-admin';
import { tokenLevel } from '@/lib/admin/second-step';
import { PysError } from '@/lib/pys/client';

const app = (id: string, status: string): App => ({ id, factor_type: 'totp', status });
const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};
const whereTo = (p: Promise<unknown>) => p.then(() => 'nowhere', (e) => (e instanceof Redirected ? e.url : Promise.reject(e)));
const logged: unknown[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  apps = [app('f1', 'verified')];
  person = { factors: apps };
  access = token('aal1');
  seenPath = null;
  logged.length = 0;
  for (const m of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a) => void logged.push(...a));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PYS asks for the code', () => {
  const refused = () => pysRequest.mockRejectedValue(new PysError(403, 'SECOND_STEP_REQUIRED', 'x'));

  it('a page goes to the code page and comes back to itself', async () => {
    refused();
    seenPath = '/admin/enquiries?status=NEW';
    expect(await whereTo(guardAdmin(adminRequest('GET', '/enquiries')))).toBe('/admin/second-step?next=%2Fadmin%2Fenquiries%3Fstatus%3DNEW');
  });

  it('a form or photo route that only knows "sign in again" still gets that', async () => {
    refused();
    await expect(adminRequest('POST', '/x')).rejects.toBeInstanceOf(AdminAuthError);
  });
});

describe('the gate', () => {
  it('the code page needs a session, and is open to someone who must also change the password', () => {
    expect(adminGate('/admin/second-step', false)?.redirect).toContain('/admin/login');
    expect(adminGate('/admin/second-step', true, true)).toBeNull();
  });

  it('a new password for someone who has set it up: the code first, then back', async () => {
    const fd = form({ password: 'long-enough-1', confirm: 'long-enough-1' });
    expect(await whereTo(setNewPassword({}, fd))).toBe('/admin/second-step?next=%2Fadmin%2Fchange-password');
  });
});

describe('checkSecondStep', () => {
  it('checks the account\'s own app, whatever the form says, and goes on', async () => {
    apps = [app('unfinished', 'unverified'), app('f1', 'verified')];
    expect(await whereTo(checkSecondStep({}, form({ code: '123 456', factorId: 'evil', next: '/admin/prices' })))).toBe('/admin/prices');
    expect(mfa.challengeAndVerify).toHaveBeenCalledExactlyOnceWith({ factorId: 'f1', code: '123456' });
  });

  it('never goes on to another site', async () => {
    expect(await whereTo(checkSecondStep({}, form({ code: '123456', next: 'https://evil.example/admin' })))).toBe('/admin');
  });

  it.each([
    [{ code: 'mfa_verification_failed', status: 422 }, 'This code is not right. Wait for the next code and try again.'],
    [{ code: 'over_request_rate_limit', status: 429 }, 'Too many tries. Please wait a minute and try again.'],
    [{ code: 'unexpected_failure', status: 500, message: 'inner detail' }, 'We could not check the code. Please try again in a minute.'],
  ])('%o: plain words, one try, nothing logged', async (error, text) => {
    mfa.challengeAndVerify.mockResolvedValue({ error });
    expect(await checkSecondStep({}, form({ code: '123456' }))).toEqual({ error: text });
    expect(mfa.challengeAndVerify).toHaveBeenCalledTimes(1);
    expect(logged).toEqual([]);
  });

  it('two addresses of our own server: one more try, not more', async () => {
    mfa.challengeAndVerify.mockResolvedValue({ error: { code: 'mfa_ip_address_mismatch', status: 422 } });
    expect((await checkSecondStep({}, form({ code: '123456' }))).error).toBeTruthy();
    expect(mfa.challengeAndVerify).toHaveBeenCalledTimes(2);
    mfa.challengeAndVerify.mockReset().mockResolvedValueOnce({ error: { code: 'mfa_ip_address_mismatch' } }).mockResolvedValue({ error: null });
    expect(await whereTo(checkSecondStep({}, form({ code: '123456' })))).toBe('/admin');
  });

  it('letters or too few numbers are not sent; an ended session signs in again', async () => {
    expect(await checkSecondStep({}, form({ code: '12a' }))).toEqual({ error: 'Type the 6 numbers from the app.' });
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled();
    person = null;
    expect(await whereTo(checkSecondStep({}, form({ code: '123456' })))).toContain('/admin/login?expired=1');
  });
});

describe('startSecondStep', () => {
  it('removes only an unfinished set-up, then gives a picture and the key', async () => {
    apps = [app('old', 'unverified')];
    expect(await startSecondStep({}, form({ next: '/admin/prices' }))).toEqual({ setUp: { picture: 'data:image/svg+xml;utf-8,%3Csvg%20fill%3D%22%23000%22%2F%3E', key: 'KEY234' } });
    expect(mfa.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: 'old' });
    expect(logged).toEqual([]);
  });

  it('Supabase gives no answer: nothing is started', async () => {
    mfa.listFactors.mockResolvedValueOnce({ data: null, error: { status: 0 } });
    expect((await startSecondStep({}, form({ next: '/admin/prices' }))).error).toBeTruthy();
    expect(mfa.enroll).not.toHaveBeenCalled();
  });
});

describe('a page that is out of date', () => {
  it('Start when it is set up already: no second set-up, the page looks again', async () => {
    expect(await whereTo(startSecondStep({}, form({ next: '/admin/prices' })))).toBe('/admin/second-step?next=%2Fadmin%2Fprices');
    expect(mfa.enroll).not.toHaveBeenCalled();
  });

  it('a code when the app was removed (lost phone): the page looks again and offers the set-up', async () => {
    apps = [];
    expect(await whereTo(checkSecondStep({}, form({ code: '123456', next: '/admin/prices' })))).toBe('/admin/second-step?next=%2Fadmin%2Fprices');
  });
});

describe('the page', () => {
  const open = async () => {
    const page = AdminSecondStepPage({ searchParams: Promise.resolve({ next: '/admin/prices' }) }) as ReactElement;
    await act(async () => void render(page));
  };

  it('set up: asks for the code; Sign out is there', async () => {
    // the page's inner part is a server component: called here, then rendered
    const page = AdminSecondStepPage({ searchParams: Promise.resolve({}) }) as ReactElement<{ children: ReactElement<{ children: ReactElement }>[] }>;
    const step = page.props.children[0].props.children as ReactElement<{ searchParams: Promise<object> }>;
    const Step = step.type as (p: { searchParams: Promise<object> }) => Promise<ReactElement>;
    const shown = async () => {
      cleanup();
      render(await Step({ searchParams: Promise.resolve({ next: '/admin/prices' }) }));
    };
    await shown();
    expect(screen.getByLabelText(/^Code from/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to the overview' }).getAttribute('href')).toBe('/admin');
    expect(document.querySelector('input[name="next"]')!.getAttribute('value')).toBe('/admin/prices');

    person = {};
    apps = [];
    await shown();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })));
    expect(screen.getByText('KEY234')).toBeTruthy();
    expect(screen.getByLabelText(/^Code from/)).toBeTruthy();

    access = token('aal2');
    await shown();
    expect(screen.getByRole('status').textContent).toBe('The second step is on for your account.');
  });

  it('has Sign out, also while loading', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});

it('tokenLevel: anything unclear is password only', () => {
  expect(tokenLevel(token('aal2'))).toBe('aal2');
  for (const t of [token('aal1'), token(), 'aal2', '', 'a.%%.c']) expect(tokenLevel(t)).toBe('aal1');
});
