'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { saveAcModel, setAcModelHidden, type AcActionState } from '@/app/admin/actions/ac-models';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { AC_TYPES, AC_TYPE_LABELS, acModelFacets, bareAcText, type AcModel } from '@/lib/ac-models';
import { AC_ADMIN_MESSAGES as MSG, checkAcModel, toAcValues, type AcModelValues } from '@/lib/admin/ac-models';
import { sendToNoAccess, sendToSignInAgain } from '@/lib/admin/access-redirect';
import { cn } from '@/lib/cn';
import { PendingButton } from './pending-button';
import { PhotoPicker, usePhotoList } from './photo-picker';

const NEW_BRAND = '+new';
const EMPTY: AcModelValues = { brand: '', model: '', ton: '', stars: '', type: 'split', inverter: true, photo: '' };

/** "Voltas SAC-1, 1.5 ton, 3 star": says which row a button is for. */
const nameOf = (m: AcModel) => [`${m.brand} ${m.model}`, `${m.ton} ton`, ...(m.stars === null ? [] : [`${m.stars} star`])].join(', ');

/** The form is for a new model (null) or for this row as it was when the form was opened. */
interface Open {
  before: AcModel | null;
  key: number;
}

function ModelForm({
  before,
  brands,
  busy,
  state,
  onSave,
  onCancel,
}: {
  before: AcModel | null;
  brands: string[];
  busy: boolean;
  state: AcActionState;
  onSave: (values: AcModelValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<AcModelValues>(before ? toAcValues(before) : EMPTY);
  const [typing, setTyping] = useState(brands.length === 0);
  const [local, setLocal] = useState<AcActionState['fields']>({});
  const { photos, uploaded, failed, addUploaded } = usePhotoList();
  const heading = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const fields = { ...state.fields, ...local };
  const set = (over: Partial<AcModelValues>) => {
    setValues((v) => ({ ...v, ...over }));
    setLocal({});
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const checked = checkAcModel(values);
    if (!checked.ok) {
      setLocal(checked.fields);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    onSave(values);
  }

  const problem = state.error ?? (Object.keys(fields).length ? MSG.checkFields : null);
  const aria = (ids: { describedBy: string | undefined; invalid: boolean }) => ({ 'aria-describedby': ids.describedBy, 'aria-invalid': ids.invalid || undefined });

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-labelledby="ac-form-heading" className="p-card rounded-[24px] p-4 sm:p-5">
      <h2 id="ac-form-heading" ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
        {before ? 'Edit model' : 'Add a model'}
      </h2>
      <fieldset disabled={busy} className="mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col gap-4">
          {brands.length > 0 && (
            <Field label="Brand" required error={typing ? undefined : fields.brand}>
              {(ids) => (
                <Select
                  id={ids.id}
                  {...aria(ids)}
                  value={typing ? NEW_BRAND : values.brand}
                  onChange={(e) => {
                    const other = e.target.value === NEW_BRAND;
                    setTyping(other);
                    set({ brand: other ? '' : e.target.value });
                  }}
                >
                  <option value="">Choose a brand</option>
                  {brands.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value={NEW_BRAND}>Another brand (type it)</option>
                </Select>
              )}
            </Field>
          )}
          {typing && (
            <Field label="New brand" required error={fields.brand}>
              {(ids) => <Input id={ids.id} {...aria(ids)} autoComplete="off" value={values.brand} onChange={(e) => set({ brand: e.target.value })} />}
            </Field>
          )}
        </div>
        <Field label="Model number" required error={fields.model}>
          {(ids) => <Input id={ids.id} {...aria(ids)} autoComplete="off" value={values.model} onChange={(e) => set({ model: e.target.value })} />}
        </Field>
        <Field label="Ton" required error={fields.ton}>
          {(ids) => <Input id={ids.id} {...aria(ids)} autoComplete="off" inputMode="decimal" value={values.ton} onChange={(e) => set({ ton: e.target.value })} />}
        </Field>
        <Field label="Stars" error={fields.stars}>
          {(ids) => (
            <Select id={ids.id} {...aria(ids)} value={values.stars} onChange={(e) => set({ stars: e.target.value })}>
              <option value="">Not rated</option>
              {[1, 2, 3, 4, 5].map((s) => (
                <option key={s} value={s}>
                  {s} star
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Type" error={fields.type}>
          {(ids) => (
            <Select id={ids.id} {...aria(ids)} value={values.type} onChange={(e) => set({ type: e.target.value })}>
              {AC_TYPES.map((t) => (
                <option key={t} value={t}>
                  {AC_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Inverter">
          {(ids) => (
            <Select id={ids.id} {...aria(ids)} value={values.inverter ? 'yes' : 'no'} onChange={(e) => set({ inverter: e.target.value === 'yes' })}>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          )}
        </Field>
        {/* No Delete here: a photo is deleted from the product form, which refuses one that a model uses. */}
        <div className="sm:col-span-2 lg:col-span-3">
          <PhotoPicker
            photos={photos}
            uploaded={uploaded}
            onUploaded={addUploaded}
            failed={failed}
            siteFiles={false}
            savedAs="model"
            emptyLabel="Drawing (no photo)"
            hint="Upload a JPEG, PNG or WebP photo up to 5 MB, or choose one uploaded earlier. Use only photos you may publish."
            value={values.photo}
            onChange={(photo) => set({ photo })}
            error={fields.photo}
          />
        </div>
      </fieldset>
      {problem && (
        <p role="alert" className="mt-4 font-semibold text-heat-text">
          {problem}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <PendingButton size="sm" pending={busy} pendingLabel="Saving…">
          Save
        </PendingButton>
        <Button variant="glass" size="sm" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Small label in front of a value, only where the rows are stacked (the table header says it on wide screens). */
function CellLabel({ children }: { children: string }) {
  return <span className="text-sm text-muted xl:hidden">{children}</span>;
}

const COLUMNS = ['Brand', 'Model', 'Ton', 'Stars', 'Type', 'Inverter', 'On website'] as const;
const cell = 'align-middle max-xl:flex max-xl:flex-col max-xl:py-1 xl:px-3 xl:py-3';

/**
 * The "AC models" screen. One change at a time: every button waits while one is being saved, so a second change can
 * never start from the list as it was before the first.
 */
export function AcModelEditor({ models, canEdit }: { models: readonly AcModel[]; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(models);
  // Follows the list from the server (the page is refreshed after a save).
  const [seen, setSeen] = useState(models);
  if (seen !== models) {
    setSeen(models);
    setRows(models);
  }
  const [q, setQ] = useState('');
  const [brand, setBrand] = useState('');
  const [form, setForm] = useState<Open | null>(null);
  const [formState, setFormState] = useState<AcActionState>({});
  const [done, setDone] = useState<{ text: string; problem?: true } | null>(null);
  const [rowNote, setRowNote] = useState<{ id: string; text: string; problem: boolean } | null>(null);
  const [busy, startBusy] = useTransition();
  const inFlight = useRef(false);
  const opened = useRef(0);
  const notice = useRef<HTMLParagraphElement>(null);
  // The button that opened the form or changed a row: the keyboard goes back to it afterwards.
  const pressed = useRef<HTMLElement | null>(null);
  const backAfterSave = useRef(false);
  useEffect(() => {
    if (busy || !backAfterSave.current) return;
    backAfterSave.current = false;
    // A button that is switched off loses the focus. Not when the person has moved on to something else.
    if (document.activeElement === document.body) pressed.current?.focus();
  }, [busy]);

  const { brands } = acModelFacets(rows);
  const wanted = bareAcText(q);
  const shown = rows.filter((m) => (!brand || m.brand === brand) && bareAcText(m.model).includes(wanted));

  /** One call at a time. An ended session or missing access leaves the screen. */
  function run(send: () => Promise<AcActionState>, answered: (state: AcActionState) => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setDone(null);
    setRowNote(null);
    startBusy(async () => {
      let state: AcActionState;
      try {
        state = await send();
      } catch {
        state = { error: MSG.notSaved };
      } finally {
        inFlight.current = false;
      }
      if (state.authError) {
        state = { error: MSG.signIn };
        sendToSignInAgain(router, '/admin/ac-models');
      } else if (state.forbidden) {
        state = { error: MSG.forbidden };
        sendToNoAccess(router);
      }
      if (state.models) setRows(state.models);
      answered(state);
    });
  }

  function openForm(before: AcModel | null, button: HTMLElement) {
    pressed.current = button;
    setDone(null);
    setRowNote(null);
    setFormState({});
    setForm({ before, key: ++opened.current });
  }

  function cancel() {
    setForm(null);
    requestAnimationFrame(() => pressed.current?.focus());
  }

  function save(values: AcModelValues) {
    const before = form?.before ?? null;
    setFormState({});
    run(
      () => saveAcModel(before ? { id: before.id, before, values } : { values }),
      (state) => {
        if (state.ok) {
          setForm(null);
          setDone({ text: state.models?.find((m) => m.id === before?.id)?.hidden ? MSG.savedHidden : MSG.saved });
          requestAnimationFrame(() => notice.current?.focus());
          return;
        }
        setFormState(state);
        // Changed by someone else: the form starts again from the row as it is now.
        if (state.current) setForm({ before: state.current, key: ++opened.current });
      },
    );
  }

  function toggle(m: AcModel, button: HTMLElement) {
    pressed.current = button;
    backAfterSave.current = true;
    run(
      () => setAcModelHidden(m.id, !m.hidden),
      (state) => {
        // The row is gone, and with it the place for a message beside it.
        if (state.models && !state.models.some((row) => row.id === m.id)) return setDone({ text: state.error ?? MSG.gone, problem: true });
        setRowNote({ id: m.id, problem: !state.ok, text: state.ok ? (m.hidden ? MSG.saved : MSG.savedHidden) : (state.error ?? MSG.notSaved) });
      },
    );
  }

  return (
    <div className="flex flex-col gap-4 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(28px,4vw,40px)] font-bold">AC models ({rows.length})</h1>
        {canEdit && (
          <Button size="sm" disabled={busy} onClick={(e) => openForm(null, e.currentTarget)}>
            Add a model
          </Button>
        )}
      </div>
      <p className="max-w-3xl text-muted">
        The AC models on the website&apos;s New ACs page.{canEdit ? ' A change shows there at once.' : ' Only an ESS Admin can change them.'}
      </p>
      <p ref={notice} role="status" tabIndex={-1} className={cn('p-say font-semibold text-cool outline-none focus-visible:ring-3 focus-visible:ring-cool', (!done || done.problem) && 'sr-only')}>
        {done?.problem ? null : done?.text}
      </p>
      {done?.problem && (
        <p role="alert" className="p-say font-semibold text-heat-text">
          {done.text}
        </p>
      )}
      {form && <ModelForm key={form.key} before={form.before} brands={brands} busy={busy} state={formState} onSave={save} onCancel={cancel} />}

      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <Field label="Search by model number">{({ id }) => <Input id={id} type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
        <Field label="Brand">
          {({ id }) => (
            <Select id={id} value={brand} onChange={(e) => setBrand(e.target.value)}>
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
      {shown.length !== rows.length && <p className="text-muted">{`Showing ${shown.length} of ${rows.length}`}</p>}

      {shown.length === 0 ? (
        <p className="p-card rounded-[24px] p-5 font-semibold">No model matches.</p>
      ) : (
        <div className="p-card rounded-[24px] max-xl:contents">
          <table className="w-full text-left max-xl:block">
            <thead className="max-xl:sr-only">
              <tr className="text-sm text-muted">
                {[...COLUMNS, ...(canEdit ? ['Change'] : [])].map((c) => (
                  <th key={c} scope="col" className="px-3 py-3 font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-xl:block">
              {shown.map((m) => (
                <tr
                  key={m.id}
                  className="border-line max-xl:mb-3 max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-3 max-xl:rounded-[24px] max-xl:border max-xl:bg-surface/85 max-xl:p-4 sm:max-xl:grid-cols-4 xl:border-t"
                >
                  {[
                    m.brand,
                    m.model,
                    String(m.ton),
                    m.stars === null ? 'Not rated' : String(m.stars),
                    AC_TYPE_LABELS[m.type],
                    m.inverter ? 'Yes' : 'No',
                    m.hidden ? 'Hidden' : 'Yes',
                  ].map((value, i) => (
                    <td key={COLUMNS[i]} className={cn(cell, 'break-words [overflow-wrap:anywhere]', i < 2 && 'font-semibold')}>
                      <CellLabel>{COLUMNS[i]}</CellLabel>
                      {value}
                    </td>
                  ))}
                  {canEdit && (
                    <td className={cn(cell, 'max-xl:col-span-full max-xl:pt-3')}>
                      <div className="flex flex-wrap gap-2 xl:flex-nowrap">
                        <Button variant="glass" size="sm" disabled={busy} aria-label={`Edit ${nameOf(m)}`} onClick={(e) => openForm(m, e.currentTarget)}>
                          Edit
                        </Button>
                        <Button variant="glass" size="sm" disabled={busy} aria-label={`${m.hidden ? 'Show' : 'Hide'} ${nameOf(m)}`} onClick={(e) => toggle(m, e.currentTarget)}>
                          {m.hidden ? 'Show' : 'Hide'}
                        </Button>
                      </div>
                      {rowNote?.id === m.id && (
                        <p role={rowNote.problem ? 'alert' : 'status'} className={cn('mt-1 text-sm font-semibold', rowNote.problem ? 'text-heat-text' : 'text-cool')}>
                          {rowNote.text}
                        </p>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
