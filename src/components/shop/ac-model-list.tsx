'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { buttonStyles } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { ProductArt } from '@/components/shop/product-art';
import {
  AC_TYPE_LABELS,
  NO_AC_FILTERS,
  acModelAskName,
  acModelFacets,
  acModelPriceHref,
  acModelSpecs,
  filterAcModels,
  type AcFilters,
  type AcModel,
  type TonBand,
} from '@/lib/ac-models';
import { cn } from '@/lib/cn';
import { NEW_AC_CONTACT_HREF } from '@/lib/shop-mode';

/** All the cards at once are very long on a phone; the rest wait behind "Show more". */
const PAGE_SIZE = 12;
/** ProductArt reads the drawing from a name; the floor-standing drawing is the one it calls a tower. */
const DRAWING_NAME = { split: 'split', window: 'window', cassette: 'cassette', floor: 'floor standing' } as const;

/** One AC: its uploaded photo or else a drawing of its type, the facts, and the way to ask its price. */
function ModelCard({ model, hidden }: { model: AcModel; hidden: boolean }) {
  return (
    <li hidden={hidden} className="glass flex flex-col overflow-hidden rounded-3xl text-ink">
      {/* The picture adds nothing to the facts below for a screen reader. */}
      <div aria-hidden="true">
        <ProductArt product={{ name: DRAWING_NAME[model.type], imageUrl: model.photo ?? null }} sizes="(max-width: 640px) 90vw, 30vw" className="aspect-[5/2] sm:aspect-[3/2]" />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <p className="text-sm font-semibold text-muted">{model.brand}</p>
          <h3 className="mt-1 text-lg break-words">{model.model}</h3>
        </div>
        <ul className="flex flex-wrap gap-2">
          {acModelSpecs(model).map((spec) => (
            <li key={spec} className="rounded-full bg-cool/12 px-3 py-1 text-sm font-semibold">
              {spec}
            </li>
          ))}
        </ul>
        {/* prefetch off: a visitor on a weak connection should not fetch the contact page once for every card. */}
        <Link
          href={acModelPriceHref(model)}
          prefetch={false}
          aria-label={acModelAskName(model)}
          className={cn(buttonStyles({ size: 'sm' }), 'mt-auto w-full')}
        >
          Ask for a price
        </Link>
      </div>
    </li>
  );
}

/**
 * The AC models with filters. Every model is in the server HTML. The filters are kept here only, never in the address:
 * the closed /shop is served at its clean address (closedShopRedirect in src/lib/shop-mode.ts).
 */
export function AcModelList({ models }: { models: readonly AcModel[] }) {
  const { brands, types } = acModelFacets(models);
  const [filters, setFilters] = useState<AcFilters>(NO_AC_FILTERS);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const list = useRef<HTMLUListElement>(null);
  // The card to move to after "Show more", so the keyboard carries on at the first new one.
  const focusAt = useRef<number | null>(null);
  const count = useRef<HTMLParagraphElement>(null);
  const shown = filterAcModels(models, filters);
  const filtered = Object.values(filters).some(Boolean);

  useEffect(() => {
    if (focusAt.current === null) return;
    list.current?.children[focusAt.current]?.querySelector('a')?.focus();
    focusAt.current = null;
  }, [limit]);

  const change = (next: Partial<AcFilters>) => {
    setFilters((now) => ({ ...now, ...next }));
    setLimit(PAGE_SIZE);
  };
  const clear = () => {
    change(NO_AC_FILTERS);
    // "Clear filters" is about to go: without this the keyboard would fall back to the top of the page. The count,
    // not the search box, so that a phone does not open its keyboard.
    count.current?.focus();
  };

  return (
    <>
      <section aria-label="Find your AC" className="glass grid grid-cols-2 gap-3 rounded-3xl p-4 text-ink sm:p-5 lg:grid-cols-4">
        <div className="col-span-2 lg:col-span-4">
          <Field label="Search by model number">
            {({ id }) => <Input id={id} type="search" autoComplete="off" value={filters.q} onChange={(e) => change({ q: e.target.value })} />}
          </Field>
        </div>
        {/* Phones: brand and size get a whole row each, so their longer names are not cut off. */}
        <div className="col-span-2 lg:col-span-1">
          <Field label="Brand">
            {({ id }) => (
              <Select id={id} value={filters.brand ?? ''} onChange={(e) => change({ brand: e.target.value || null })}>
                <option value="">All brands</option>
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="col-span-2 lg:col-span-1">
          <Field label="Size">
            {({ id }) => (
              <Select id={id} value={filters.ton ?? ''} onChange={(e) => change({ ton: (e.target.value || null) as TonBand | null })}>
                <option value="">Any size</option>
                <option value="upto1">Up to 1 ton</option>
                <option value="mid">Over 1 and under 2 ton</option>
                <option value="2plus">2 ton and above</option>
              </Select>
            )}
          </Field>
        </div>
        <Field label="Star rating">
          {({ id }) => (
            <Select id={id} value={filters.stars ?? ''} onChange={(e) => change({ stars: Number(e.target.value) || null })}>
              <option value="">Any</option>
              {[3, 4, 5].map((s) => (
                <option key={s} value={s}>
                  {s} star
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Type">
          {({ id }) => (
            <Select id={id} value={filters.type ?? ''} onChange={(e) => change({ type: (e.target.value || null) as AcModel['type'] | null })}>
              <option value="">Any</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {AC_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </section>

      <div className="mt-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
        <p ref={count} role="status" tabIndex={-1} className="tabular rounded-full font-semibold text-ink">
          {shown.length} {shown.length === 1 ? 'AC' : 'ACs'}
        </p>
        {filtered && (
          <button type="button" onClick={clear} className="min-h-11 rounded-full px-3 font-semibold text-cool hover:underline">
            Clear filters
          </button>
        )}
      </div>

      {shown.length === 0 && (
        <div className="glass mt-3 rounded-3xl p-8 text-center text-ink">
          <p className="text-xl font-extrabold">No AC matches these filters</p>
          <Link href={NEW_AC_CONTACT_HREF} className={cn(buttonStyles({ size: 'md' }), 'mt-4 whitespace-normal')}>
            Ask us about another AC
          </Link>
        </div>
      )}

      {/* Heading for screen readers, so the cards (h3) sit under an h2. */}
      <h2 className="sr-only">AC models</h2>
      <ul ref={list} aria-label="AC models" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((m, i) => (
          <ModelCard key={m.id} model={m} hidden={i >= limit} />
        ))}
      </ul>
      {shown.length > limit && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => {
              focusAt.current = limit;
              setLimit(limit + PAGE_SIZE);
            }}
            className={cn(buttonStyles({ variant: 'glass', size: 'md' }), 'max-[760px]:w-full')}
          >
            Show more
          </button>
        </div>
      )}
    </>
  );
}
