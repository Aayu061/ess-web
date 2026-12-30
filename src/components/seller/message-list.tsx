'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { markMessageRead, markMessagesRead, type SellerMarkState } from '@/app/seller/actions/messages';
import { Alert } from '@/components/admin/alert';
import { Button } from '@/components/ui/button';
import { formatReceived } from '@/lib/admin/requests';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { messageLink, messageSentence, type SellerNotification } from '@/lib/seller/messages-page';

const UNREACHABLE = 'We could not mark this as read. Please try again in a minute.';

/** One page of messages. Subject and note are shown as text only. A seller that is not active can only read (canMark). */
export function MessageList({ messages, canMark, emptyText }: { messages: readonly SellerNotification[]; canMark: boolean; emptyText: string }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<{ done: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const inFlight = useRef(false);
  const outcomeRef = useRef<HTMLParagraphElement>(null);
  const idBase = useId();
  const unread = messages.filter((m) => !m.read).map((m) => m.id);

  // The button that was pressed goes (or was disabled, which drops the focus): move the focus to what was said.
  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);

  function mark(send: () => Promise<SellerMarkState>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setOutcome(null);
    start(async () => {
      let state: SellerMarkState;
      try {
        state = await send();
      } catch {
        state = { error: UNREACHABLE };
      } finally {
        inFlight.current = false;
      }
      // Full page loads: nothing of this seller's stays in the document.
      if (state.authError) window.location.replace(`${SELLER_LOGIN_PATH}?expired=1`);
      else if (state.passwordStep) window.location.replace(SELLER_PASSWORD_STEP);
      else {
        setOutcome(state.ok ? { done: true, text: 'Marked as read.' } : { done: false, text: state.error ?? UNREACHABLE });
        if (state.ok || state.readOnly) router.refresh();
      }
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {outcome &&
        (outcome.done ? (
          <p ref={outcomeRef} tabIndex={-1} role="status" className="p-say font-semibold text-ink">
            {outcome.text}
          </p>
        ) : (
          <Alert ref={outcomeRef} tabIndex={-1}>
            {outcome.text}
          </Alert>
        ))}
      {canMark && unread.length > 0 && (
        <Button variant="glass" size="sm" className="self-start" disabled={pending} onClick={() => mark(() => markMessagesRead(unread))}>
          Mark this page as read
        </Button>
      )}
      {messages.length === 0 ? (
        <p className="p-card rounded-[24px] p-6 text-lg font-bold text-ink">{emptyText}</p>
      ) : (
        <ul aria-label="Messages" className="flex flex-col gap-3">
          {messages.map((m) => {
            const link = messageLink(m);
            const textId = `${idBase}-${m.id}`;
            return (
              <li key={m.id} className="p-card @container min-w-0 rounded-[24px] p-4 text-ink">
                {/* The buttons stand beside the words when there is room. */}
                <div className="flex flex-col items-start gap-2 @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-4">
                  <div className="flex min-w-0 flex-col items-start gap-2">
                    {!m.read && <span className="rounded-full bg-heat/12 px-3 py-0.5 text-sm font-semibold text-heat-text [.portal_&]:bg-(--card-solid)">New</span>}
                    <p id={textId} className={`whitespace-pre-line wrap-anywhere ${m.read ? '' : 'font-semibold'}`}>
                      {messageSentence(m)}
                    </p>
                    <time dateTime={m.at} className="text-sm text-muted tabular-nums">
                      {formatReceived(m.at)}
                    </time>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 @2xl:shrink-0 @2xl:justify-end">
                    {link && (
                      // A full page load, as every way into the seller pages (components/seller/fresh-document).
                      <a href={link.href} aria-describedby={textId} className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline">
                        {link.label}
                      </a>
                    )}
                    {canMark && !m.read && (
                      <Button variant="glass" size="sm" aria-describedby={textId} disabled={pending} onClick={() => mark(() => markMessageRead(m.id))}>
                        Mark as read
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
