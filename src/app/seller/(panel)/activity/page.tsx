import type { Metadata } from 'next';
import { Pager, READ_ONLY_PAGE, ReadOnlyNotice, SellerMessage, loadSellerPage } from '@/components/seller/listings-view';
import { formatReceived } from '@/lib/admin/requests';
import { activitySentence, sellerActivityHref, type SellerActivityPage } from '@/lib/seller/activity';
import { askedPage } from '@/lib/seller/messages-page';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Activity' };

export const instant = false;

/** /seller/activity: who did what on this seller's account, newest first. Readable also while not active. */
export default async function SellerActivityScreen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const page = askedPage((await searchParams).page);
  const result = await loadSellerPage(() => sellerRequest<SellerActivityPage>('GET', `/activity?page=${page}`));
  if (!result.ok) return <SellerMessage title="Activity">{result.message}</SellerMessage>;
  const { data } = result;
  // An action this website does not know yet is left out.
  const rows = data.items.flatMap((item) => {
    const sentence = activitySentence(item);
    return sentence ? [{ id: item.id, at: item.at, sentence }] : [];
  });

  return (
    <>
      <h1 className="text-2xl font-bold text-ink">Activity</h1>
      <ReadOnlyNotice notice={result.notice} rest={READ_ONLY_PAGE} />
      <p className="text-sm text-muted">Actions by ESS are listed from the day this page started.</p>
      {rows.length === 0 ? (
        <p className="p-card rounded-[24px] p-6 text-lg font-bold text-ink">{page > 1 ? 'There is nothing on this page.' : 'Nothing is listed here yet.'}</p>
      ) : (
        <ul aria-label="Activity" className="flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.id} className="p-card @container min-w-0 rounded-[24px] p-4 text-ink">
              <div className="flex flex-col @2xl:flex-row @2xl:items-baseline @2xl:justify-between @2xl:gap-4">
                <p className="min-w-0 wrap-anywhere">{row.sentence}</p>
                <time dateTime={row.at} className="shrink-0 text-sm text-muted tabular-nums">
                  {formatReceived(row.at)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager fullLoad label="Activity pages" page={page - 1} hasMore={data.hasMore === true} href={(n) => sellerActivityHref(n + 1)} />
    </>
  );
}
