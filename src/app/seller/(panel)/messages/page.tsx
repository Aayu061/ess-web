import type { Metadata } from 'next';
import { Pager, READ_ONLY_PAGE, ReadOnlyNotice, SellerMessage, loadSellerPage } from '@/components/seller/listings-view';
import { MessageList } from '@/components/seller/message-list';
import { askedPage, sellerMessagesHref, type SellerNotificationPage } from '@/lib/seller/messages-page';
import { sellerRequest } from '@/lib/seller/pys-seller';

export const metadata: Metadata = { title: 'Messages' };

/** Rendered per request, like /seller/products (N-1): there is no instant shell to show. */
export const instant = false;

/** /seller/messages: what happened on this seller's account, newest first. Readable also while not active. */
export default async function SellerMessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const page = askedPage((await searchParams).page);
  const result = await loadSellerPage(() => sellerRequest<SellerNotificationPage>('GET', `/notifications?page=${page}`));
  if (!result.ok) return <SellerMessage title="Messages">{result.message}</SellerMessage>;
  const { data } = result;

  return (
    <>
      <h1 className="text-2xl font-bold text-ink">Messages</h1>
      <ReadOnlyNotice notice={result.notice} rest={READ_ONLY_PAGE} />
      <MessageList
        key={page}
        messages={data.messages}
        canMark={result.notice === null}
        emptyText={page > 1 ? 'There are no messages on this page.' : 'You have no messages yet.'}
      />
      <Pager fullLoad label="Message pages" page={page - 1} hasMore={data.hasMore === true} href={(n) => sellerMessagesHref(n + 1)} />
    </>
  );
}
