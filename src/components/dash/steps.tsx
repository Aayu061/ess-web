/* How many get from one step to the next: each bar is its share of the first step. */
export function StepBars({ steps }: { steps: { label: string; value: number }[] }) {
  const first = steps[0]?.value ?? 0;
  return (
    <ol className="p-steps p-inset">
      {steps.map((s, i) => (
        <li key={s.label}>
          <b className="tabular">{s.value}</b>
          <span className="p-muted">{s.label}</span>
          {first > 0 && (
            <div className="p-step-track" aria-hidden="true">
              <i
                data-bar=""
                data-last={i === steps.length - 1 || undefined}
                style={{ height: `${Math.min(100, Math.round((s.value / first) * 100))}%` }}
              />
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
