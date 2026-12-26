// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useRequestSubmit } from '@/components/forms/use-request-submit';
import type { SiteRequestInput } from '@/lib/request-schema';

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const contactRequest = (ref: string): SiteRequestInput => ({
  kind: 'CONTACT',
  ref,
  message: 'Please call me about my AC',
  contact: { name: 'Asha Rao', phone: '9876543210' },
  consent: { privacy: true, marketing: false },
  hp: '',
  elapsedMs: 5000,
});
const sentRef = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body).ref;
const ok = () => new Response(JSON.stringify({ trackingCode: 'ESS-AAAA-BBBB', intakeNumber: 'WEB-1' }), { status: 200 });

describe('useRequestSubmit', () => {
  it('sends once even when tapped twice quickly', async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
    const { result } = renderHook(() => useRequestSubmit());
    await act(async () => {
      void result.current.send(contactRequest);
      void result.current.send(contactRequest);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => release(ok()));
  });

  it('retries with the same reference after a failure, and a new one after success', async () => {
    const { result } = renderHook(() => useRequestSubmit());
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'down' }), { status: 502 }));
    await act(() => result.current.send(contactRequest));
    expect(result.current.state).toBe('error');
    expect(result.current.error).toBe('down');
    fetchMock.mockResolvedValueOnce(ok());
    await act(() => result.current.send(contactRequest));
    expect(sentRef(1)).toBe(sentRef(0));
    expect(result.current.state).toBe('done');
    expect(result.current.result?.trackingCode).toBe('ESS-AAAA-BBBB');
    fetchMock.mockResolvedValueOnce(ok());
    await act(() => result.current.send(contactRequest));
    expect(sentRef(2)).not.toBe(sentRef(0));
  });

  it('shows field errors without sending when the details are wrong', async () => {
    const { result } = renderHook(() => useRequestSubmit());
    await act(() => result.current.send((ref) => ({ ...contactRequest(ref), contact: { name: 'A', phone: '123' } })));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.fields['contact.phone']).toBe('Enter a valid 10-digit mobile number.');
    expect(result.current.fields['contact.name']).toBeTruthy();
  });

  describe('clientRequestId (S14 R1: one UUID per form, rotated like the reference)', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const sentId = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body).clientRequestId;

    it('sends a UUID, keeps it with the reference on a retry, and rotates both after a success', async () => {
      const { result } = renderHook(() => useRequestSubmit());
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'down' }), { status: 502 }));
      await act(() => result.current.send(contactRequest));
      fetchMock.mockResolvedValueOnce(ok());
      await act(() => result.current.send(contactRequest));
      expect(sentId(0)).toMatch(uuid);
      expect(sentId(1)).toBe(sentId(0));
      expect(sentRef(1)).toBe(sentRef(0));
      fetchMock.mockResolvedValueOnce(ok());
      await act(() => result.current.send(contactRequest));
      expect(sentId(2)).toMatch(uuid);
      expect(sentId(2)).not.toBe(sentId(0));
      expect(sentRef(2)).not.toBe(sentRef(0));
    });

    it('after a 409 "already sent" both the id and the reference are new, and the message is shown', async () => {
      const { result } = renderHook(() => useRequestSubmit());
      const msg = 'This form was already sent. Please reload the page and try again.';
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: msg }), { status: 409 }));
      await act(() => result.current.send(contactRequest));
      expect(result.current.error).toBe(msg);
      fetchMock.mockResolvedValueOnce(ok());
      await act(() => result.current.send(contactRequest));
      expect(sentId(1)).not.toBe(sentId(0));
      expect(sentRef(1)).not.toBe(sentRef(0));
    });

    it('a 503 "still being sent" keeps both ids (the same request is retried)', async () => {
      const { result } = renderHook(() => useRequestSubmit());
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'wait' }), { status: 503 }));
      await act(() => result.current.send(contactRequest));
      fetchMock.mockResolvedValueOnce(ok());
      await act(() => result.current.send(contactRequest));
      expect(sentId(1)).toBe(sentId(0));
      expect(sentRef(1)).toBe(sentRef(0));
    });
  });
});

describe('useRequestSubmit on a connection that stops answering (B7)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives up after 100 seconds so the form can offer to try again, with the same ids', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const { result } = renderHook(() => useRequestSubmit());
    await act(async () => {
      void result.current.send(contactRequest);
    });
    await act(() => vi.advanceTimersByTimeAsync(99_000));
    expect(result.current.state).toBe('sending');
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(result.current.state).toBe('error');
    expect(result.current.error).toMatch(/could not reach our server/);
    fetchMock.mockReset().mockResolvedValue(ok());
    await act(() => result.current.send(contactRequest));
    expect(result.current.state).toBe('done');
  });
});

describe('useRequestSubmit: the ids of an unanswered send last about an hour', () => {
  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });
  const sent = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body).clientRequestId;
  const lost = async (hook: { current: ReturnType<typeof useRequestSubmit> }) => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(() => hook.current.send(contactRequest));
  };
  const again = async (hook: { current: ReturnType<typeof useRequestSubmit> }) => {
    fetchMock.mockResolvedValueOnce(ok());
    await act(() => hook.current.send(contactRequest));
  };

  it.each([
    [59, true],
    [61, false],
  ])('after %i minutes, on a form opened again: same ids %s', async (minutes, same) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const first = renderHook(() => useRequestSubmit('t'));
    await lost(first.result);
    first.unmount();
    vi.setSystemTime(Date.now() + minutes * 60_000);
    const later = renderHook(() => useRequestSubmit('t'));
    await again(later.result);
    expect(sent(1) === sent(0)).toBe(same);
  });

  it('also on a form that stayed open (Next keeps a left page)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { result } = renderHook(() => useRequestSubmit('t'));
    await lost(result);
    vi.setSystemTime(Date.now() + 61 * 60_000);
    await again(result);
    expect(sent(1)).not.toBe(sent(0));
  });
});
