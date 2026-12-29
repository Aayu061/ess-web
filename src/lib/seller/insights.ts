import 'server-only';
import { cache } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { sellerRequest } from './pys-seller';

/** PYS GET /seller/insights: numbers only, this seller's own, no customer data. */
const count = z.number().int().nonnegative();
const schema = z.object({
  /** The last 30 India days, oldest first. */
  days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).length(30),
  enquiries: z.array(count).length(30),
  month: z.object({ now: count, before: count }),
  /** null while nothing was answered or is past its deadline. */
  answered: z.object({ onTime: count, total: count }).nullable(),
  topProducts: z.array(z.object({ id: z.string(), name: z.string(), photoUrl: z.string().nullable(), count })),
});

export type SellerInsights = z.infer<typeof schema>;

/** One call per request. null when PYS has no such endpoint, answers wrongly or cannot be reached: never a 0 in its place. */
export const getSellerInsights = cache(async (): Promise<SellerInsights | null> => {
  try {
    const read = schema.safeParse(await sellerRequest<unknown>('GET', '/insights'));
    return read.success ? read.data : null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
});
