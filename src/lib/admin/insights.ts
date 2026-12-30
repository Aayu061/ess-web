import 'server-only';
import { cache } from 'react';
import { z } from 'zod';
import { loadAdmin } from './guard';
import { adminRequest } from './pys-admin';
import { waitingForPrice } from './requests';
import type { AdminEnquiryLine, AdminInsights, AdminOverview } from './types';

/*
 * The reads of the Overview and the menu's badges, each asked once per page view. An expired session or no access
 * still redirects (loadAdmin).
 */

const count = z.number().int().nonnegative();
const perDay = z.array(count).length(30);
const kinds = z.object({ service: count, newAc: count, amc: count, message: count });
const schema: z.ZodType<AdminInsights> = z.object({
  days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).length(30),
  requests: z.object({ service: perDay, newAc: perDay }),
  kinds: z.object({ week: kinds, month: kinds }),
  week: z.object({ now: count, before: count }),
  needPrice: z.object({ total: count, late: count }),
  steps: z.object({ asked: count, sentToSeller: count, priced: count, sold: count }),
  topProducts: z.array(z.object({ id: z.string(), name: z.string(), photoUrl: z.string().nullable(), count })),
  activity: z.array(z.object({ id: z.string(), at: z.string(), action: z.string(), subject: z.string().nullable() })),
});

/** null when PYS has no such endpoint, answers wrongly or cannot be reached: never a 0 in its place. */
export const getAdminInsights = cache(async (): Promise<AdminInsights | null> => {
  const result = await loadAdmin(adminRequest<unknown>('GET', '/insights'));
  if (!result.ok) return null;
  const read = schema.safeParse(result.data);
  return read.success ? read.data : null;
});

export const loadOverview = cache(() => loadAdmin(adminRequest<AdminOverview>('GET', '/overview')));

/** AC enquiries waiting for a price. An older PYS has no insights: then counted from the enquiry list, as before. */
export const getNeedPrice = cache(async (): Promise<{ total: number; late: number } | null> => {
  const insights = await getAdminInsights();
  if (insights) return insights.needPrice;
  const [enquiries, overview] = await Promise.all([loadAdmin(adminRequest<{ enquiries: AdminEnquiryLine[] }>('GET', '/enquiries')), loadOverview()]);
  if (!enquiries.ok) return null;
  return { total: waitingForPrice(enquiries.data.enquiries), late: (overview.ok && overview.data.enquiries?.overdue) || 0 };
});
