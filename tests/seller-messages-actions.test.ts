import { beforeEach, describe, expect, it, vi } from 'vitest';

// The real mark-read actions against a fake PYS client (real error classes).
let refusal: Error | undefined;
const calls: Array<{ method: string; path: string; body: unknown }> = [];
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    if (refusal) throw refusal;
    return {};
  },
}));
class Redirected extends Error {}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));

import { markMessageRead, markMessagesRead } from '@/app/seller/actions/messages';
import { PysError } from '@/lib/pys/client';
import { SellerAuthError, SellerDisabledError, SellerForbiddenError } from '@/lib/seller/pys-seller';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FAILED = { error: 'We could not mark this as read. Please try again in a minute.' };

beforeEach(() => {
  calls.length = 0;
  refusal = undefined;
});

describe('marking messages as read', () => {
  it('sends exactly the ids', async () => {
    expect(await markMessagesRead([id(1), id(2)])).toEqual({ ok: true });
    expect(calls).toEqual([{ method: 'POST', path: '/notifications/read', body: { ids: [id(1), id(2)] } }]);
  });

  it('marks one message by its own address, without a body', async () => {
    expect(await markMessageRead(id(3))).toEqual({ ok: true });
    expect(calls).toEqual([{ method: 'POST', path: `/notifications/${id(3)}/read`, body: undefined }]);
  });

  it('takes 20 ids', async () => {
    expect(await markMessagesRead(Array.from({ length: 20 }, (_, i) => id(i)))).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['no ids', []],
    ['21 ids', Array.from({ length: 21 }, (_, i) => id(i))],
    ['an id that is a path', [id(1), '../me']],
    ['an empty id', ['']],
    ['a number', [5]],
    ['not a list', 'x'],
  ])('refuses %s without calling PYS', async (_name, ids) => {
    expect(await markMessagesRead(ids as string[])).toEqual(FAILED);
    expect(calls).toEqual([]);
  });

  it.each(['', '../x', 'a b', 'a?b', 'x'.repeat(101), 5])('refuses the single id %j without calling PYS', async (bad) => {
    expect(await markMessageRead(bad as string)).toEqual(FAILED);
    expect(calls).toEqual([]);
  });

  it.each([
    [new SellerAuthError(), { authError: true, error: 'Please sign in again.' }],
    [new SellerDisabledError(), { error: 'The seller area is not available yet.' }],
    [new SellerForbiddenError('PASSWORD_CHANGE_REQUIRED'), { passwordStep: true, error: 'Please set your password first.' }],
    [new SellerForbiddenError('FORBIDDEN', 'Your seller account is suspended.'), { readOnly: true, error: 'Your seller account is suspended.' }],
    [new SellerForbiddenError('FORBIDDEN', 'something else'), { error: 'This account has no access to the seller area.' }],
    [new PysError(500, 'INTERNAL_SERVER_ERROR', 'boom'), FAILED],
    [new TypeError('fetch failed'), FAILED],
  ])('turns %o into %o, for the page and for one message', async (err, expected) => {
    refusal = err;
    expect(await markMessagesRead([id(1)])).toEqual(expected);
    expect(await markMessageRead(id(1))).toEqual(expected);
  });
});
