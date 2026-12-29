'use client';

/*
 * Counts by day. The lines are SVG stretched to the card's width; all words and dots are HTML, so they keep their size
 * on a phone. Pointer, touch or the arrow keys pick a day; a hidden table holds every value.
 */
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatDate } from '@/lib/format';

const shortDay = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekDay = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' });

/** The drawing is 100 high and 100 wide, in shares of its box. */
const HIGH = 100;

export function LineChart({ series, days, label }: { series: { name: string; values: number[] }[]; days: string[]; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const last = days.length - 1;
  // A multiple of 4, so that the top and the middle of the axis are whole numbers.
  const top = Math.max(4, Math.ceil(Math.max(0, ...series.flatMap((s) => s.values)) / 4) * 4);
  const x = (i: number) => (last > 0 ? (i / last) * 100 : 50);
  const y = (v: number) => HIGH - (v / top) * HIGH;
  const path = (values: number[]) => days.map((_, i) => `${i ? 'L' : 'M'}${x(i)} ${y(values[i] ?? 0)}`).join(' ');

  // Up to 7 day names, or up to 4 dates for a longer time, always ending on the last day.
  const step = days.length <= 7 ? 1 : Math.ceil(days.length / 4);
  const format = days.length <= 7 ? weekDay : shortDay;
  const named = days.map((day, i) => ({ day, i })).filter(({ i }) => (last - i) % step === 0);

  // The day chosen before can be outside a shorter list of days.
  const shown = at === null || last < 0 ? null : Math.min(at, last);

  function onKeyDown(e: KeyboardEvent) {
    // Alt and an arrow is the browser's own Back and Forward.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const from = shown ?? last;
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[e.key];
    if (e.key === 'Escape') return setAt(null);
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(last, to)));
  }
  function onPointer(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last))));
  }

  return (
    <div className="p-chart">
      <ul className="p-legend" aria-hidden="true">
        {series.map((s, n) => (
          <li key={s.name}>
            <i className="p-swatch" style={{ background: `var(--s${(n % 4) + 1})` }} />
            {s.name}
          </li>
        ))}
      </ul>
      <div className="p-yaxis tabular" aria-hidden="true">
        {[top, top / 2, 0].map((tick) => (
          <span key={tick} style={{ top: `${y(tick)}%` }}>
            {tick}
          </span>
        ))}
      </div>
      <div
        className="p-plot"
        role="group"
        aria-label={`${label}. Use the left and right arrow keys to read each day.`}
        tabIndex={0}
        onFocus={() => setAt((now) => now ?? last)}
        onBlur={() => setAt(null)}
        onKeyDown={onKeyDown}
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        // On a phone: the finger turned out to be scrolling the page.
        onPointerCancel={() => setAt(null)}
        onPointerLeave={(e) => e.pointerType !== 'touch' && setAt(null)}
      >
        <svg viewBox={`0 0 100 ${HIGH}`} preserveAspectRatio="none" aria-hidden="true">
          {[top, top / 2, 0].map((tick) => (
            <line key={tick} className="p-gridline" x1="0" x2="100" y1={y(tick)} y2={y(tick)} />
          ))}
          {series[0] && last > 0 && <path d={`${path(series[0].values)} L100 ${HIGH} L0 ${HIGH} Z`} fill="var(--s1)" opacity="0.08" />}
          {series.map((s, n) => (
            <path key={s.name} data-line="" className="p-line" d={path(s.values)} fill="none" stroke={`var(--s${(n % 4) + 1})`} />
          ))}
          {shown !== null && <line className="p-cursor" x1={x(shown)} x2={x(shown)} y1="0" y2={HIGH} />}
        </svg>
        {last >= 0 &&
          series.map((s, n) => (
            <i
              key={s.name}
              className="p-dot"
              style={{ left: `${x(shown ?? last)}%`, top: `${y(s.values[shown ?? last] ?? 0)}%`, background: `var(--s${(n % 4) + 1})` }}
            />
          ))}
        <div role="status">
          {shown !== null && (
            // Moved left by its own share of the width, so it stays inside the card at both ends.
            <div className="p-tip tabular" style={{ left: `${x(shown)}%`, transform: `translateX(-${x(shown)}%)` }}>
              <b>{formatDate(days[shown])}</b>
              {series.map((s) => (
                <span key={s.name}>
                  {s.name}: {s.values[shown] ?? 0}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="p-xaxis" aria-hidden="true">
        {named.map(({ day, i }) => (
          <span key={day} style={{ left: `${x(i)}%`, transform: `translateX(-${x(i)}%)` }}>
            {format.format(new Date(`${day}T00:00:00Z`))}
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              {series.map((s) => (
                <th key={s.name} scope="col">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr key={day}>
                <th scope="row">{formatDate(day)}</th>
                {series.map((s) => (
                  <td key={s.name}>{s.values[i] ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
