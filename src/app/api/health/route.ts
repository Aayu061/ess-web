/**
 * GET /api/health → 200 { ok: true, commit }: the site's own server is up (used by the uptime check in the PYS
 * keepalive workflow). `commit` is the running version (first 7 characters, null outside Vercel), for the release check.
 * It calls nothing else and returns nothing secret; never cached.
 */
export function GET(): Response {
  return Response.json({ ok: true, commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null }, { headers: { 'Cache-Control': 'no-store' } });
}
