import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/health/route';

describe('GET /api/health', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('answers 200 { ok: true } with the version, never cached, with nothing else in the body', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', undefined);
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, commit: null });

    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '0123456789abcdef');
    expect(await GET().json()).toEqual({ ok: true, commit: '0123456' });
  });
});
