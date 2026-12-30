import Link from 'next/link';
import { StatusBadge } from '@/components/ui/status-badge';
import { Panel, controlLink } from '@/components/account/portal-ui';
import { acTitle, formatDate, formatTime, requestTypeLabel, statusLabel } from '@/lib/portal-format';
import type { AccountOverview } from '@/lib/account';
import { signOut } from '@/app/account/actions';

const dash = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));

type AmcContract = AccountOverview['amc'][number];

/**
 * "Visits: 2 used, 2 left of 4" for an AMC contract. Without a fixed number left, just the visits used.
 * Null when PYS did not send visitsUsed (an older answer), so the card falls back to the total only.
 */
export function amcVisitsText(c: Pick<AmcContract, 'visitsUsed' | 'visitsLeft' | 'totalVisits'>): string | null {
  if (typeof c.visitsUsed !== 'number') return null;
  const used = `Visits: ${c.visitsUsed} used`;
  if (typeof c.visitsLeft !== 'number') return used;
  return `${used}, ${c.visitsLeft} left${c.totalVisits ? ` of ${c.totalVisits}` : ''}`;
}

/** A signed-in customer's own ACs, AMC contracts and service history (data from PYS, nothing internal). */
export function AccountView({ data }: { data: AccountOverview }) {
  const { customer, acs, amc, requests } = data;
  return (
    <div className="p-grid">
      <section aria-labelledby="acct-hello" className="p-card col-span-full flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 id="acct-hello" className="text-2xl">
            Hello, {customer.name}
          </h2>
          <p className="mt-1 text-muted">
            {[customer.companyName, customer.email, customer.phone, customer.city].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/book" className="p-btn">
            Book a service
          </Link>
          <form action={signOut}>
            <button type="submit" className="p-btn-quiet">
              Sign out
            </button>
          </form>
        </div>
      </section>

      <Panel id="acct-requests" title="Your service requests">
        {requests.length === 0 ? (
          <p className="text-muted">No service requests yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {requests.map((r) => (
              <li key={r.requestNumber} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
                <div>
                  <p className="font-semibold">
                    {requestTypeLabel(r.type)} · {r.requestNumber}
                  </p>
                  <p className="text-sm text-muted">
                    Requested {formatDate(r.createdAt) ?? r.createdAt}
                    {r.visit && ` · Visit ${formatDate(r.visit.date) ?? r.visit.date}${r.visit.startTime ? `, ${formatTime(r.visit.startTime) ?? ''}` : ''}`}
                    {r.visit?.technicianFirstName && ` · Technician: ${r.visit.technicianFirstName}`}
                  </p>
                </div>
                <StatusBadge status={r.status} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel id="acct-amc" title="Your AMC contracts">
        {amc.length === 0 ? (
          <p className="text-muted">
            No AMC contract yet.{' '}
            <Link href="/amc" className={controlLink}>
              See AMC plans
            </Link>
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {amc.map((c) => {
              const visits = amcVisitsText(c);
              return (
                <li key={c.contractNumber} className="rounded-2xl border border-line p-4">
                  <p className="font-semibold">{c.plan ?? 'AMC'}</p>
                  <p className="text-sm text-muted">
                    {c.contractNumber} · {statusLabel(c.status)}
                  </p>
                  <p className="mt-2 text-sm">
                    {formatDate(c.startDate) ?? dash(c.startDate)} to {formatDate(c.endDate) ?? dash(c.endDate)}
                    {!visits && c.totalVisits ? ` · ${c.totalVisits} visits` : ''} · {c.acCount} AC{c.acCount === 1 ? '' : 's'}
                  </p>
                  {visits && <p className="mt-1 text-sm font-semibold">{visits}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel id="acct-acs" title="Your ACs">
        {acs.length === 0 ? (
          <p className="text-muted">No ACs on record yet. We add them at your first visit.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {acs.map((a, i) => (
              <li key={a.tag ?? i} className="rounded-2xl border border-line p-4">
                <p className="font-semibold">
                  {acTitle(a)}
                </p>
                <p className="text-sm text-muted">
                  {[a.room, a.model, a.tag].filter(Boolean).join(' · ') || '—'}
                </p>
                {a.warrantyUntil && <p className="mt-1 text-sm">Warranty until {formatDate(a.warrantyUntil) ?? a.warrantyUntil}</p>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
