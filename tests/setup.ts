import { vi } from 'vitest';

// 'server-only' throws outside a React Server environment; tests import server modules directly.
vi.mock('server-only', () => ({}));

// `connection()` only waits for a real visit; outside Next there is none, and it would throw.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }));
