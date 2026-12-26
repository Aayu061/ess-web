import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---- Fakes: PYS (adminRequest) and Next's revalidatePath ----

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>(async () => ({ lineId: 'x', status: 'QUOTED' }));
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => revalidatePath(p) }));

import { AdminAuthError, AdminForbiddenError, AdminValidationError } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';
import { closeEnquiry, getHandoverText, handoverAction, saveNote, sendPrice, removeCustomerAction } from '@/app/admin/actions/enquiries';

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const ALREADY = 'This enquiry was already updated. Refresh to see the latest.';
const UNREACHABLE = "We couldn't reach PYS. It may be waking up — try again in a minute.";

beforeEach(() => {
  adminRequest.mockReset();
  adminRequest.mockImplementation(async () => ({ lineId: 'x', status: 'QUOTED' }));
  revalidatePath.mockClear();
});

describe('sendPrice', () => {
  it('parses the price again on the server and sends PYS rupees per AC, with the note', async () => {
    const r = await sendPrice('line-1-1', {}, form({ total: '₹1,50,000.50', note: '  Includes installation.  ' }));
    expect(r).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledTimes(1);
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-1-1/quote', { total: 150000.5, note: 'Includes installation.' });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('S08: says "unchanged" when PYS sent no email (same price and note as already sent)', async () => {
    adminRequest.mockImplementation(async () => ({ lineId: 'x', status: 'QUOTED', updated: true, emailed: false }));
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({ ok: true, unchanged: true });
    adminRequest.mockImplementation(async () => ({ lineId: 'x', status: 'QUOTED', updated: true, emailed: true }));
    expect(await sendPrice('line-1-1', {}, form({ total: '39000' }))).toEqual({ ok: true });
  });

  it('sends no note as null', async () => {
    await sendPrice('line-1-1', {}, form({ total: '40500', note: '   ' }));
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-1-1/quote', { total: 40500, note: null });
    adminRequest.mockClear();
    await sendPrice('line-1-1', {}, form({ total: '40500' }));
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-1-1/quote', { total: 40500, note: null });
  });

  it('S14 R2.3: sends the price time the row was loaded with, and leaves the key out when not given', async () => {
    await sendPrice('line-1-1', {}, form({ total: '40500' }), null);
    expect(adminRequest).toHaveBeenLastCalledWith('POST', '/enquiries/line-1-1/quote', { total: 40500, note: null, expectedQuotedAt: null });
    await sendPrice('line-1-1', {}, form({ total: '40500' }), '2026-12-23T09:15:30.123456+00:00');
    expect(adminRequest).toHaveBeenLastCalledWith('POST', '/enquiries/line-1-1/quote', { total: 40500, note: null, expectedQuotedAt: '2026-12-23T09:15:30.123456+00:00' });
    await sendPrice('line-1-1', {}, form({ total: '40500' }), undefined);
    expect(adminRequest.mock.lastCall![2]).toStrictEqual({ total: 40500, note: null });
  });

  it.each([['abc'], [''], ['0'], ['-5'], ['2,00,00,000']])('refuses the price %s without asking PYS', async (total) => {
    const r = await sendPrice('line-1-1', {}, form({ total }));
    expect(r.fields?.total).toMatch(/^(Enter the price per AC, e\.g\. 40,500\.|The price can be at most ₹1,00,00,000 per AC\.)$/);
    expect(adminRequest).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('refuses a note over 500 characters without asking PYS', async () => {
    const r = await sendPrice('line-1-1', {}, form({ total: '40500', note: 'x'.repeat(501) }));
    expect(r).toEqual({ fields: { note: 'Keep the note to 500 characters or fewer.' } });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('refuses a missing or overlong line id, and keeps an odd one inside its part of the PYS path', async () => {
    expect((await sendPrice('', {}, form({ total: '40500' }))).error).toBeTruthy();
    expect((await sendPrice('x'.repeat(101), {}, form({ total: '40500' }))).error).toBeTruthy();
    expect((await sendPrice(42 as unknown as string, {}, form({ total: '40500' }))).error).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
    await sendPrice('a/../b?c', {}, form({ total: '40500' }));
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/a%2F..%2Fb%3Fc/quote', { total: 40500, note: null });
  });

  it('returns { authError } when the session has ended (no redirect from inside the action)', async () => {
    adminRequest.mockRejectedValue(new AdminAuthError());
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({ authError: true });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('returns { forbidden } when the person has no access', async () => {
    adminRequest.mockRejectedValue(new AdminForbiddenError());
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({ forbidden: true });
  });

  it('puts PYS field messages on the price and note boxes, in plain words', async () => {
    adminRequest.mockRejectedValue(new AdminValidationError({ total: 'Too big: expected number to be <=10000000', note: 'Too big' }));
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({
      fields: { total: 'Enter the price per AC, e.g. 40,500.', note: 'Keep the note to 500 characters or fewer.' },
    });
    adminRequest.mockRejectedValue(new AdminValidationError({ lineId: 'Too big' }));
    expect((await sendPrice('line-1-1', {}, form({ total: '40500' }))).error).toBe('Please check the price and note, then try again.');
  });

  it('shows the words PYS gives for a 409 and refreshes the list', async () => {
    adminRequest.mockRejectedValue(new PysError(409, 'CONFLICT', 'This enquiry changed, reload it.'));
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({ conflict: true, error: 'This enquiry changed, reload it.' });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('falls back to the standard words when a 409 has no message', async () => {
    adminRequest.mockRejectedValue(new PysError(409, 'CONFLICT', ''));
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({ conflict: true, error: ALREADY });
  });

  it('says the enquiry is gone (PYS 404) and refreshes the list', async () => {
    adminRequest.mockRejectedValue(new PysError(404, 'NOT_FOUND', 'Enquiry not found'));
    expect(await sendPrice('line-1-1', {}, form({ total: '40500' }))).toEqual({
      conflict: true,
      error: "We couldn't find this enquiry any more. Refresh to see the latest.",
    });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('says PYS could not be reached, logging only the status', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    adminRequest.mockRejectedValue(new PysError(503, 'PYS_UNREACHABLE', 'Priya Shah 9876543210'));
    expect(await sendPrice('line-1-1', {}, form({ total: '40500', note: 'Call Priya' }))).toEqual({ error: UNREACHABLE });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain('503');
    expect(logged).not.toMatch(/Priya|9876543210|40500/);
    log.mockRestore();
  });
});

describe('closeEnquiry', () => {
  it('marks the line SOLD in PYS with no reason and refreshes the list', async () => {
    expect(await closeEnquiry('line-2-1', 'SOLD')).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-2-1/close', { result: 'SOLD' });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('never sends a reason for SOLD, even if one is passed', async () => {
    await closeEnquiry('line-2-1', 'SOLD', { reason: 'OTHER', note: ' Paid in cash ' });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-2-1/close', { result: 'SOLD', note: 'Paid in cash' });
  });

  it.each([['SELLER_NO_RESPONSE'], ['CUSTOMER_NOT_INTERESTED'], ['OTHER']])('sends NOT_TAKEN with the reason %s', async (reason) => {
    expect(await closeEnquiry('line-2-1', 'NOT_TAKEN', { reason })).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-2-1/close', { result: 'NOT_TAKEN', reason });
  });

  it('refuses NOT_TAKEN without a reason, or with an unknown one, without asking PYS', async () => {
    expect((await closeEnquiry('line-2-1', 'NOT_TAKEN')).error).toBe('Choose why it was not taken.');
    expect((await closeEnquiry('line-2-1', 'NOT_TAKEN', { reason: 'BORED' })).error).toBe('Choose why it was not taken.');
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('refuses a note over 500 characters without asking PYS', async () => {
    const r = await closeEnquiry('line-2-1', 'SOLD', { note: 'x'.repeat(501) });
    expect(r.fields?.note).toBe('Keep the note to 500 characters or fewer.');
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('refuses any other result without asking PYS', async () => {
    expect((await closeEnquiry('line-2-1', 'MAYBE' as 'SOLD')).error).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('returns the same flags as sendPrice', async () => {
    adminRequest.mockRejectedValueOnce(new AdminAuthError());
    expect(await closeEnquiry('line-2-1', 'SOLD')).toEqual({ authError: true });
    adminRequest.mockRejectedValueOnce(new AdminForbiddenError());
    expect(await closeEnquiry('line-2-1', 'SOLD')).toEqual({ forbidden: true });
    adminRequest.mockRejectedValueOnce(new PysError(409, 'CONFLICT', 'closed'));
    expect(await closeEnquiry('line-2-1', 'SOLD')).toEqual({ conflict: true, error: 'closed' });
  });
});

describe('handoverAction', () => {
  it('posts an empty body to the hand-over route, id in the path only', async () => {
    adminRequest.mockResolvedValue({ lineId: 'line-1-1', alreadySent: false, sellerNotifiedAt: '2026-12-12T10:00:00Z', lineIds: ['line-1-1'] });
    expect(await handoverAction('line-1-1')).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-1-1/handover', {});
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('says so when the details had already been sent', async () => {
    adminRequest.mockResolvedValue({ lineId: 'line-1-1', alreadySent: true, sellerNotifiedAt: '2026-12-12T10:00:00Z', lineIds: ['line-1-1'] });
    expect(await handoverAction('line-1-1')).toEqual({ ok: true, alreadySent: true });
  });

  it('shows the 409 words from PYS (e.g. a seller that is not active)', async () => {
    adminRequest.mockRejectedValue(new PysError(409, 'CONFLICT', 'This seller is suspended.'));
    expect(await handoverAction('line-1-1')).toEqual({ conflict: true, error: 'This seller is suspended.' });
  });

  it('refuses a bad line id without asking PYS', async () => {
    expect((await handoverAction('')).error).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });
});

describe('getHandoverText', () => {
  it('reads the copy text from PYS and returns exactly that text', async () => {
    adminRequest.mockResolvedValue({ text: 'Enquiry WEB-1\n  Priya <b>Shah</b>  ', sellerNotifiedAt: null, lineIds: ['line-1-1'] });
    expect(await getHandoverText('line-1-1')).toEqual({ ok: true, text: 'Enquiry WEB-1\n  Priya <b>Shah</b>  ' });
    expect(adminRequest).toHaveBeenCalledWith('GET', '/enquiries/line-1-1/handover-text', undefined);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('returns the flags and the 409 words', async () => {
    adminRequest.mockRejectedValueOnce(new AdminAuthError());
    expect(await getHandoverText('line-1-1')).toEqual({ authError: true });
    adminRequest.mockRejectedValueOnce(new PysError(409, 'CONFLICT', 'This enquiry changed, reload it.'));
    expect(await getHandoverText('line-1-1')).toMatchObject({ error: 'This enquiry changed, reload it.' });
  });
});

describe('saveNote (the chase note)', () => {
  it('posts the trimmed note to the note route', async () => {
    adminRequest.mockResolvedValue({ lineId: 'line-1-1' });
    expect(await saveNote('line-1-1', '  Rang seller, call back Monday  ')).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-1-1/note', { note: 'Rang seller, call back Monday' });
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('refuses an empty note or one over 500 characters without asking PYS', async () => {
    expect((await saveNote('line-1-1', '   ')).fields?.note).toBe('Write a note first.');
    expect((await saveNote('line-1-1', 'x'.repeat(501))).fields?.note).toBe('Keep the note to 500 characters or fewer.');
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('shows PYS field messages as the note message', async () => {
    adminRequest.mockRejectedValue(new AdminValidationError({ note: 'Too big' }));
    expect((await saveNote('line-1-1', 'ok')).fields?.note).toBe('Keep the note to 500 characters or fewer.');
  });
});

describe('removeCustomerAction (S14 R2.4)', () => {
  it('posts to the line’s remove-customer address and refreshes the list', async () => {
    adminRequest.mockImplementation(async () => ({ lineId: 'line-3-1', lineIds: ['line-3-1'], removedAt: '2026-12-25T00:00:00Z' }));
    expect(await removeCustomerAction('line-3-1')).toEqual({ ok: true });
    expect(adminRequest).toHaveBeenCalledWith('POST', '/enquiries/line-3-1/remove-customer', {});
    expect(revalidatePath).toHaveBeenCalledWith('/admin/enquiries');
  });

  it('refuses a bad id without calling PYS', async () => {
    expect((await removeCustomerAction('  ')).error).toBeTruthy();
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it.each([
    'This enquiry was not passed to a seller.',
    'Close this seller\'s other lines of this enquiry first.',
    'This enquiry changed, reload it.',
    'This enquiry is not approved yet or is already closed.',
  ])('passes on "%s"', async (sentence) => {
    adminRequest.mockRejectedValue(new PysError(409, 'CONFLICT', sentence));
    expect(await removeCustomerAction('line-3-1')).toEqual({ conflict: true, error: sentence });
  });

  it('an older PYS without the route says the enquiry was not found', async () => {
    adminRequest.mockRejectedValue(new PysError(404, 'NOT_FOUND', 'Not found'));
    expect(await removeCustomerAction('line-3-1')).toMatchObject({ conflict: true });
  });
});
