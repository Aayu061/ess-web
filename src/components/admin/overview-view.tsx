import Link from 'next/link';
import { AirVent, Box, CircleCheck, Clock, Inbox, ListChecks } from 'lucide-react';
import { CouldNotLoad, Nothing, Panel, StatCard } from '@/components/dash/cards';
import { ActivityList, ProductStrip, TodoList } from '@/components/dash/lists';
import { StepBars } from '@/components/dash/steps';
import { CHANGE_REQUESTS_PATH } from '@/lib/admin/change-requests';
import { loadAdmin } from '@/lib/admin/guard';
import { getAdminInsights, getNeedPrice, loadOverview } from '@/lib/admin/insights';
import { isEssAdmin } from '@/lib/admin/nav';
import { adminRequest, getMe } from '@/lib/admin/pys-admin';
import { leadsPath } from '@/lib/admin/requests';
import type { AdminLeadsPage, AdminOverview } from '@/lib/admin/types';
import { PysLink, PysUnreachable } from './pys-link';
import { RequestChartPanels } from './request-charts';
import { RequestsTable } from './requests-table';

/* The parts of /admin. Each is rendered per request, inside its own <Suspense>, in an element with className "p-grid". */

const NEWEST = 5;

/** Where requests are approved (always shown, even when PYS is slow to answer). */
export function ApprovalInboxLink() {
  return (
    <PysLink label="Open the Approval Inbox in PYS" className="text-ink underline">
      Open the Approval Inbox in PYS
    </PysLink>
  );
}

/** Change requests waiting, for ESS Admin only; 0 for ESS Staff. Asked only when there is a number (an older PYS sends none). */
async function changeRequestsFor(overview: AdminOverview): Promise<number> {
  if (!overview.changeRequests) return 0;
  const me = await loadAdmin(getMe());
  return me.ok && isEssAdmin(me.data.roles) ? overview.changeRequests : 0;
}

function weekNote({ now, before }: { now: number; before: number }) {
  if (now === before) return 'Same as the week before';
  return `${Math.abs(now - before)} ${now > before ? 'more' : 'fewer'} than the week before`;
}

/** The four numbers at the top. */
export async function OverviewCards() {
  const [overview, insights, needPrice] = await Promise.all([loadOverview(), getAdminInsights(), getNeedPrice()]);
  if (!overview.ok) {
    return (
      <div className="col-span-12">
        <PysUnreachable retryHref="/admin" />
      </div>
    );
  }
  const { requests, products } = overview.data;
  const changes = await changeRequestsFor(overview.data);
  const toApprove = requests.pendingReview + changes;
  const dealers = requests.sellerInterestPending;
  const hidden = Math.max(0, products.total - products.published);
  const late = needPrice?.late ?? 0;
  const week = insights?.week ?? null;

  return (
    <>
      <StatCard
        label="Need your price"
        value={needPrice?.total ?? null}
        note={late > 0 ? `${late} ${late === 1 ? 'is' : 'are'} late` : needPrice?.total === 0 ? 'Nobody is waiting' : 'AC enquiries'}
        noteKind={late > 0 ? 'late' : 'plain'}
        tone={late > 0 ? 'hot' : needPrice?.total === 0 ? 'good' : undefined}
        icon={<Clock size={22} />}
        href="/admin/enquiries"
      />
      <StatCard
        label="Requests this week"
        value={week?.now ?? null}
        note={week ? weekNote(week) : undefined}
        noteKind={week && week.now > week.before ? 'up' : 'plain'}
        icon={<Inbox size={22} />}
        href="/admin/requests"
      />
      <StatCard
        label="To approve"
        value={toApprove}
        note={dealers > 0 ? `${dealers === 1 ? '1 of them is' : `${dealers} of them are`} dealer interest` : toApprove === 0 ? 'Nothing waiting' : 'Waiting for you'}
        tone={toApprove > 0 ? 'warn' : 'good'}
        icon={<ListChecks size={22} />}
        href={requests.pendingReview === 0 && changes > 0 ? CHANGE_REQUESTS_PATH : '/admin/requests?status=PENDING_REVIEW'}
      />
      <StatCard
        label="Products shown"
        value={products.published}
        note={products.total === 0 ? 'Add your first AC' : `${hidden} hidden`}
        tone="good"
        icon={<Box size={22} />}
        href="/admin/products"
      />
    </>
  );
}

