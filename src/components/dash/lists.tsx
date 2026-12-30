/* Lists inside a panel: what to do first, what happened, and the most asked ACs. */
import Link from 'next/link';
import { AirVent } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { PhotoImage } from '@/components/shop/photo-image';
import { photoChoiceOf, photoSrc } from '@/lib/product-photo';
import type { Tone } from './cards';

interface Todo {
  icon: ReactNode;
  title: string;
  text: string;
  href: string;
  /** The words on the button. */
  action: string;
  tone?: Tone;
}

/** `quiet`: no filled first button, for a list where nothing has to be done. */
export function TodoList({ items, plainLinks, quiet }: { items: Todo[]; plainLinks?: boolean; quiet?: boolean }) {
  const id = useId();
  return (
    <ul className="p-todo">
      {items.map((item, i) => {
        const titleId = `${id}-${i}`;
        const props = { href: item.href, className: i === 0 && !quiet ? 'p-btn' : 'p-btn-quiet', 'aria-describedby': titleId };
        return (
          <li key={titleId}>
            <span className="p-icon" data-tone={item.tone} aria-hidden="true">
              {item.icon}
            </span>
            <div>
              <b id={titleId}>{item.title}</b>
              <p className="p-muted">{item.text}</p>
            </div>
            {plainLinks ? <a {...props}>{item.action}</a> : <Link {...props}>{item.action}</Link>}
          </li>
        );
      })}
    </ul>
  );
}

const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

/** "29 Dec, 12:30 am", India time. A value that is not a date is shown as written. */
function whenText(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? at : when.format(date);
}

export function ActivityList({ items }: { items: { id: string; text: string; at: string }[] }) {
  return (
    <ul className="p-activity">
      {items.map((item) => (
        <li key={item.id}>
          <p>{item.text}</p>
          <time className="p-muted tabular" dateTime={item.at}>
            {whenText(item.at)}
          </time>
        </li>
      ))}
    </ul>
  );
}

export function ProductStrip({ items }: { items: { id: string; name: string; photoUrl: string | null; count: number }[] }) {
  const most = Math.max(1, ...items.map((i) => i.count));
  const unit = <AirVent aria-hidden="true" size={36} />;
  return (
    <ul className="p-strip">
      {items.map((item) => {
        // Only this site's own photos and uploaded ones, as in the shop; next/image refuses other addresses.
        const photo = photoChoiceOf(item.photoUrl);
        return (
          <li key={item.id}>
            <div className="p-shot">
              {photo ? <PhotoImage src={photoSrc(photo)} alt="" fill sizes="(max-width: 760px) 45vw, 220px" fallback={unit} /> : unit}
            </div>
            <b>{item.name}</b>
            <span className="p-muted tabular">
              {item.count} {item.count === 1 ? 'enquiry' : 'enquiries'}
            </span>
            <div className="p-meter" aria-hidden="true">
              <i data-share="" style={{ width: `${Math.round((item.count / most) * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
