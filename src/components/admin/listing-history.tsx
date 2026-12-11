import Link from 'next/link';
import { changedFields, listingHref, type RevisionView } from '@/lib/admin/listings';
import { formatDate } from '@/lib/format';
import { ChangeTable, ListingStatusBadge } from './listing-review';

const when = (v: string | null) => (v ? (formatDate(v) ?? v) : null);

/**
 * Every revision of one product, newest first: the decision (who, when, the reason) and what it
 * changed, with the old and new values. All listing text is rendered as text.
 */
export function ListingHistory({ revisions }: { revisions: readonly RevisionView[] }) {
  if (revisions.length === 0) {
    return (
      <div className="glass rounded-[24px] p-6 text-ink">
        <p className="text-muted">No changes have been made to this product yet.</p>
      </div>
    );
  }
  return (
    <ul aria-label="History" className="flex flex-col gap-4">
      {revisions.map((rev) => {
        const fields = changedFields(rev.kind === 'NEW' ? null : rev.before, rev.payload);
        const decided = rev.status === 'APPROVED' || rev.status === 'REJECTED';
        return (
          <li key={rev.id} className="glass flex flex-col gap-3 rounded-[24px] p-4 text-ink sm:p-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ListingStatusBadge status={rev.status} />
              <span className="font-semibold">{rev.kind === 'NEW' ? 'New listing' : 'Change'}</span>
              <Link href={listingHref(rev.id)} className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
                Open
              </Link>
            </div>
            <p className="text-sm break-words text-muted">
              Drafted by {rev.createdByName ?? 'unknown'} on {when(rev.createdAt)}
              {rev.submittedAt ? ` · Sent for review on ${when(rev.submittedAt)}` : ''}
              {decided && rev.reviewedAt ? ` · ${rev.status === 'APPROVED' ? 'Approved' : 'Rejected'} by ${rev.reviewedByName ?? 'unknown'} on ${when(rev.reviewedAt)}` : ''}
            </p>
            {rev.reviewReason && <p className="break-words">Reason: {rev.reviewReason}</p>}
            {fields.length > 0 && <ChangeTable label="Fields" fields={fields} before={rev.kind === 'NEW' ? null : rev.before} after={rev.payload} noBefore={rev.kind === 'NEW' ? 'New listing' : 'Not recorded'} />}
          </li>
        );
      })}
    </ul>
  );
}
