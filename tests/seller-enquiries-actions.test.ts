import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real actions and the real sellerRequest run; only the signed PYS call and the session are faked, so these tests
// show what reaches PYS and what each PYS answer turns into.

type Call = { method: string; path: string; body?: unknown };
const calls: Call[] = [];
let answer: () => unknown = () => undefined;
vi.mock('@/lib/pys/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pys/client')>()),
  pysRequest: async (method: string, path: string, opts: { body?: unknown } = {}) => {
    calls.push({ method, path, body: opts.body });
    return answer();
  },
}));
let session: { accessToken: string } | null = { accessToken: 'test-token' };
vi.mock('@/lib/seller/session', () => ({ getSellerSession: async () => session }));
vi.mock('next/server', () => ({ connection: async () => undefined }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => undefined }));

import { PysError } from '@/lib/pys/client';
import { closeSellerEnquiry, sendSellerPrice } from '@/app/seller/actions/enquiries';
import { SELLER_ENQUIRY_TABS, SELLER_ENQUIRY_TEXT, sellerEnquiriesHref } from '@/lib/seller/enquiries';

const LINE = '5b0f3c1e-8a2d-4f6b-9c3e-1d2a3b4c5d6e';
const AT = '2026-12-23T09:15:30.123456+00:00';
const LINK = 'Links, email addresses and payment IDs are not allowed in this note.';
const CHANGED = 'This enquiry changed. Reload it and try again.';
const SUSPENDED = 'Your seller account is suspended. Customer details are not available.';

const form = (total: string, note = '') => {
  const fd = new FormData();
  fd.set('total', total);
  fd.set('note', note);
  return fd;
};
const price = (total = '40,500', note = '', at: string | null = null) => sendSellerPrice(LINE, at, {}, form(total, note));
const refuse = (status: number, code: string, message: string, details?: unknown) => {
  answer = () => {
    throw new PysError(status, code, message, details);
  };
};

const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));

beforeEach(() => {
  calls.length = 0;
  session = { accessToken: 'test-token' };
  answer = () => ({ lineId: LINE, status: 'QUOTED', updated: false, emailed: true });
});
afterEach(() => {
  for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
});

