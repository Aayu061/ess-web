import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  ApprovalInboxLink,
  DoFirst,
  EnquirySteps,
  MostAsked,
  NewestRequests,
  OverviewCards,
  RecentActivity,
  RequestCharts,
} from '@/components/admin/overview-view';
import { Panel } from '@/components/dash/cards';
import { guardAdmin } from '@/lib/admin/guard';
import { getMe } from '@/lib/admin/pys-admin';

export const metadata: Metadata = { title: 'Overview' };

async function Greeting() {
  const me = await guardAdmin(getMe());
  return <p className="text-muted">Signed in as {me.name ?? me.email ?? 'you'}.</p>;
}

function Loading({ title, span }: { title: string; span?: 3 | 4 | 5 | 7 | 8 | 12 }) {
  return (
    <Panel title={title} span={span}>
      <p role="status" className="p-muted">
        Loading…
      </p>
    </Panel>
  );
}

/** /admin: what needs doing today, the numbers and the newest requests. PYS data is read per request. */
export default function AdminOverviewPage() {
  return (
    <>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Overview</h1>
      <div className="mt-2 mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <Suspense fallback={null}>
          <Greeting />
        </Suspense>
        <ApprovalInboxLink />
      </div>

      <div className="p-grid">
        <Suspense
          fallback={['Need your price', 'Requests this week', 'To approve', 'Products shown'].map((title) => (
            <Loading key={title} title={title} span={3} />
          ))}
        >
          <OverviewCards />
        </Suspense>
        <Suspense
          fallback={
            <>
              <Loading title="Requests by day" span={8} />
              <Loading title="What customers ask for" span={4} />
            </>
          }
        >
          <RequestCharts />
        </Suspense>
        <Suspense fallback={<Loading title="Do these first" span={7} />}>
          <DoFirst />
        </Suspense>
        <Suspense fallback={<Loading title="From enquiry to sale" span={5} />}>
          <EnquirySteps />
        </Suspense>
        <Suspense fallback={<Loading title="Most asked ACs" span={8} />}>
          <MostAsked />
        </Suspense>
        <Suspense fallback={<Loading title="Recent activity" span={4} />}>
          <RecentActivity />
        </Suspense>
        <Suspense fallback={<Loading title="Newest requests" />}>
          <NewestRequests />
        </Suspense>
      </div>
    </>
  );
}
