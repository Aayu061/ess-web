import Link from 'next/link';
import { CHANGE_REQUESTS_PATH, changeRequestsHref, type ChangeRequestView } from '@/lib/admin/change-requests';
import { loadAdmin } from '@/lib/admin/guard';
import { isEssAdmin } from '@/lib/admin/nav';
import { adminRequest, getMe } from '@/lib/admin/pys-admin';
import type { AdminChangeRequestPage } from '@/lib/admin/types';
import { ChangeRequestList } from './change-requests';
import { NoAccess } from './no-access';
import { PysUnreachable } from './pys-link';
import { StatusTabs } from './status-tabs';

const linkStyles = 'inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline';

/** "Change requests (2)", for an ESS Admin only. Nothing when PYS sends no number (an older PYS has no such list). */
export function ChangeRequestsLink({ count }: { count: number | undefined }) {
  if (typeof count !== 'number') return null;
  return (
    <Link href={CHANGE_REQUESTS_PATH} className={`${linkStyles} tabular-nums`}>
      Change requests ({count})
    </Link>
  );
}

type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * /admin/sellers/changes (rendered per request, inside <Suspense>). ESS Admin only: the role is checked before any
 * request is read. `?show=decided` lists the decided ones; `?page=` from 1, 20 a page.
 */
export async function ChangeRequestsScreen({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const view: ChangeRequestView = first(params.show) === 'decided' ? 'decided' : 'open';
  const asked = first(params.page) ?? '';
  const page = /^\d{1,4}$/.test(asked) && Number(asked) >= 1 ? Number(asked) : 1;
  const here = changeRequestsHref(view, page);

  const me = await loadAdmin(getMe(), here);
  if (!me.ok) return <PysUnreachable retryHref={here} />;
  if (!isEssAdmin(me.data.roles)) {
    return <NoAccess hasRole reason="Only an ESS Admin can decide change requests. Ask an ESS Admin if you need it." />;
  }
  const result = await loadAdmin(
    adminRequest<AdminChangeRequestPage>('GET', `/change-requests?status=${view === 'open' ? 'PENDING' : 'DECIDED'}&page=${page}`),
    here,
  );

  return (
    <>
      <Link href="/admin/sellers" className={linkStyles}>
        Back to Sellers
      </Link>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Change requests</h1>
      <p className="mt-2 max-w-3xl text-muted">What sellers asked ESS to change in their company details. Nothing changes until you apply it.</p>
      <div className="mt-6">
        <StatusTabs
          label="Change request status"
          current={view}
          tabs={[
            { key: 'open', label: 'Open', href: changeRequestsHref('open') },
            { key: 'decided', label: 'Decided', href: changeRequestsHref('decided') },
          ]}
        />
      </div>
      <div className="mt-6 max-w-3xl">
        {!result.ok ? (
          <PysUnreachable retryHref={here} />
        ) : (
          <>
            {/* Another tab or page starts with no notes from the last one. */}
            <ChangeRequestList
              key={`${view}-${page}`}
              requests={result.data.requests}
              emptyText={view === 'open' ? 'No change requests are waiting.' : 'No decided requests yet.'}
            />
            {(page > 1 || result.data.hasMore) && (
              <nav aria-label="Pages of change requests" className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
                {page > 1 && (
                  <Link href={changeRequestsHref(view, page - 1)} className={linkStyles}>
                    Newer
                  </Link>
                )}
                {result.data.hasMore && (
                  <Link href={changeRequestsHref(view, page + 1)} className={linkStyles}>
                    Older
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </div>
    </>
  );
}
