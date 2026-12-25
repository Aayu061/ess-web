import 'server-only';
import { cache } from 'react';
import { unstable_rethrow } from 'next/navigation';
import type { SellerOverview } from './enquiries';
import { sellerRequest } from './pys-seller';

/** PYS GET /seller/overview. An older PYS sends only some of these, so each one is optional. */
export interface SellerOverviewAnswer {
  enquiries?: SellerOverview['enquiries'];
  listings?: { live: number; waiting: number; drafts: number };
  unread?: number;
}

/**
 * The counts for Home and the unread badge: one call per request (both share it). Home and the badge work without it, so
 * any failure is null; only a redirect (and Next's own signals) goes on.
 */
export const getSellerOverview = cache(async (): Promise<SellerOverviewAnswer | null> => {
  try {
    return (await sellerRequest<SellerOverviewAnswer | null>('GET', '/overview')) ?? null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
});

/** "1 unread message", "3 unread messages"; above 99 the number is "99+". */
export function unreadText(count: number): string {
  return `${count > 99 ? '99+' : count} unread ${count === 1 ? 'message' : 'messages'}`;
}

export function listingsText({ live, waiting, drafts }: NonNullable<SellerOverviewAnswer['listings']>): string {
  return `Your listings: ${live} live, ${waiting} waiting for review, ${drafts} ${drafts === 1 ? 'draft' : 'drafts'}`;
}
