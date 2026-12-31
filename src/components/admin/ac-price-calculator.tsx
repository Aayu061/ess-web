'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import {
  AC_PRICE_MESSAGES as MSG,
  acPrice,
  customerPays,
  customerText,
  linePlusGst,
  lineWithGstInside,
  paiseInput,
  paiseText,
  readPaise,
  readPercent,
  type PriceLine,
} from '@/lib/admin/ac-price';
import { acModelById, acModelFacets, acModelName, acModelSpecs, type AcModel } from '@/lib/ac-models';
import { cn } from '@/lib/cn';

interface Row {
  id: number;
  name: string;
  price: string;
  gst: string;
}

const COLUMNS = ['Line', 'Price', 'GST %', 'Total'] as const;
const cell = 'align-top max-lg:block lg:px-3 lg:py-3';

/** What a column is, only where the rows are stacked (the table header says it on wide screens). */
function CellLabel({ children }: { children: string }) {
  return <span className="mb-1 block text-sm text-muted lg:hidden">{children}</span>;
}

/** A box in the table. Its name says which line it belongs to; the error stands under it. */
function CellInput({ label, value, onChange, error, keys = 'decimal', ...rest }: { label: string; value: string; onChange: (v: string) => void; error?: string; keys?: 'decimal' | 'text'; 'data-line'?: number }) {
  const errorId = useId();
  return (
    <>
      <Input
        {...rest}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        inputMode={keys}
        maxLength={80}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <p id={errorId} className="mt-1 text-sm font-semibold text-heat-text">
          {error}
        </p>
      )}
    </>
  );
}

/** The amount of a line, with a small note about the GST under it. */
function Amount({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <>
      <span className="block font-semibold tabular-nums lg:min-h-12 lg:content-center">{children}</span>
      {note && <span className="block text-sm text-muted tabular-nums">{note}</span>}
    </>
  );
}

const amountError = (text: string) => (text.trim() && readPaise(text) === null ? MSG.amount : undefined);
const percentError = (text: string) => (readPercent(text) === null ? MSG.percent : undefined);

/**
 * The AC price calculator. Everything stays in this page's memory: nothing is stored, sent or put in the address.
 * The text for the customer is made from the customer's lines only. `models`: null when the list could not be loaded.
 */
