import Link from 'next/link';
import { AirVent, Calendar, CircleAlert, CircleCheck, IndianRupee, MapPin, MessageSquare, Phone, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react';
import { AccountView } from '@/components/account/account-view';
import { AccountError, ComingSoon, PortalFallback } from '@/components/account/portal-ui';
import { CouldNotLoad, Nothing, Panel, type Tone } from '@/components/dash/cards';
import { TodoList } from '@/components/dash/lists';
import { StatusBadge } from '@/components/ui/status-badge';
import { accountToken, getAccountState, portalGet, type PortalResult } from '@/lib/account';
import { getSiteBasics, FALLBACK_IDENTITY } from '@/lib/data';
import { acTitle, coverageBadge, formatDate, formatDateTime, formatRupees, requestTypeLabel, visitsLeftText } from '@/lib/portal-format';
import { COMPLAINT_SERVICE_CODE, accountHref, alertHref } from '@/lib/portal-links';
import type { AlertKind, PortalAcs, PortalCustomerStatus, PortalOverview, PortalRequests } from '@/lib/portal-types';

/** For each kind of alert: the drawing, the line under it and the words on its button. */
const ALERTS: Record<AlertKind, { icon: LucideIcon; tone: Tone; text: string; action: string }> = {
  AMC_ENDING: { icon: ShieldCheck, tone: 'warn', text: 'Renew now so your ACs stay covered', action: 'Renew your AMC' },
  AMC_EXPIRED: { icon: ShieldCheck, tone: 'hot', text: 'Planned visits have stopped', action: 'See your AMC' },
  WARRANTY_ENDING: { icon: AirVent, tone: 'warn', text: 'Check what your warranty covers', action: 'See this AC' },
  RECOMMENDATION: { icon: Wrench, tone: 'warn', text: 'Advice from your technician', action: 'See the advice' },
  BILL_DUE: { icon: IndianRupee, tone: 'hot', text: 'Payment is waiting', action: 'View the bill' },
};

/** /account when PYS has no S11b overview yet: the S11 v1 page from /portal/me. */
async function v1Account() {
  let state;
  try {
    state = await getAccountState();
  } catch {
    return <AccountError />;
  }
  if (state.kind === 'off') return <ComingSoon />;
  if (state.kind === 'signed-out') return <PortalFallback result={{ kind: 'signed-out', ended: false }} />;
  return <AccountView data={state.data} />;
}

const STEPS = ['Request received', 'Approved', 'Visit booked', 'Work done'];
/** PYS counts six steps (received, confirmed, scheduled, technician, in progress, completed); this page shows four. */
const stepAt = (step: number) => (step >= 6 ? 3 : step >= 3 ? 2 : step - 1);

function VisitSteps({ status }: { status: PortalCustomerStatus }) {
  const now = stepAt(status.step);
  return (
    <ol className="p-visit-steps" aria-label="Where your visit is">
      {STEPS.map((label, i) => (
        <li key={label} data-done={i <= now || undefined} aria-current={i === now ? 'step' : undefined}>
          {label}
        </li>
      ))}
    </ol>
  );
}

const dayPart = (date: string, part: 'day' | 'month') =>
  new Intl.DateTimeFormat('en-IN', { [part]: part === 'day' ? 'numeric' : 'short', timeZone: 'Asia/Kolkata' }).format(new Date(`${date}T00:00:00+05:30`));

function Greeting({ data, isNew, status, phone }: { data: PortalOverview; isNew: boolean; status: PortalCustomerStatus | null; phone: string }) {
  const { customer, nextVisit, openRequests } = data;
  return (
    <section className="p-card p-panel" data-span="7">
      <h2 className="text-2xl sm:text-3xl">Hello, {customer.name}</h2>
      {nextVisit ? (
        <>
          <p className="p-muted">Your next AC visit is booked.</p>
          <div className="flex items-center gap-4">
            <p className="p-day" aria-hidden="true">
              <span>{dayPart(nextVisit.date, 'month')}</span>
              <b>{dayPart(nextVisit.date, 'day')}</b>
            </p>
            <div className="min-w-0">
              <h3 className="text-xl">{formatDateTime(nextVisit.date, nextVisit.startTime)}</h3>
              {nextVisit.ac && <p>{nextVisit.ac.label}</p>}
              {nextVisit.technicianFirstName && <p className="p-muted">Technician: {nextVisit.technicianFirstName}</p>}
            </div>
          </div>
          {status && status.tone !== 'danger' && <VisitSteps status={status} />}
          <div className="flex flex-wrap gap-2.5">
            {nextVisit.requestNumber && (
              <Link href={accountHref.request(nextVisit.requestNumber)} className="p-btn">
                See this visit
              </Link>
            )}
            <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="p-btn-quiet">
              <Phone aria-hidden="true" size={20} />
              Call ESS
            </a>
          </div>
        </>
      ) : openRequests > 0 ? (
        // Already asked: say so first, so nobody books the same thing twice.
        <>
          <p className="p-muted">
            {openRequests === 1 ? 'We have your request.' : `We have your ${openRequests} open requests.`} No visit is booked yet.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Link href={accountHref.requests('open')} className="p-btn">
              {openRequests === 1 ? 'See your request' : 'See your requests'}
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className="p-muted">{isNew ? 'Welcome to your ESS account. Your visits, bills and AMC will all be here.' : 'No visit is booked.'}</p>
          <div className="flex flex-wrap gap-2.5">
            <Link href="/book" className="p-btn">
              Book a service
            </Link>
            <Link href="/amc" className="p-btn-quiet">
              See AMC plans
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

const QUICK = [
  { href: '/book', icon: Calendar, title: 'Book a service', text: 'Pick a day' },
  { href: `/book?service=${COMPLAINT_SERVICE_CODE}`, icon: CircleAlert, title: 'Raise a complaint', text: 'Something is wrong' },
  { href: '/amc', icon: ShieldCheck, title: 'AMC plans', text: 'Yearly care for your AC' },
  { href: '/track', icon: MapPin, title: 'Track a request', text: 'See where it is' },
];

function AmcPanel({ amc }: { amc: PortalOverview['amc'] }) {
  if (!amc) {
    return (
      <Panel title="Your AMC" span={6}>
        <Nothing
          icon={<ShieldCheck size={20} />}
          title="No active AMC"
          text="Planned visits through the year for your ACs."
          action={
            <Link href="/amc" className="p-btn-quiet">
              See AMC plans
            </Link>
          }
        />
      </Panel>
    );
  }
  const total = amc.totalVisits;
  const ends = formatDate(amc.endDate);
  return (
    <Panel title="Your AMC" span={6}>
      <p className="text-3xl font-extrabold">{visitsLeftText(amc)}</p>
      {total !== null && total > 0 && (
        <div className="p-visits" role="img" aria-label={`${amc.visitsUsed} of ${total} visits done`}>
          {Array.from({ length: total }, (_, i) => (
            <i key={i} data-used={i < amc.visitsUsed || undefined} />
          ))}
        </div>
      )}
      <p className="p-muted">
        {amc.plan ?? 'AMC'} {amc.contractNumber}
        {ends && `. Ends on ${ends}.`}
      </p>
      <Link href={accountHref.amc(amc.id)} className="p-btn-quiet self-start">
        See your AMC
      </Link>
    </Panel>
  );
}

function BillsPanel({ billing, alerts }: Pick<PortalOverview, 'billing' | 'alerts'>) {
  const { amountDue, unpaidBills } = billing;
  // With one unpaid bill its alert names it; with more, the list of bills.
  const named = unpaidBills === 1 ? alertHref(alerts.find((a) => a.kind === 'BILL_DUE')?.link ?? null) : null;
  return (
    <Panel title="Bills" span={6} action={<Link href={accountHref.billing()}>See all bills</Link>}>
      {amountDue > 0 ? (
        <>
          <p className="p-muted">To pay</p>
          <p className="tabular text-3xl font-extrabold">{formatRupees(amountDue)}</p>
          <p className="p-muted">
            {unpaidBills} unpaid bill{unpaidBills === 1 ? '' : 's'}
          </p>
          <Link href={named ?? accountHref.billing()} className="p-btn self-start">
            {unpaidBills === 1 ? 'View the bill' : 'View the bills'}
          </Link>
        </>
      ) : (
        <Nothing icon={<CircleCheck size={20} />} title="Nothing to pay" text="Your bills will be kept here." />
      )}
    </Panel>
  );
}

function AcsPanel({ result }: { result: PortalResult<PortalAcs> }) {
  const list = result.kind === 'ok' ? result.data.acs : null;
  return (
    <Panel title="My ACs" action={list?.length ? <Link href={accountHref.acs()}>See all</Link> : undefined}>
      {!list ? (
        <CouldNotLoad what="your ACs" />
      ) : list.length === 0 ? (
        <Nothing icon={<AirVent size={20} />} title="No ACs here yet" text="We add each AC after our first visit, with its service history." />
      ) : (
        <ul className="p-acs">
          {list.slice(0, 3).map((ac) => {
            const badge = coverageBadge(ac.coverage);
            const serviced = formatDate(ac.lastServiceDate);
            return (
              <li key={ac.id}>
                <Link href={accountHref.ac(ac.id)} aria-label={`${ac.room ?? ac.label}, ${acTitle(ac)}`} className="p-link inline-flex min-h-11 items-center">
                  {ac.room ?? ac.label}
                </Link>
                <p>{acTitle(ac)}</p>
                {badge && <StatusBadge status={badge} />}
                {serviced && <p className="p-muted">Last service: {serviced}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** The first three requests that have a report. No report yet: no panel. */
function HistoryPanel({ result }: { result: PortalResult<PortalRequests> }) {
  const done = result.kind === 'ok' ? result.data.requests.filter((r) => r.hasReport).slice(0, 3) : null;
  if (done?.length === 0) return null;
  return (
    <Panel title="Service history" action={done ? <Link href={accountHref.requests()}>See all</Link> : undefined}>
      {done ? (
        <TodoList
          quiet
          items={done.map((r) => ({
            icon: <CircleCheck size={20} />,
            tone: 'good',
            title: [requestTypeLabel(r.type), r.ac?.label].filter(Boolean).join(', '),
            text: `${r.status.label}, ${formatDate(r.visit?.date ?? r.createdAt) ?? r.createdAt}`,
            href: accountHref.request(r.number),
            action: 'See report',
          }))}
        />
      ) : (
        <CouldNotLoad what="your service history" />
      )}
    </Panel>
  );
}

/** /account signed in: the home. */
export async function OverviewScreen() {
  const overview = portalGet<PortalOverview>('/portal/overview', { detail: true });
  // Signed out there is nothing else to read. Signed in, all three are read at the same time.
  const rest = (await accountToken())
    ? Promise.all([portalGet<PortalAcs>('/portal/acs'), portalGet<PortalRequests>('/portal/requests?filter=all')])
    : null;
  const r = await overview;
  if (r.kind === 'not-found') return v1Account();
  if (r.kind !== 'ok') return <PortalFallback result={r} />;

  const [[acs, requests], { identity }] = await Promise.all([rest!, getSiteBasics().catch(() => ({ identity: FALLBACK_IDENTITY }))]);
  const data = r.data;
  const { nextVisit, amc, billing, openRequests, alerts } = data;
  const isNew =
    !nextVisit && !amc && !openRequests && !billing.unpaidBills && acs.kind === 'ok' && acs.data.acs.length === 0 && requests.kind === 'ok' && requests.data.requests.length === 0;
  const status = (requests.kind === 'ok' && requests.data.requests.find((q) => q.number === nextVisit?.requestNumber)?.status) || null;

  return (
    <div className="p-grid">
      <Greeting data={data} isNew={isNew} status={status} phone={identity.phone} />
      <div className="p-help">
        <div className="p-card flex flex-wrap items-center gap-3 p-4">
          <span className="p-icon" aria-hidden="true">
            <MessageSquare size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <b>Need help?</b>
            <p className="p-muted">{identity.hours}</p>
          </div>
          <a href={`https://wa.me/${(identity.whatsapp ?? identity.phone).replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="p-btn-quiet">
            WhatsApp
          </a>
        </div>
      </div>

      {QUICK.map(({ href, icon: Icon, title, text }, i) => (
        <Link key={href} href={href} className="p-card p-quick" data-main={i === 0 || undefined}>
          <span className="p-icon" aria-hidden="true">
            <Icon size={20} />
          </span>
          <span>
            {title}
            <small>{text}</small>
          </span>
        </Link>
      ))}

      {alerts.length > 0 && (
        <Panel title="Things to look at">
          <TodoList
            items={alerts.map((a) => {
              const known = ALERTS[a.kind] ?? { icon: CircleAlert, tone: 'warn' as const, text: '', action: 'Open' };
              const href = alertHref(a.link);
              return {
                icon: <known.icon size={20} />,
                tone: known.tone,
                title: a.text,
                text: known.text,
                // An alert with no page of its own still has someone to ask.
                href: href ?? '/contact',
                action: href ? known.action : 'Contact ESS',
              };
            })}
          />
        </Panel>
      )}

      <AmcPanel amc={amc} />
      <BillsPanel billing={billing} alerts={alerts} />
      <AcsPanel result={acs} />
      <HistoryPanel result={requests} />
    </div>
  );
}
