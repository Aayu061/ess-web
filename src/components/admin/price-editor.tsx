'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { savePlanPrice, saveServicePrice, type PriceActionState } from '@/app/admin/actions/prices';
import { Field, Input, Select } from '@/components/ui/field';
import { sendToNoAccess, sendToSignInAgain } from '@/lib/admin/access-redirect';
import { PLAN_GST, PRICE_MESSAGES, SERVICE_GST, TIER_FIELDS, parseMoney, priceWithGst, type Fields } from '@/lib/admin/prices';
import type { AdminPlanPrice, AdminPrices, AdminServicePrice } from '@/lib/admin/types';
import { cn } from '@/lib/cn';
import { formatInr } from '@/lib/format';
import { PendingButton } from './pending-button';

type Note = { tone: 'done' | 'problem'; text: string } | null;

const onWebsite = (r: { isPublic: boolean; isActive: boolean }) => r.isPublic && r.isActive;

/** Visible rows first, rows that are not on the website after them (each group keeps PYS's order). */
const visibleFirst = <T extends { isPublic: boolean; isActive: boolean }>(rows: readonly T[]): T[] => [...rows.filter(onWebsite), ...rows.filter((r) => !onWebsite(r))];

function HiddenTag({ row }: { row: { isPublic: boolean; isActive: boolean } }) {
  if (onWebsite(row)) return null;
  return <span className="basis-full text-sm font-semibold text-muted">Not on the website</span>;
}

/** "With GST: ₹1,180" for what is typed now, or a dash when it is not an amount yet. */
function withGstText(typed: string, gst: string): string {
  const base = parseMoney(typed);
  const rate = Number(gst);
  return typeof base === 'number' && Number.isFinite(rate) ? `With GST: ${formatInr(priceWithGst(base, rate))}` : 'With GST: —';
}

const moneyText = (n: number | null) => (n === null ? '' : String(n));

/**
 * One row's saving: one call at a time (a second press while it is saving does nothing), the
 * answer shown as a line under the row. An ended session or missing access leaves the screen.
 */
function useRowSave<Row extends { isPublic: boolean; isActive: boolean }>(onSaved: (row: Row) => void) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const inFlight = useRef(false);
  const [note, setNote] = useState<Note>(null);
  const [fields, setFields] = useState<Fields>({});

  function run(send: () => Promise<PriceActionState<Row>>) {
    if (inFlight.current) return;
    inFlight.current = true;
    startBusy(async () => {
      let state: PriceActionState<Row>;
      try {
        state = await send();
      } catch {
        state = { error: PRICE_MESSAGES.unreachable };
      } finally {
        inFlight.current = false;
      }
      if (state.authError) {
        setNote({ tone: 'problem', text: PRICE_MESSAGES.signIn });
        sendToSignInAgain(router, `${window.location.pathname}${window.location.search}`);
      } else if (state.forbidden) {
        setNote({ tone: 'problem', text: PRICE_MESSAGES.forbidden });
        sendToNoAccess(router);
      } else if (state.ok && state.row) {
        setFields({});
        setNote({ tone: 'done', text: state.row.isPublic && state.row.isActive ? PRICE_MESSAGES.saved : PRICE_MESSAGES.savedHidden });
        onSaved(state.row);
      } else if (state.fields) {
        setFields(state.fields);
        setNote({ tone: 'problem', text: PRICE_MESSAGES.checkFields });
      } else {
        setFields({});
        setNote({ tone: 'problem', text: state.error ?? PRICE_MESSAGES.unreachable });
      }
    });
  }
  return { busy, note, fields, run, clear: () => setNote(null) };
}

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p role={note.tone === 'done' ? 'status' : 'alert'} className={cn('basis-full font-semibold', note.tone === 'done' ? 'text-cool' : 'text-heat-text')}>
      {note.text}
    </p>
  );
}

function GstSelect({ id, describedBy, invalid, value, options, disabled, onChange }: { id: string; describedBy?: string; invalid: boolean; value: string; options: readonly number[]; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <Select id={id} name="gstRatePercent" value={value} disabled={disabled} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)}>
      {options.map((g) => (
        <option key={g} value={String(g)}>
          {g}
        </option>
      ))}
    </Select>
  );
}

