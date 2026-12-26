import { getSellerOverview, unreadText } from '@/lib/seller/overview';

/** The unread number next to "Messages" in the menu; nothing when there is none, or PYS did not say. */
export async function UnreadBadge() {
  const unread = (await getSellerOverview())?.unread;
  if (typeof unread !== 'number' || unread < 1) return null;
  return (
    <>
      <span aria-hidden="true" className="ml-1.5 inline-flex min-w-6 justify-center rounded-full bg-heat/12 px-2 text-sm tabular-nums text-heat-text">
        {unread > 99 ? '99+' : unread}
      </span>
      <span className="sr-only"> {unreadText(unread)}</span>
    </>
  );
}
