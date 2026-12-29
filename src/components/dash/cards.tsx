/*
 * The cards of the Overview and Home pages. All text sits on a card, so coloured text is allowed here (see the top of
 * app/portal.css). Put them in an element with className "p-grid": `span` is how many of its 12 columns a panel takes.
 */
import Link from 'next/link';
import { CircleAlert, CircleX, TrendingUp } from 'lucide-react';
import type { ReactNode } from 'react';

export type Tone = 'hot' | 'good' | 'warn';

export function StatCard({
  label,
  value,
  note,
  noteKind = 'plain',
  icon,
  tone,
  href,
  plainLink,
}: {
  label: string;
  /** null means the number could not be read. It is never shown as 0. */
  value: string | number | null;
  note?: string;
  noteKind?: 'late' | 'up' | 'plain';
  icon: ReactNode;
  tone?: Tone;
  href?: string;
  /** A full page load instead of next/link (the seller area). */
  plainLink?: boolean;
}) {
  const failed = value === null;
  const inside = (
    <>
      <span className="p-stat-label">{label}</span>
      <span className="p-icon p-stat-icon" data-tone={tone} aria-hidden="true">
        {icon}
      </span>
      {failed ? <b className="p-stat-failed">Could not load</b> : <b className="p-stat-value tabular">{value}</b>}
    </>
  );
  // A late note says so with an icon and the word, not only with its colour.
  const word = noteKind === 'late' && note && !/\blate\b/i.test(note) ? 'Late: ' : '';
  const noteLine =
    note && !failed ? (
      <p className="p-note" data-kind={noteKind}>
        {noteKind === 'late' && <CircleAlert aria-hidden="true" size={16} />}
        {noteKind === 'up' && <TrendingUp aria-hidden="true" size={16} />}
        <span>
          {word}
          {note}
        </span>
      </p>
    ) : null;
  const props = { className: 'p-card p-stat', 'data-tone': failed ? undefined : tone };

  if (!href) {
    return (
      <div {...props}>
        <div className="p-stat-top">{inside}</div>
        {noteLine}
      </div>
    );
  }
  const body = (
    <>
      <span className="p-stat-top">{inside}</span>
      {noteLine}
    </>
  );
  return plainLink ? (
    <a href={href} {...props}>
      {body}
    </a>
  ) : (
    <Link href={href} {...props}>
      {body}
    </Link>
  );
}

export function Panel({ title, action, children, span = 12 }: { title: string; action?: ReactNode; children: ReactNode; span?: 3 | 4 | 5 | 6 | 7 | 8 | 12 }) {
  return (
    <section className="p-card p-panel" data-span={span}>
      <div className="p-panel-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** No records yet: what will show here, and what to do about it. */
export function Nothing({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="p-nothing">
      <span className="p-icon" aria-hidden="true">
        {icon}
      </span>
      <p>
        <b>{title}</b>
      </p>
      <p className="p-muted">{text}</p>
      {action}
    </div>
  );
}

/** A read that failed. `what` finishes the sentence: "recent activity". */
export function CouldNotLoad({ what }: { what: string }) {
  return (
    <div className="p-nothing">
      <span className="p-icon" data-tone="hot" aria-hidden="true">
        <CircleX size={20} />
      </span>
      <p>
        <b>Could not load {what}</b>
      </p>
      <p className="p-muted">Reload the page to try again.</p>
    </div>
  );
}