function ServiceRow({ service }: { service: AdminServicePrice }) {
  const [current, setCurrent] = useState(service);
  const [name, setName] = useState(service.name);
  const [price, setPrice] = useState(moneyText(service.basePrice));
  const [gst, setGst] = useState(String(service.gstRatePercent));
  const reset = (row: AdminServicePrice) => {
    setCurrent(row);
    setName(row.name);
    setPrice(moneyText(row.basePrice));
    setGst(String(row.gstRatePercent));
  };
  // Follows a fresh row from the server (the page was refreshed after a save).
  const [seen, setSeen] = useState(service.updatedAt);
  if (seen !== service.updatedAt) {
    setSeen(service.updatedAt);
    if (service.updatedAt !== current.updatedAt) reset(service);
  }
  const { busy, note, fields, run, clear } = useRowSave<AdminServicePrice>(reset);
  const quote = current.pricingModel === 'QUOTE_AFTER_DIAGNOSIS';

  function save() {
    run(() => saveServicePrice(current.code, { expectedUpdatedAt: current.updatedAt, pricingModel: current.pricingModel, name, basePrice: quote ? '' : price, gstRatePercent: Number(gst) }));
  }
  const edit = (set: (v: string) => void) => (v: string) => {
    clear();
    set(v);
  };

  return (
    <li className="border-t border-line px-4 py-4 sm:px-5">
      <fieldset className="flex flex-wrap items-start gap-x-4 gap-y-3" disabled={busy}>
        <legend className="mb-2 font-semibold text-ink">{current.name}</legend>
        <HiddenTag row={current} />
        <div className="min-w-56 flex-1 basis-56">
          <Field label="Name" error={fields.name}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} name="name" value={name} maxLength={120} autoComplete="off" aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => edit(setName)(e.target.value)} />
            )}
          </Field>
        </div>
        <div className="min-w-44 flex-1 basis-44">
          {quote ? (
            <p className="pt-9 font-semibold text-ink">Price after inspection</p>
          ) : (
            <Field label="Price before GST (₹)" hint={withGstText(price, gst)} error={fields.basePrice}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} name="basePrice" inputMode="decimal" value={price} autoComplete="off" aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => edit(setPrice)(e.target.value)} />
              )}
            </Field>
          )}
        </div>
        <div className="w-28">
          <Field label="GST %" error={fields.gstRatePercent}>
            {({ id, describedBy, invalid }) => <GstSelect id={id} describedBy={describedBy} invalid={invalid} value={gst} options={SERVICE_GST} disabled={busy} onChange={edit(setGst)} />}
          </Field>
        </div>
        <div className="pt-8">
          <PendingButton type="button" size="sm" pending={busy} pendingLabel="Saving…" onClick={save}>
            Save
          </PendingButton>
        </div>
        <NoteLine note={note} />
      </fieldset>
    </li>
  );
}

function PlanCard({ plan }: { plan: AdminPlanPrice }) {
  const flat = plan.pricingModel === 'FLAT_PER_UNIT';
  const [current, setCurrent] = useState(plan);
  const rateStrings = (p: AdminPlanPrice) => ({
    splitSmall: moneyText(p.rates.splitSmall),
    splitLarge: moneyText(p.rates.splitLarge),
    windowSmall: moneyText(p.rates.windowSmall),
    windowLarge: moneyText(p.rates.windowLarge),
    flat: moneyText(p.rates.flat),
  });
  const [name, setName] = useState(plan.name);
  const [rates, setRates] = useState(rateStrings(plan));
  const [gst, setGst] = useState(String(plan.gstRatePercent));
  const reset = (row: AdminPlanPrice) => {
    setCurrent(row);
    setName(row.name);
    setRates(rateStrings(row));
    setGst(String(row.gstRatePercent));
  };
  const [seen, setSeen] = useState(plan.updatedAt);
  if (seen !== plan.updatedAt) {
    setSeen(plan.updatedAt);
    if (plan.updatedAt !== current.updatedAt) reset(plan);
  }
  const { busy, note, fields, run, clear } = useRowSave<AdminPlanPrice>(reset);

  function save() {
    const sent = flat ? { flat: rates.flat } : { splitSmall: rates.splitSmall, splitLarge: rates.splitLarge, windowSmall: rates.windowSmall, windowLarge: rates.windowLarge };
    run(() => savePlanPrice(current.code, { expectedUpdatedAt: current.updatedAt, pricingModel: current.pricingModel, name, rates: sent, gstRatePercent: Number(gst) }));
  }
  const setRate = (key: keyof typeof rates) => (v: string) => {
    clear();
    setRates((r) => ({ ...r, [key]: v }));
  };

  const rate = (key: keyof typeof rates, label: string) => (
    <div key={key} className="min-w-44 flex-1 basis-44">
      <Field label={label} hint={rates[key].trim() === '' ? 'Not offered' : withGstText(rates[key], gst)} error={fields[`rates.${key}`]}>
        {({ id, describedBy, invalid }) => (
          <Input id={id} name={key} inputMode="decimal" value={rates[key]} autoComplete="off" aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => setRate(key)(e.target.value)} />
        )}
      </Field>
    </div>
  );

  return (
    <li className="p-card rounded-[24px] p-4 text-ink sm:p-5">
      <fieldset className="flex flex-wrap items-start gap-x-4 gap-y-3" disabled={busy}>
        <legend className="mb-2 text-lg font-bold">{current.name}</legend>
        <HiddenTag row={current} />
        <div className="basis-full">
          <Field label="Name" error={fields.name}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                name="name"
                value={name}
                maxLength={150}
                autoComplete="off"
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                onChange={(e) => {
                  clear();
                  setName(e.target.value);
                }}
              />
            )}
          </Field>
        </div>
        {flat ? rate('flat', 'Price per AC') : TIER_FIELDS.map((t) => rate(t.key, t.label))}
        {fields.rates && (
          <p role="alert" className="basis-full text-sm font-semibold text-heat-text">
            {fields.rates}
          </p>
        )}
        <div className="w-28">
          <Field label="GST %" error={fields.gstRatePercent}>
            {({ id, describedBy, invalid }) => (
              <GstSelect
                id={id}
                describedBy={describedBy}
                invalid={invalid}
                value={gst}
                options={PLAN_GST}
                disabled={busy}
                onChange={(v) => {
                  clear();
                  setGst(v);
                }}
              />
            )}
          </Field>
        </div>
        <div className="pt-8">
          <PendingButton type="button" size="sm" pending={busy} pendingLabel="Saving…" onClick={save}>
            Save
          </PendingButton>
        </div>
        <NoteLine note={note} />
      </fieldset>
    </li>
  );
}