export async function RequestCharts() {
  const insights = await getAdminInsights();
  if (!insights) {
    return (
      <>
        <Panel title="Requests by day" span={8}>
          <CouldNotLoad what="requests by day" />
        </Panel>
        <Panel title="What customers ask for" span={4}>
          <CouldNotLoad what="what customers ask for" />
        </Panel>
      </>
    );
  }
  return <RequestChartPanels days={insights.days} requests={insights.requests} kinds={insights.kinds} />;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What is waiting for this person, most urgent first. Only pages their role can open. */
export async function DoFirst() {
  const [overview, needPrice] = await Promise.all([loadOverview(), getNeedPrice()]);
  const items: Parameters<typeof TodoList>[0]['items'] = [];
  if (needPrice && needPrice.total > 0) {
    items.push({
      icon: <Clock size={20} />,
      title: `Send a price for ${plural(needPrice.total, 'AC enquiry', 'AC enquiries')}`,
      text: needPrice.late > 0 ? `${needPrice.late} late` : 'Waiting for your price',
      href: '/admin/enquiries',
      action: 'Send price',
      tone: needPrice.late > 0 ? 'hot' : 'warn',
    });
  }
  if (overview.ok) {
    const escalate = overview.data.enquiries?.escalate ?? 0;
    // PYS counts every seller's late lines here; ESS's own are already in the row above.
    const sellersLate = needPrice ? Math.max(0, (overview.data.enquiries?.overdue ?? 0) - needPrice.late) : 0;
    const { pendingReview } = overview.data.requests;
    const changes = await changeRequestsFor(overview.data);
    if (escalate > 0) {
      items.push({
        icon: <AirVent size={20} />,
        title: `${plural(escalate, 'enquiry', 'enquiries')} to escalate`,
        text: 'No price from the seller in time',
        href: '/admin/enquiries',
        action: 'Open',
        tone: 'hot',
      });
    }
    if (sellersLate > 0) {
      items.push({
        icon: <Clock size={20} />,
        title: `${plural(sellersLate, 'seller enquiry is', 'seller enquiries are')} late`,
        text: 'Send the details or ask the seller for a price',
        href: '/admin/enquiries',
        action: 'Open',
        tone: 'hot',
      });
    }
    if (pendingReview > 0) {
      items.push({
        icon: <Inbox size={20} />,
        title: `Approve ${plural(pendingReview, 'website request', 'website requests')}`,
        text: 'Waiting for approval',
        href: '/admin/requests?status=PENDING_REVIEW',
        action: 'Review',
        tone: 'warn',
      });
    }
    if (changes > 0) {
      items.push({
        icon: <ListChecks size={20} />,
        title: `Decide ${plural(changes, 'seller change request', 'seller change requests')}`,
        text: 'Company details a seller wants changed',
        href: CHANGE_REQUESTS_PATH,
        action: 'Open',
        tone: 'warn',
      });
    }
  }
  return (
    <Panel title="Do these first" span={7}>
      {items.length > 0 ? (
        <TodoList items={items} />
      ) : overview.ok && needPrice ? (
        <Nothing icon={<CircleCheck size={20} />} title="All done" text="New work shows here by itself." />
      ) : (
        <CouldNotLoad what="what to do" />
      )}
    </Panel>
  );
}

export async function EnquirySteps() {
  const steps = (await getAdminInsights())?.steps;
  return (
    <Panel title="From enquiry to sale" span={5} action={<span className="p-muted">Last 30 days</span>}>
      {!steps ? (
        <CouldNotLoad what="from enquiry to sale" />
      ) : steps.asked === 0 ? (
        <Nothing icon={<AirVent size={20} />} title="No AC enquiries yet" text="You will see how many become a sale." />
      ) : (
        <StepBars
          steps={[
            { label: 'Asked', value: steps.asked },
            { label: 'Sent to seller', value: steps.sentToSeller },
            { label: 'Price sent', value: steps.priced },
            { label: 'Sold', value: steps.sold },
          ]}
        />
      )}
    </Panel>
  );
}

export async function MostAsked() {
  const top = (await getAdminInsights())?.topProducts;
  return (
    <Panel title="Most asked ACs" span={8} action={<span className="p-muted">Last 30 days</span>}>
      {!top ? (
        <CouldNotLoad what="the most asked ACs" />
      ) : top.length === 0 ? (
        <Nothing icon={<Box size={20} />} title="Nothing asked yet" text="The ACs people ask about most show here." />
      ) : (
        <ProductStrip items={top} />
      )}
    </Panel>
  );
}

/** One sentence for each action PYS sends. An action not listed here is left out. */
const ACTIVITY: Record<string, string> = {
  ESS_LISTING_DRAFTED: 'Listing draft started',
  ESS_LISTING_SUBMITTED: 'Listing sent for checking',
  ESS_LISTING_WITHDRAWN: 'Listing withdrawn',
  ESS_LISTING_APPROVED: 'Listing approved',
  ESS_LISTING_REJECTED: 'Listing rejected',
  ESS_LISTING_CLOSED: 'Listing draft closed',
  ESS_PRODUCT_STOCK_SET: 'Stock changed',
  ESS_PRODUCT_TAKEN_DOWN: 'Taken out of the shop',
  ESS_PRODUCT_PUT_BACK: 'Put back in the shop',
  ESS_PRODUCT_DISPLAY_ORDER_SET: 'Shop order changed',
  ESS_ENQUIRY_HANDED_OVER: 'Enquiry sent to the seller',
  ESS_ENQUIRY_QUOTED: 'Price sent',
  ESS_ENQUIRY_REQUOTED: 'Price changed',
  ESS_ENQUIRY_CLOSED: 'Enquiry closed',
  ESS_ENQUIRY_NOTED: 'Note added to an enquiry',
  ESS_ENQUIRY_CUSTOMER_REMOVED: 'Customer details removed from an enquiry',
  ESS_SELLER_CREATED: 'Seller added',
  ESS_SELLER_UPDATED: 'Seller details changed',
  ESS_SELLER_VERIFIED: 'Seller verified',
  ESS_SELLER_STATUS_CHANGED: 'Seller status changed',
  ESS_PRODUCT_PHOTO_DELETED: 'Product photo deleted',
  ESS_CONTENT_PUBLISHED: 'Website text published',
  ESS_CATALOG_DISPLAY_UPDATED: 'Services shown changed',
  ESS_PRICE_UPDATED: 'Price updated',
  ESS_SERVICE_AREA_SAVED: 'Pincode saved',
  ESS_SERVICE_AREA_REMOVED: 'Pincode removed',
};

export async function RecentActivity() {
  const activity = (await getAdminInsights())?.activity;
  const items = (activity ?? []).flatMap((a) => {
    if (!Object.hasOwn(ACTIVITY, a.action)) return [];
    return [{ id: a.id, at: a.at, text: a.subject ? `${ACTIVITY[a.action]}: ${a.subject}` : ACTIVITY[a.action] }];
  });
  return (
    <Panel title="Recent activity" span={4}>
      {!activity ? (
        <CouldNotLoad what="recent activity" />
      ) : items.length === 0 ? (
        <Nothing icon={<Clock size={20} />} title="No activity yet" text="What your team and sellers do shows here." />
      ) : (
        <ActivityList items={items} />
      )}
    </Panel>
  );
}

/* Inside a panel the table and the request cards are plain boxes, not glass on glass; badge colours that can be read. */
const IN_PANEL =
  '[&_.glass]:rounded-2xl [&_.glass]:border-line [&_.glass]:bg-transparent [&_.glass]:shadow-none [&_.glass]:backdrop-filter-none [&_.text-success]:text-(--ok) [&_.text-danger]:text-(--heat-text)';

/** The newest requests, rejected ones left out. */
export async function NewestRequests() {
  const result = await loadAdmin(adminRequest<AdminLeadsPage>('GET', leadsPath({ page: 1 }, NEWEST)));
  return (
    <Panel
      title="Newest requests"
      action={
        <Link href="/admin/requests" className="p-link inline-flex min-h-11 items-center">
          See all requests
        </Link>
      }
    >
      {!result.ok ? (
        <CouldNotLoad what="the newest requests" />
      ) : result.data.items.length === 0 ? (
        <Nothing icon={<Inbox size={20} />} title="No requests yet" text="Bookings, AC enquiries and messages from the website show here." />
      ) : (
        <div className={IN_PANEL}>
          <RequestsTable items={result.data.items} />
        </div>
      )}
    </Panel>
  );
}
