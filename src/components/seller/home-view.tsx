/*
 * The parts of the seller Home. Server only. A null is a read that failed: it says so, and never shows 0.
 * Of an enquiry only the AC, the quantity and the deadline are used: nothing about the customer.
 */
import { AirVent, Box, CircleCheck, Clock, Inbox, MessageSquare } from 'lucide-react';
import { CouldNotLoad, Nothing, Panel, StatCard } from '@/components/dash/cards';
import { Donut } from '@/components/dash/donut';
import { ActivityList, ProductStrip, TodoList } from '@/components/dash/lists';
import { formatReceived } from '@/lib/admin/requests';
import { SELLER_ENQUIRIES_PATH, type SellerEnquiryLine } from '@/lib/seller/enquiries';
import type { SellerInsights } from '@/lib/seller/insights';
import { SELLER_NEW_LISTING_PATH, SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';
import { SELLER_MESSAGES_PATH, messageSentence, type SellerNotification } from '@/lib/seller/messages-page';
import type { SellerOverviewAnswer } from '@/lib/seller/overview';
import { EnquiryChartPanel } from './enquiry-chart';

const SHOWN = 3;
const action = 'p-link inline-flex min-h-11 items-center';

function SeeAll({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className={action}>
      {label}
    </a>
  );
}

function monthNote({ now, before }: SellerInsights['month']) {
  if (now === before) return 'Same as last month';
  return `${Math.abs(now - before)} ${now > before ? 'more' : 'fewer'} than last month`;
}

export interface SellerHomeData {
  overview: SellerOverviewAnswer | null;
  insights: SellerInsights | null;
  /** The waiting tab, oldest first. */
  waiting: SellerEnquiryLine[] | null;
  messages: SellerNotification[] | null;
}

function Cards({ overview, insights, waiting }: SellerHomeData) {
  const { enquiries, listings } = overview ?? {};
  const late = enquiries ? enquiries.overdue + enquiries.escalated : 0;
  const due = waiting?.[0]?.priceDueAt;
  const answered = insights?.answered;
  const month = insights?.month;
  return (
    <>
      <StatCard
        label="Waiting for your price"
        value={enquiries?.waiting ?? null}
        note={
          late > 0 ? `${late} ${late === 1 ? 'is' : 'are'} late` : enquiries?.waiting === 0 ? 'Nobody is waiting' : due ? `Reply by ${formatReceived(due)}` : 'Send your price'
        }
        noteKind={late > 0 ? 'late' : 'plain'}
        tone={late > 0 ? 'hot' : enquiries?.waiting === 0 ? 'good' : 'warn'}
        icon={<Clock size={22} />}
        href={SELLER_ENQUIRIES_PATH}
        plainLink
      />
      <StatCard
        label="Enquiries this month"
        value={month?.now ?? null}
        note={month ? monthNote(month) : undefined}
        noteKind={month && month.now > month.before ? 'up' : 'plain'}
        icon={<Inbox size={22} />}
        href={SELLER_ENQUIRIES_PATH}
        plainLink
      />
      <StatCard
        label="ACs on sale"
        value={listings?.live ?? null}
        note={!listings ? undefined : listings.waiting > 0 ? `${listings.waiting} being checked by ESS` : listings.live === 0 ? 'None on sale yet' : 'Shown on the website'}
        tone="good"
        icon={<Box size={22} />}
        href={SELLER_PRODUCTS_PATH}
        plainLink
      />
      <StatCard
        label="Answered in time"
        value={!insights ? null : answered ? `${answered.onTime} of ${answered.total}` : '–'}
        note={answered ? 'Last 30 days' : 'Starts with your first answer'}
        tone={answered && answered.onTime === answered.total ? 'good' : undefined}
        icon={<CircleCheck size={22} />}
      />
    </>
  );
}

function WaitingForYou({ overview, waiting }: SellerHomeData) {
  const listings = overview?.listings;
  const noAcs = listings && listings.live + listings.waiting + listings.drafts === 0;
  return (
    <Panel title="Waiting for you" span={7} action={<SeeAll href={SELLER_ENQUIRIES_PATH} label="See all enquiries" />}>
      {!waiting ? (
        <CouldNotLoad what="the waiting enquiries" />
      ) : waiting.length > 0 ? (
        <TodoList
          plainLinks
          items={waiting.slice(0, SHOWN).map((line) => {
            const by = line.priceDueAt ? formatReceived(line.priceDueAt) : null;
            return {
              icon: line.late ? <Clock size={20} /> : <AirVent size={20} />,
              title: line.quantity > 1 ? `${line.productName} (${line.quantity})` : line.productName,
              text: line.late ? (by ? `Late, reply was due ${by}` : 'Late') : by ? `Reply by ${by}` : 'Waiting for your price',
              href: SELLER_ENQUIRIES_PATH,
              action: 'Give price',
              tone: line.late ? ('hot' as const) : ('warn' as const),
            };
          })}
        />
      ) : noAcs ? (
        <Nothing
          icon={<Box size={20} />}
          title="Add your first AC"
          text="ESS checks it, then customers can ask for it."
          action={
            <a href={SELLER_NEW_LISTING_PATH} className="p-btn">
              Add an AC
            </a>
          }
        />
      ) : (
        <Nothing icon={<CircleCheck size={20} />} title="Nobody is waiting" text="New enquiries show here." />
      )}
    </Panel>
  );
}

function YourAcs({ overview }: SellerHomeData) {
  const listings = overview?.listings;
  const parts = listings
    ? [
        { label: 'On sale', value: listings.live },
        { label: 'Being checked', value: listings.waiting },
        { label: 'Drafts', value: listings.drafts },
      ]
    : [];
  return (
    <Panel title="Your ACs" span={5} action={<SeeAll href={SELLER_PRODUCTS_PATH} label="See all ACs" />}>
      {!listings ? (
        <CouldNotLoad what="your ACs" />
      ) : parts.some((p) => p.value > 0) ? (
        <>
          <Donut parts={parts} centre="ACs" />
          <p className="p-muted">A change to an AC on sale counts again.</p>
        </>
      ) : (
        <Nothing icon={<Box size={20} />} title="No ACs yet" text="On sale, being checked and drafts show here." />
      )}
    </Panel>
  );
}

function Messages({ messages }: SellerHomeData) {
  return (
    <Panel title="Messages from ESS" span={4} action={<SeeAll href={SELLER_MESSAGES_PATH} label="See all messages" />}>
      {!messages ? (
        <CouldNotLoad what="your messages" />
      ) : messages.length === 0 ? (
        <Nothing icon={<MessageSquare size={20} />} title="No messages yet" text="Messages from ESS show here." />
      ) : (
        <ActivityList items={messages.slice(0, SHOWN).map((m) => ({ id: m.id, at: m.at, text: messageSentence(m) }))} />
      )}
    </Panel>
  );
}

function MostAsked({ insights }: SellerHomeData) {
  const top = insights?.topProducts;
  return (
    <Panel
      title="Your most asked ACs"
      action={
        <a href={SELLER_NEW_LISTING_PATH} className="p-btn-quiet">
          Add an AC
        </a>
      }
    >
      {!top ? (
        <CouldNotLoad what="your most asked ACs" />
      ) : top.length === 0 ? (
        <Nothing icon={<Box size={20} />} title="Nothing asked yet" text="Your ACs that people ask about most show here." />
      ) : (
        <ProductStrip items={top} />
      )}
    </Panel>
  );
}

export function SellerHomeView(data: SellerHomeData) {
  return (
    <div className="p-grid">
      <Cards {...data} />
      <WaitingForYou {...data} />
      <YourAcs {...data} />
      <EnquiryChartPanel days={data.insights?.days} enquiries={data.insights?.enquiries} />
      <Messages {...data} />
      <MostAsked {...data} />
    </div>
  );
}