const readLine = (base: number | null, gst: number) =>
  base === null ? 'Not offered' : `${formatInr(base)} before GST · ${formatInr(priceWithGst(base, gst))} with GST (${gst}%)`;

/** ESS Staff: the services' prices as plain text (no inputs, no Save). */
function ReadOnlyServices({ services }: { services: readonly AdminServicePrice[] }) {
  if (services.length === 0) return <p className="px-4 pb-4 text-muted sm:px-5">PYS has none yet.</p>;
  return (
    <ol className="flex flex-col">
      {visibleFirst(services).map((s) => (
        <li key={s.code} className="border-t border-line px-4 py-3 sm:px-5">
          <p className="font-semibold">{s.name}</p>
          {!onWebsite(s) && <p className="text-sm font-semibold text-muted">Not on the website</p>}
          <p className="text-muted">{s.pricingModel === 'QUOTE_AFTER_DIAGNOSIS' ? 'Price after inspection' : readLine(s.basePrice, s.gstRatePercent)}</p>
        </li>
      ))}
    </ol>
  );
}

/** ESS Staff: the plans' prices as plain text. */
function ReadOnlyPlans({ plans }: { plans: readonly AdminPlanPrice[] }) {
  if (plans.length === 0) return <p className="text-muted">PYS has none yet.</p>;
  return (
    <ol className="flex flex-col gap-4">
      {visibleFirst(plans).map((p) => (
        <li key={p.code} className="p-card rounded-[24px] p-4 sm:p-5">
          <p className="text-lg font-bold">{p.name}</p>
          {!onWebsite(p) && <p className="text-sm font-semibold text-muted">Not on the website</p>}
          <dl className="mt-2 flex flex-col gap-1">
            {(p.pricingModel === 'FLAT_PER_UNIT' ? [{ key: 'flat' as const, label: 'Price per AC' }] : TIER_FIELDS).map((t) => (
              <div key={t.key} className="flex flex-wrap gap-x-2">
                <dt className="font-semibold">{t.label}:</dt>
                <dd className="text-muted">{readLine(p.rates[t.key], p.gstRatePercent)}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ol>
  );
}

/**
 * The "Prices" screen. ESS Admin edits one row or card at a time (each Save is one call); ESS
 * Staff reads the same prices as plain text.
 */
export function PriceEditor({ prices, canEdit }: { prices: AdminPrices; canEdit: boolean }) {
  if (!canEdit) {
    return (
      <div className="flex flex-col gap-5 text-ink">
        <section aria-labelledby="prices-services" className="p-card rounded-[24px]">
          <h2 id="prices-services" className="px-4 pt-4 pb-2 text-xl font-bold sm:px-5">
            Services
          </h2>
          <ReadOnlyServices services={prices.services} />
        </section>
        <section aria-labelledby="prices-amc" className="flex flex-col gap-3">
          <h2 id="prices-amc" className="text-xl font-bold">
            AMC plans
          </h2>
          <ReadOnlyPlans plans={prices.amcPlans} />
        </section>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5 text-ink">
      <section aria-labelledby="prices-services" className="p-card rounded-[24px]">
        <h2 id="prices-services" className="px-4 pt-4 pb-2 text-xl font-bold sm:px-5">
          Services
        </h2>
        {prices.services.length === 0 ? (
          <p className="px-4 pb-4 text-muted sm:px-5">PYS has none yet.</p>
        ) : (
          <ol className="flex flex-col">
            {visibleFirst(prices.services).map((s) => (
              <ServiceRow key={s.code} service={s} />
            ))}
          </ol>
        )}
      </section>
      <section aria-labelledby="prices-amc" className="flex flex-col gap-3">
        <h2 id="prices-amc" className="text-xl font-bold">
          AMC plans
        </h2>
        {prices.amcPlans.length === 0 ? (
          <p className="text-muted">PYS has none yet.</p>
        ) : (
          <ol className="flex flex-col gap-4">
            {visibleFirst(prices.amcPlans).map((p) => (
              <PlanCard key={p.code} plan={p} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
