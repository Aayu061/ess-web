/* A ring of shares, with each label and number written beside it. */
const R = 54;
const ROUND = 2 * Math.PI * R;
const colour = (i: number) => `var(--s${(i % 4) + 1})`;

export function Donut({ parts, centre }: { parts: { label: string; value: number }[]; centre: string }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const drawn = parts.map((p, i) => ({ ...p, i })).filter((p) => p.value > 0);
  // A small space between two parts; a whole ring has none.
  const gap = drawn.length > 1 ? 2.5 : 0;
  const arcs = drawn.map((p, at) => {
    const before = drawn.slice(0, at).reduce((sum, q) => sum + q.value, 0);
    const long = Math.max((p.value / total) * ROUND - gap, 1);
    return { ...p, long, rest: gap ? ROUND - long : 0, start: (before / total) * ROUND };
  });

  return (
    <div className="p-donut">
      <svg viewBox="0 0 150 150" role="img" aria-label={`${total} ${centre}`}>
        <circle className="p-track" cx="75" cy="75" r={R} />
        {arcs.map((a) => (
          <circle
            key={a.label}
            data-part=""
            cx="75"
            cy="75"
            r={R}
            fill="none"
            stroke={colour(a.i)}
            strokeWidth="22"
            strokeDasharray={`${a.long} ${a.rest}`}
            strokeDashoffset={-a.start}
            transform="rotate(-90 75 75)"
          />
        ))}
        <text className="p-donut-total" x="75" y="77" textAnchor="middle">
          {total}
        </text>
        <text className="p-donut-word" x="75" y="94" textAnchor="middle">
          {centre}
        </text>
      </svg>
      <ul>
        {parts.map((p, i) => (
          <li key={p.label}>
            <span>
              <i className="p-swatch" style={{ background: colour(i) }} />
              {p.label}
            </span>
            <b className="tabular">{p.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