describe('sendSellerPrice', () => {
  it('sends the price, note and the price time exactly as loaded', async () => {
    await expect(sendSellerPrice(LINE, AT, {}, form('₹40,500', '  Free installation.  '))).resolves.toEqual({ ok: true });
    expect(calls).toStrictEqual([
      { method: 'POST', path: `/seller/enquiries/${LINE}/quote`, body: { total: 40500, note: 'Free installation.', expectedQuotedAt: AT } },
    ]);
  });

  it('sends null for no note and no earlier price', async () => {
    await price('40500', '   ');
    expect(calls[0].body).toStrictEqual({ total: 40500, note: null, expectedQuotedAt: null });
  });

  // `updated` only says the line already had a price; `emailed` says whether this save sent anything.
  it('says nothing changed when PYS sent no email for an identical re-save', async () => {
    answer = () => ({ lineId: LINE, status: 'QUOTED', updated: true, emailed: false });
    await expect(price()).resolves.toEqual({ ok: true, unchanged: true });
  });

  it('is a normal success when an identical re-save queued the missing email', async () => {
    answer = () => ({ lineId: LINE, status: 'QUOTED', updated: true, emailed: true });
    await expect(price()).resolves.toEqual({ ok: true });
  });

  it.each(['', 'forty thousand', '0', '-5', '10000001'])('refuses the price "%s" without calling PYS', async (total) => {
    const state = await price(total);
    expect(state.fields?.total).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('refuses a 501-character note and accepts 500', async () => {
    await expect(price('40500', 'a'.repeat(501))).resolves.toEqual({ fields: { note: SELLER_ENQUIRY_TEXT.noteTooLong } });
    expect(calls).toHaveLength(0);
    await price('40500', 'a'.repeat(500));
    expect(calls).toHaveLength(1);
  });

  it.each(['pay at https://x.y', 'www.shop.example', 'name@okbank', 'see mysite.in'])('refuses the note "%s" without calling PYS', async (note) => {
    await expect(price('40500', note)).resolves.toEqual({ fields: { note: LINK } });
    expect(calls).toHaveLength(0);
  });

  it('accepts a note with a price and a phone number', async () => {
    await expect(price('40500', '1.5 ton, fitting ₹1,500 extra. Call 98200 12345')).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(1);
  });

  it.each([undefined, '', 7])('asks for a reload when the loaded price time is %s', async (at) => {
    await expect(sendSellerPrice(LINE, at as unknown as string, {}, form('40500'))).resolves.toEqual({ conflict: true, error: CHANGED });
    expect(calls).toHaveLength(0);
  });

  it.each(['', '  ', '..', 'a/b', 'x?y=1', 'a'.repeat(101)])('treats the line id "%s" as not found without calling PYS', async (id) => {
    await expect(sendSellerPrice(id, null, {}, form('40500'))).resolves.toEqual({ notFound: true, error: SELLER_ENQUIRY_TEXT.gone });
    expect(calls).toHaveLength(0);
  });
});

describe('closeSellerEnquiry', () => {
  beforeEach(() => {
    answer = () => ({ lineId: LINE, status: 'FULFILLED' });
  });
  const path = `/seller/enquiries/${LINE}/close`;

  it('sold sends only the result', async () => {
    await expect(closeSellerEnquiry(LINE, 'SOLD', { reason: 'OTHER', note: 'x' })).resolves.toEqual({ ok: true });
    expect(calls).toStrictEqual([{ method: 'POST', path, body: { result: 'SOLD' } }]);
  });

  it('not taken sends the reason, and the note only when written', async () => {
    await closeSellerEnquiry(LINE, 'NOT_TAKEN', { reason: 'CUSTOMER_NOT_INTERESTED', note: '  ' });
    await closeSellerEnquiry(LINE, 'NOT_TAKEN', { reason: 'OTHER', note: ' Moved city. ' });
    expect(calls).toStrictEqual([
      { method: 'POST', path, body: { result: 'NOT_TAKEN', reason: 'CUSTOMER_NOT_INTERESTED' } },
      { method: 'POST', path, body: { result: 'NOT_TAKEN', reason: 'OTHER', note: 'Moved city.' } },
    ]);
  });

  it.each([
    [{}, { error: 'Choose why it was not taken.' }],
    [{ reason: 'SELLER_NO_RESPONSE' }, { error: 'Choose why it was not taken.' }],
    [{ reason: 'OTHER', note: '  ' }, { fields: { note: 'Write a short note for ESS' } }],
    [{ reason: 'OTHER', note: 'a'.repeat(501) }, { fields: { note: 'Keep the note to 500 characters or fewer.' } }],
  ])('refuses %j without calling PYS', async (extra, state) => {
    await expect(closeSellerEnquiry(LINE, 'NOT_TAKEN', extra)).resolves.toEqual(state);
    expect(calls).toHaveLength(0);
  });

  it('refuses an unknown result and a bad line id', async () => {
    await expect(closeSellerEnquiry(LINE, 'CANCELLED' as 'SOLD', {})).resolves.toEqual({ error: SELLER_ENQUIRY_TEXT.chooseResult });
    await expect(closeSellerEnquiry('..', 'SOLD', {})).resolves.toEqual({ notFound: true, error: SELLER_ENQUIRY_TEXT.gone });
    expect(calls).toHaveLength(0);
  });
});

describe.each([
  ['sendSellerPrice', () => price()],
  ['closeSellerEnquiry', () => closeSellerEnquiry(LINE, 'SOLD', {})],
])('PYS refusals: %s', (_name, run) => {
  it.each([
    ['404', 404, 'NOT_FOUND', 'Enquiry not found', { notFound: true, error: "We couldn't find this enquiry. Reload the list." }],
    ['409 changed', 409, 'CONFLICT', 'This enquiry changed, reload it.', { conflict: true, error: 'This enquiry changed, reload it.' }],
    ['409 closed', 409, 'CONFLICT', 'This enquiry is not approved yet or is already closed.', { conflict: true, error: 'This enquiry is not approved yet or is already closed.' }],
    ['409 limit', 409, 'PRICE_CHANGE_LIMIT', 'You changed this price 3 times today. Try again tomorrow or call ESS.', { conflict: true, error: 'You changed this price 3 times today. Try again tomorrow or call ESS.' }],
    ['409 unknown', 409, 'CONFLICT', 'Priya Shah 9876543210', { conflict: true, error: CHANGED }],
    ['409 listing sentence', 409, 'CONFLICT', 'This listing changed. Reload it and try again.', { conflict: true, error: CHANGED }],
    ['401', 401, 'UNAUTHORIZED', 'x', { authError: true, error: 'Please sign in again.' }],
    ['403 suspended', 403, 'FORBIDDEN', SUSPENDED, { readOnly: true, error: SUSPENDED }],
    ['403 not active', 403, 'FORBIDDEN', 'Your seller account is not active.', { readOnly: true, error: 'Your seller account is not active.' }],
    ['403 password', 403, 'PASSWORD_CHANGE_REQUIRED', 'x', { passwordStep: true, error: 'Please set your password first.' }],
    ['403 other', 403, 'FORBIDDEN', 'secret text', { error: 'This account has no access to the seller area.' }],
    ['503', 503, 'SELLER_PORTAL_DISABLED', 'x', { error: 'The seller area is not available yet.' }],
    ['500', 500, 'INTERNAL_SERVER_ERROR', 'secret text', { error: "We couldn't reach PYS. It may be waking up — try again in a minute." }],
  ])('%s', async (_case, status, code, message, state) => {
    refuse(status, code, message);
    await expect(run()).resolves.toEqual(state);
  });

  it('asks for sign-in when there is no session', async () => {
    session = null;
    await expect(run()).resolves.toEqual({ authError: true, error: 'Please sign in again.' });
    expect(calls).toHaveLength(0);
  });
});

describe('PYS 422', () => {
  const at = (field: string, message: string) => refuse(422, 'VALIDATION_ERROR', 'Request validation failed', [{ field, message }]);

  it.each([
    ['total', 'Enter the price', { fields: { total: 'Enter the price per AC, e.g. 40,500.' } }],
    ['note', LINK, { fields: { note: LINK } }],
    ['note', 'Write a short note for ESS', { fields: { note: 'Write a short note for ESS' } }],
    ['note', 'Too big: expected string to have <=500 characters', { fields: { note: 'Keep the note to 500 characters or fewer.' } }],
    ['reason', 'Invalid option', { error: 'Choose why it was not taken.' }],
    ['', 'Unrecognized key', { error: 'Please check the details and try again.' }],
  ])('on "%s": %s', async (field, message, state) => {
    at(field, message);
    await expect(price()).resolves.toEqual(state);
  });
});

describe('tabs and addresses', () => {
  it('has the three tabs, each with its own empty text', () => {
    expect(SELLER_ENQUIRY_TABS.map((t) => [t.key, t.label])).toEqual([
      ['waiting', 'Waiting for your price'],
      ['sent', 'Price sent'],
      ['closed', 'Closed'],
    ]);
    expect(new Set(SELLER_ENQUIRY_TABS.map((t) => t.empty)).size).toBe(3);
  });

  it('keeps the tab across pages (PYS counts from 1)', () => {
    expect(sellerEnquiriesHref('waiting')).toBe('/seller/enquiries?tab=waiting');
    expect(sellerEnquiriesHref('closed', 1)).toBe('/seller/enquiries?tab=closed');
    expect(sellerEnquiriesHref('sent', 3)).toBe('/seller/enquiries?tab=sent&page=3');
  });
});