export function AcPriceCalculator({ models }: { models: readonly AcModel[] | null }) {
  const [modelId, setModelId] = useState('');
  const [vendor, setVendor] = useState('');
  const [add, setAdd] = useState('');
  const [unit, setUnit] = useState<'%' | 'Rs'>('%');
  // The AC price typed by staff; null = the calculated one.
  const [typed, setTyped] = useState<string | null>(null);
  const [acGst, setAcGst] = useState('18');
  const [install, setInstall] = useState({ price: '1500', gst: '18' });
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState<{ text: string; manual?: string } | null>(null);
  const nextId = useRef(1);
  const changes = useRef(0);
  const table = useRef<HTMLTableElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const manualBox = useRef<HTMLTextAreaElement>(null);
  // A new line takes the keyboard to its name box.
  const focusLine = useRef<number | null>(null);
  useEffect(() => {
    if (focusLine.current === null) return;
    table.current?.querySelector<HTMLElement>(`[data-line="${focusLine.current}"]`)?.focus();
    focusLine.current = null;
  }, [rows]);
  useEffect(() => {
    manualBox.current?.focus();
    manualBox.current?.select();
  }, [note]);

  /** Every change takes away "Copied": the copied text is no longer what the page shows. */
  function change(apply: () => void) {
    changes.current++;
    setNote(null);
    apply();
  }

  const model = acModelById(modelId, models ?? []);
  const calculated = acPrice(vendor, add, unit);
  const acText = typed ?? (calculated === null ? '' : paiseInput(calculated));
  const acPaise = typed === null ? calculated : readPaise(typed) || null;
  const acError = typed?.trim() && !acPaise ? MSG.amount : undefined;
  const acPercent = readPercent(acGst);
  const ac = acPaise && acPercent !== null ? lineWithGstInside(model ? acModelName(model) : 'AC', acPaise, acPercent) : null;

  const installPaise = readPaise(install.price);
  const installPercent = readPercent(install.gst);
  // Empty or 0: no installation for this customer.
  const noInstall = !install.price.trim() || installPaise === 0;
  const installLine = installPaise && installPercent !== null ? linePlusGst('Installation', installPaise, installPercent) : null;

  const extra = rows.map((row) => {
    const paise = readPaise(row.price, true);
    const percent = readPercent(row.gst);
    const empty = !row.name.trim() && !row.price.trim();
    return {
      row,
      empty,
      line: !empty && row.name.trim() && paise !== null && percent !== null ? linePlusGst(row.name.trim(), paise, percent) : null,
      nameError: row.price.trim() && !row.name.trim() ? MSG.name : undefined,
      priceError: row.price.trim() && paise === null ? MSG.lineAmount : undefined,
    };
  });

  const complete = ac !== null && (noInstall || installLine !== null) && extra.every((e) => e.empty || e.line);
  const others = [noInstall ? null : installLine, ...extra.map((e) => e.line)].filter((l): l is PriceLine => l !== null);
  const pays = complete ? customerPays([ac, ...others]) : null;
  const belowZero = pays !== null && pays < 0;
  const ready = complete && !belowZero;

  function setRow(id: number, over: Partial<Row>) {
    change(() => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...over } : r))));
  }

  async function copy() {
    if (!ready) return;
    const text = customerText(ac, others);
    const before = changes.current;
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    // Changed while copying: the copied text is already old, so nothing is said about it.
    if (before !== changes.current) return;
    setNote(copied ? { text: MSG.copied } : { text: MSG.copyFailed, manual: text });
  }

  const rowStyles = 'border-line max-lg:mb-3 max-lg:grid max-lg:grid-cols-2 max-lg:gap-3 max-lg:rounded-[24px] max-lg:border max-lg:bg-surface/85 max-lg:p-4 lg:border-t';
  const total = (line: PriceLine | null, included = false) => (
    <td className={cn(cell, 'max-lg:col-span-full')}>
      <CellLabel>Total</CellLabel>
      <Amount note={line && line.gst !== 0 ? `${included ? 'GST in it' : 'GST'} ${paiseText(line.gst)}` : undefined}>{line ? paiseText(line.total) : '–'}</Amount>
    </td>
  );

  return (
    <div className="flex flex-col gap-6 text-ink">
      <div>
        <h1 className="text-[clamp(28px,4vw,40px)] font-bold">Price calculator</h1>
        <p className="mt-2 max-w-3xl text-muted">Work out what a customer pays for a new AC. Nothing is saved.</p>
      </div>

      <section aria-labelledby="calc-ac" className="p-card rounded-[24px] p-4 sm:p-5">
        <h2 id="calc-ac" className="text-xl font-bold">
          1. AC
        </h2>
        <div className="mt-4">
          {models ? (
            <Field label="AC model" hint="Optional. The name goes into the text for the customer.">
              {({ id, describedBy }) => (
                <Select id={id} aria-describedby={describedBy} value={modelId} onChange={(e) => change(() => setModelId(e.target.value))}>
                  <option value="">Not chosen</option>
                  {acModelFacets(models).brands.map((brand) => (
                    <optgroup key={brand} label={brand}>
                      {models
                        .filter((m) => m.brand === brand)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {[m.model, ...acModelSpecs(m)].join(', ')}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </Select>
              )}
            </Field>
          ) : (
            <p className="text-muted">{MSG.noModels}</p>
          )}
        </div>
        <div className="mt-4 grid items-start gap-4 min-[1100px]:grid-cols-[1.2fr_1fr_1fr]">
          <Field label="Vendor's price (GST included)" error={vendor.trim() && !readPaise(vendor) ? MSG.amount : undefined}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                autoComplete="off"
                inputMode="decimal"
                maxLength={20}
                value={vendor}
                onChange={(e) => change(() => (setVendor(e.target.value), setTyped(null)))}
              />
            )}
          </Field>
          <Field label="We add" error={!add.trim() ? undefined : unit === 'Rs' ? amountError(add) : percentError(add)}>
            {({ id, describedBy, invalid }) => (
              <div className="flex gap-2">
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                  autoComplete="off"
                  inputMode="decimal"
                  maxLength={20}
                  value={add}
                  onChange={(e) => change(() => (setAdd(e.target.value), setTyped(null)))}
                />
                <Select
                  aria-label="We add in % or Rs"
                  className="w-24 shrink-0"
                  value={unit}
                  onChange={(e) => change(() => (setUnit(e.target.value === 'Rs' ? 'Rs' : '%'), setTyped(null)))}
                >
                  <option value="%">%</option>
                  <option value="Rs">Rs</option>
                </Select>
              </div>
            )}
          </Field>
          <Field label="AC price (GST included)" hint="Worked out for you. You can type another price." error={acError}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid || undefined}
                autoComplete="off"
                inputMode="decimal"
                maxLength={20}
                value={acText}
                onChange={(e) => change(() => setTyped(e.target.value))}
                // Left empty: the calculated price comes back.
                onBlur={() => typed !== null && !typed.trim() && setTyped(null)}
              />
            )}
          </Field>
        </div>
      </section>

      <section aria-labelledby="calc-customer">
        <h2 id="calc-customer" className="text-xl font-bold">
          2. Price for the customer
        </h2>
        <div className="p-card mt-4 rounded-[24px] max-lg:contents">
          <table ref={table} aria-labelledby="calc-customer" className="w-full text-left max-lg:mt-4 max-lg:block lg:table-fixed">
            <thead className="max-lg:sr-only">
              <tr className="text-sm text-muted">
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className={cn('px-3 py-3 font-semibold', c === 'GST %' && 'lg:w-32', c === 'Line' && 'lg:w-[34%]')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:block">
              <tr className={rowStyles}>
                <td className={cn(cell, 'font-semibold max-lg:col-span-full lg:pt-6')}>
                  AC
                  {model && <span className="block text-sm font-normal break-words text-muted">{acModelName(model)}</span>}
                </td>
                <td className={cell}>
                  <CellLabel>Price</CellLabel>
                  <Amount note="GST included">{acPaise ? paiseText(acPaise) : '–'}</Amount>
                </td>
                <td className={cell}>
                  <CellLabel>GST %</CellLabel>
                  <CellInput label="AC, GST %" value={acGst} error={percentError(acGst)} onChange={(v) => change(() => setAcGst(v))} />
                </td>
                {total(ac, true)}
              </tr>
              <tr className={rowStyles}>
                <td className={cn(cell, 'font-semibold max-lg:col-span-full lg:pt-6')}>Installation</td>
                <td className={cell}>
                  <CellLabel>Price before GST</CellLabel>
                  <CellInput
                    label="Installation, price before GST"
                    value={install.price}
                    error={amountError(install.price)}
                    onChange={(v) => change(() => setInstall((i) => ({ ...i, price: v })))}
                  />
                </td>
                <td className={cell}>
                  <CellLabel>GST %</CellLabel>
                  <CellInput label="Installation, GST %" value={install.gst} error={noInstall ? undefined : percentError(install.gst)} onChange={(v) => change(() => setInstall((i) => ({ ...i, gst: v })))} />
                </td>
                {total(noInstall ? null : installLine)}
              </tr>
              {extra.map(({ row, empty, line, nameError, priceError }, i) => {
                const which = row.name.trim() || `Line ${i + 1}`;
                return (
                  <tr key={row.id} className={rowStyles}>
                    <td className={cn(cell, 'max-lg:col-span-full')}>
                      <CellLabel>Name</CellLabel>
                      <CellInput data-line={row.id} keys="text" label={`Line ${i + 1}, name`} value={row.name} error={nameError} onChange={(name) => setRow(row.id, { name })} />
                      <button
                        type="button"
                        aria-label={`Remove ${which}`}
                        className="inline-flex min-h-11 items-center font-semibold text-cool underline-offset-4 hover:underline"
                        onClick={() => {
                          change(() => setRows((all) => all.filter((r) => r.id !== row.id)));
                          addButton.current?.focus();
                        }}
                      >
                        Remove
                      </button>
                    </td>
                    <td className={cell}>
                      <CellLabel>Price before GST</CellLabel>
                      {/* The number keys of an iPhone have no minus. */}
                      <CellInput keys="text" label={`${which}, price before GST`} value={row.price} error={priceError} onChange={(price) => setRow(row.id, { price })} />
                    </td>
                    <td className={cell}>
                      <CellLabel>GST %</CellLabel>
                      <CellInput label={`${which}, GST %`} value={row.gst} error={empty ? undefined : percentError(row.gst)} onChange={(gst) => setRow(row.id, { gst })} />
                    </td>
                    {total(line)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            ref={addButton}
            variant="glass"
            size="sm"
            onClick={() =>
              change(() => {
                const id = nextId.current++;
                focusLine.current = id;
                setRows((all) => [...all, { id, name: '', price: '', gst: '18' }]);
              })
            }
          >
            Add a line
          </Button>
          <p className="text-sm text-muted">Prices before GST. A minus price, like -500, takes money off.</p>
        </div>
      </section>

      <section aria-label="Total" className="p-card flex flex-col gap-3 rounded-[24px] p-4 sm:p-5">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-lg font-semibold">Customer pays</span>
          <span className="text-4xl font-bold tabular-nums">{pays === null || belowZero ? '–' : paiseText(pays)}</span>
        </p>
        {acPaise && !complete && <p className="text-muted">{MSG.incomplete}</p>}
        {belowZero && (
          <p role="alert" className="font-semibold text-heat-text">
            {MSG.belowZero}
          </p>
        )}
        <div>
          <Button disabled={!ready} onClick={copy}>
            Copy for the customer
          </Button>
        </div>
        <p role="status" className={cn('font-semibold', !note && 'sr-only')}>
          {note?.text}
        </p>
        {note?.manual && <Textarea ref={manualBox} readOnly aria-label="Text for the customer" rows={6} value={note.manual} />}
      </section>
    </div>
  );
}
