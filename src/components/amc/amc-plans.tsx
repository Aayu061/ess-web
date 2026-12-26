'use client';

import { Star } from '@/components/site/footnote';
import Link from 'next/link';
import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { AddToRequest } from '@/components/basket/add-to-request';
import { AMC_SIZES, amcCard, amcExtraCover, amcRateFor, type AmcSizeKey } from '@/lib/amc';
import { cn } from '@/lib/cn';
import { formatInr } from '@/lib/format';
import type { CatalogAmcPlan, PriceBreakup } from '@/lib/pys/types';

const categoryLabel = (c: string) => {
  const t = c.toLowerCase().replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Neumorphic single-choice control (AC size, tonnage). */
function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="neu-inset grid grid-cols-2 gap-1 rounded-[26px] p-1 sm:inline-flex sm:flex-wrap">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-11 rounded-full px-4 text-sm font-semibold transition-colors',
            o.value === value ? 'neu-raised text-ink' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** One plan. Without a price for the chosen AC there is nothing to add, so it has no button. */
function PlanCard({ plan: p, rate, ac }: { plan: CatalogAmcPlan; rate: PriceBreakup | null; ac?: { type: 'SPLIT' | 'WINDOW'; tonnage: number } }) {
  const card = amcCard(p);
  const extra = amcExtraCover(p);
  return (
    <article aria-label={p.name} className="glass flex flex-col rounded-3xl p-6 text-ink">
      <h3 className="text-xl">{p.name}</h3>
      <p className="mt-1 text-sm text-muted">{`${p.visitsPerYear} visits a year`}</p>
      {card.covers.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {card.covers.map((c) => (
            <li key={c} className="flex items-center gap-2">
              <Check aria-hidden="true" size={16} className="text-cool" />
              {c}
            </li>
          ))}
        </ul>
      )}
      {extra && <p className="mt-3 text-sm text-muted">{extra}</p>}
      <div className="mt-auto pt-5">
        {rate ? (
          <>
            <p>
              <span className="tabular text-2xl font-extrabold">{formatInr(rate.total)}</span>
              <span className="text-sm text-muted">
                {' '}
                a year incl. GST{p.rates.flat ? ', any AC' : ''}
                <Star />
              </span>
            </p>
            <AddToRequest className="mt-3" line={{ type: 'AMC', ref: p.code, name: p.name, ac: p.rates.flat ? undefined : ac }} />
          </>
        ) : (
          <p className="font-semibold text-muted">Not for this AC</p>
        )}
      </div>
    </article>
  );
}

/**
 * Every AMC plan with its yearly price for the AC the customer picks. Adding a plan records the
 * AC type and size so PYS prices it the same way.
 */
export function AmcPlans({ plans }: { plans: CatalogAmcPlan[] }) {
  const [sizeKey, setSizeKey] = useState<AmcSizeKey>('splitSmall');
  const size = AMC_SIZES.find((s) => s.key === sizeKey)!;
  const [tonnage, setTonnage] = useState<number>(size.tonnages[size.tonnages.length - 1]);
  const pickSize = (k: AmcSizeKey) => {
    const s = AMC_SIZES.find((x) => x.key === k)!;
    setSizeKey(k);
    setTonnage(s.tonnages[s.tonnages.length - 1]);
  };

  const [showOthers, setShowOthers] = useState(false);
  // Only plans with a price for the chosen AC show at once; the rest wait behind a button.
  const fitting = plans.filter((p) => amcRateFor(p, sizeKey));
  const others = plans.filter((p) => !amcRateFor(p, sizeKey));
  const categories = [...new Set(fitting.map((p) => p.category))];
  const hasFlat = plans.some((p) => p.rates.flat);

  return (
    <div>
      <div className="glass flex flex-col gap-4 rounded-3xl p-5 text-ink sm:p-6">
        <p className="font-bold">Which AC is it for?</p>
        <Segmented label="AC type and size" options={AMC_SIZES.map((s) => ({ value: s.key, label: s.label }))} value={sizeKey} onChange={pickSize} />
        <Segmented
          label="AC size in ton"
          options={size.tonnages.map((t) => ({ value: t, label: `${t} ton` }))}
          value={tonnage}
          onChange={setTonnage}
        />
      </div>

      {categories.map((cat) => (
        <section key={cat} aria-labelledby={`amc-${cat}`} className="mt-10">
          <h2 id={`amc-${cat}`} className="text-2xl sm:text-3xl">
            {categoryLabel(cat)}
          </h2>
          <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {fitting
              .filter((p) => p.category === cat)
              .map((p) => (
                <PlanCard key={p.code} plan={p} rate={amcRateFor(p, sizeKey)} ac={{ type: size.type, tonnage }} />
              ))}
          </div>
        </section>
      ))}

      {plans.length > 0 && fitting.length === 0 && (
        <p className="glass mt-8 rounded-3xl p-6 text-ink">
          No plan fits this AC. We can still help:{' '}
          <Link href="/contact" className="inline-flex min-h-11 items-center font-semibold text-cool underline underline-offset-4">
            Contact us
          </Link>
        </p>
      )}

      {others.length > 0 && (
        <div className="mt-8">
          <button
            type="button"
            aria-expanded={showOthers}
            aria-controls="amc-others"
            onClick={() => setShowOthers((v) => !v)}
            className="glass inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold text-ink"
          >
            Show plans for other ACs
            <ChevronDown aria-hidden="true" size={18} className={cn('transition-transform motion-reduce:transition-none', showOthers && 'rotate-180')} />
          </button>
          <div id="amc-others" hidden={!showOthers} className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {showOthers && others.map((p) => <PlanCard key={p.code} plan={p} rate={null} />)}
          </div>
        </div>
      )}

      <section aria-labelledby="amc-compare" className="mt-12 max-lg:hidden">
        <h2 id="amc-compare" className="text-2xl">
          Compare every plan
        </h2>
        <div className="glass mt-4 overflow-hidden rounded-3xl text-ink">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--glass-line)]">
                <th scope="col" className="p-4">
                  Plan
                </th>
                <th scope="col" className="p-4">
                  Visits
                </th>
                {AMC_SIZES.map((s) => (
                  <th key={s.key} scope="col" className="p-4">
                    {s.label}
                  </th>
                ))}
                {hasFlat && (
                  <th scope="col" className="p-4">
                    Any AC
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="tabular">
              {plans.map((p) => (
                <tr key={p.code} className="border-b border-[var(--glass-line)] last:border-0">
                  <th scope="row" className="p-4 font-semibold">
                    {p.name}
                  </th>
                  <td className="p-4">{p.visitsPerYear}</td>
                  {AMC_SIZES.map((s) => (
                    <td key={s.key} className="p-4">
                      {p.rates[s.key] ? formatInr(p.rates[s.key]!.total) : '—'}
                    </td>
                  ))}
                  {hasFlat && <td className="p-4">{p.rates.flat ? formatInr(p.rates.flat.total) : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
