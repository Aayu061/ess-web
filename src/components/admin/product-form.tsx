'use client';

import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { unstable_rethrow, useRouter } from 'next/navigation';
import {
  createChangeDraftAction,
  createListingAction,
  saveDraftAction,
  withdrawListingAction,
  type ListingActionState,
} from '@/app/admin/actions/listings';
import { ProductCard } from '@/components/shop/product-card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { LISTING_MESSAGES, draftFormValues, listingFormValues, submitMissing, type RevisionView, type SellerOption } from '@/lib/admin/listings';
import {
  CATEGORY_OPTIONS,
  EMPTY_PRODUCT_FORM,
  MAX_FEATURES,
  PRODUCT_MESSAGES,
  TEXT_LIMITS,
  previewProduct,
  toProductInput,
  type ProductField,
  type ProductFieldErrors,
  type ProductFormValues,
} from '@/lib/admin/product-form';
import type { AdminProduct } from '@/lib/admin/types';
import { isUploadedPhoto } from '@/lib/product-photo';
import { PendingButton } from './pending-button';
import { PhotoPicker } from './photo-picker';
import { sendToNoAccess, sendToSignInAgain } from '@/lib/admin/access-redirect';
import { Alert } from './alert';

type Props =
  | { mode: 'create'; sellers: readonly SellerOption[]; product?: undefined; revision?: undefined; added?: undefined }
  | { mode: 'change'; product: AdminProduct; sellers?: undefined; revision?: undefined; added?: undefined }
  | { mode: 'draft'; revision: RevisionView; added?: boolean; sellers?: undefined; product?: undefined };

/** Fields in the order they appear, so the first one with a problem gets the focus. */
const FIELD_ORDER: readonly ProductField[] = [
  'name',
  'brand',
  'modelNumber',
  'category',
  'tonnage',
  'starRating',
  'price',
  'mrp',
  'description',
  'keyFeatures',
  'warranty',
  'coolingCapacity',
  'powerConsumption',
  'refrigerant',
  'noiseLevel',
  'dimensions',
  'countryOfOrigin',
  'manufacturerName',
  'manufacturerAddress',
  'consumerCare',
  'photo',
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="p-card min-w-0 rounded-[24px] p-4 text-ink sm:p-5">
      <legend className="sr-only">{title}</legend>
      <h2 aria-hidden="true" className="text-lg font-bold">
        {title}
      </h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/** What the form starts from, and what a change draft is compared with (the live product). */
function startOf(props: Props): { start: ProductFormValues; base: ProductFormValues | null; source: unknown } {
  if (props.mode === 'create') return { start: EMPTY_PRODUCT_FORM, base: null, source: null };
  if (props.mode === 'change') {
    const live = listingFormValues(props.product as unknown as Record<string, unknown>);
    return { start: live, base: live, source: props.product };
  }
  const rev = props.revision;
  return { start: draftFormValues(rev), base: rev.kind === 'CHANGE' && rev.live ? listingFormValues(rev.live as Record<string, unknown>) : null, source: rev };
}

/**
 * A listing's details, saved as a DRAFT: nothing goes live until an ESS Admin approves it. New
 * listing (with a seller picker), a change to a live product (the draft keeps only what differs from
 * the live details), or an open draft (save, or save and send for review). Everything typed is
 * checked the way PYS checks it before it is sent, and again by the server action. Stock, take-down
 * and display order are not here: they change at once, from the product list. The card on the right
 * (below on phones) is the shop's own product card, showing what is typed right now.
 */
export function ProductForm(props: Props) {
  const { mode } = props;
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const initial = startOf(props);
  // `loaded`: the details the form started from (PYS's, or what was last saved from here).
  const [loaded, setLoaded] = useState<ProductFormValues>(initial.start);
  const [values, setValues] = useState<ProductFormValues>(loaded);
  const [checked, setChecked] = useState<ProductFieldErrors | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reloadable, setReloadable] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(props.mode === 'draft' && props.added ? LISTING_MESSAGES.saved : null);
  const [sellerId, setSellerId] = useState('');
  const [sellerError, setSellerError] = useState<string | null>(null);
  // The value PYS wants back when a draft is saved; moves on after each save.
  const stampRef = useRef(props.mode === 'draft' ? props.revision.updatedAt : '');

  // Follows fresh details from the server (after a save, or when Next shows this kept page again
  // after the listing changed elsewhere). Changes typed and not saved are replaced too, and the
  // person is told, so a later save cannot undo the other change.
  const incoming = JSON.stringify(initial.source);
  const [seen, setSeen] = useState(incoming);
  if (seen !== incoming) {
    setSeen(incoming);
    const typed = JSON.stringify(values) !== JSON.stringify(loaded);
    setLoaded(initial.start);
    setValues(initial.start);
    setChecked(null);
    if (props.mode === 'draft') stampRef.current = props.revision.updatedAt;
    if (typed) {
      setMessage(null);
      setNotice(PRODUCT_MESSAGES.changedElsewhere);
    }
  }
  // A second submit while one is on its way is ignored: the buttons are disabled once React has
  // re-rendered, and this ref covers a click that lands before that.
  const inFlight = useRef(false);

  type Sent = { fd: FormData; sent: ProductFormValues; thenSubmit: boolean };
  const [state, dispatch, pending] = useActionState(async (_prev: ListingActionState, { fd, sent, thenSubmit }: Sent): Promise<ListingActionState> => {
    let result: ListingActionState;
    try {
      if (props.mode === 'create') result = await createListingAction(sellerId, fd);
      else if (props.mode === 'change') result = await createChangeDraftAction(props.product.id, fd, initial.base);
      else result = await saveDraftAction(props.revision.id, stampRef.current, props.revision.kind, fd, initial.base, thenSubmit);
    } catch (err) {
      // Saving a new draft ends with a redirect to it: let Next carry it out.
      unstable_rethrow(err);
      result = { error: LISTING_MESSAGES.unreachable };
    } finally {
      inFlight.current = false;
    }
    if (result.revision) stampRef.current = result.revision.updatedAt;
    if (result.authError) {
      setMessage(LISTING_MESSAGES.signIn);
      sendToSignInAgain(router, `${window.location.pathname}${window.location.search}`);
    } else if (result.forbidden) {
      setMessage(LISTING_MESSAGES.forbidden);
      sendToNoAccess(router);
    } else if (result.ok) {
      setMessage(null);
      setReloadable(false);
      setNotice(thenSubmit ? LISTING_MESSAGES.submitted : LISTING_MESSAGES.saved);
      // PYS now has what was sent: the fresh details that follow are not "changed elsewhere".
      setLoaded(sent);
      router.refresh();
    } else {
      // A draft that was saved but refused for review is saved all the same.
      if (result.revision) setLoaded(sent);
      setMessage(result.error ?? result.problems?.join(' ') ?? (result.fields ? LISTING_MESSAGES.checkFields : null));
      setReloadable(Boolean(result.conflict || result.notFound));
      if (result.notFound) router.refresh();
    }
    return result;
  }, {});

  const errors: ProductFieldErrors = checked ?? state.fields ?? {};

  // After PYS refuses a field, move to the first one with a message.
  useEffect(() => {
    if (state.fields) focusFirst(state.fields);
  }, [state]);

  function focusFirst(fields: ProductFieldErrors) {
    const first = FIELD_ORDER.find((f) => fields[f]);
    // The photo's own field is hidden: its upload button takes the focus.
    const el = first === 'photo' ? formRef.current?.querySelector('[data-photo-file]') : first ? formRef.current?.elements.namedItem(first) : null;
    if (el instanceof HTMLElement) el.focus();
  }

  function send(thenSubmit: boolean) {
    if (pending || uploading || inFlight.current || !formRef.current) return;
    const fd = new FormData(formRef.current);
    if (mode === 'create' && !sellerId) {
      setSellerError(LISTING_MESSAGES.chooseSeller);
      setMessage(LISTING_MESSAGES.checkFields);
      return;
    }
    setSellerError(null);
    const result = toProductInput(fd, 'update');
    // Sending for review also needs the MRP, star rating and legal details (saving a draft never does).
    const missing: ProductFieldErrors = thenSubmit ? submitMissing(values) : {};
    if (!result.ok) {
      const fields = { ...result.fields, ...missing };
      setChecked(fields);
      setMessage(PRODUCT_MESSAGES.checkFields);
      setNotice(null);
      focusFirst(fields);
      return;
    }
    // A draft may lack a photo, but PYS only lets an uploaded photo go for review: say so before asking.
    if (thenSubmit && (Object.keys(missing).length > 0 || !isUploadedPhoto(values.photo))) {
      const fields: ProductFieldErrors = { ...missing, ...(isUploadedPhoto(values.photo) ? {} : { photo: LISTING_MESSAGES.photoForReview }) };
      setChecked(fields);
      setMessage(LISTING_MESSAGES.checkFields);
      setNotice(null);
      focusFirst(fields);
      return;
    }
    setChecked(null);
    setMessage(null);
    setReloadable(false);
    setNotice(null);
    inFlight.current = true;
    startTransition(() => dispatch({ fd, sent: values, thenSubmit }));
  }

  const [withdrawing, setWithdrawing] = useState(false);
  async function withdraw() {
    if (props.mode !== 'draft' || withdrawing || pending) return;
    setWithdrawing(true);
    setMessage(null);
    let result: ListingActionState;
    try {
      result = await withdrawListingAction(props.revision.id);
    } catch {
      result = { error: LISTING_MESSAGES.unreachable };
    }
    setWithdrawing(false);
    if (result.authError) sendToSignInAgain(router, `${window.location.pathname}${window.location.search}`);
    else if (result.forbidden) sendToNoAccess(router);
    else if (result.ok) router.refresh();
    else {
      setMessage(result.error ?? LISTING_MESSAGES.notSaved);
      setReloadable(Boolean(result.conflict || result.notFound));
    }
  }

  const set = (key: ProductField) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  function text(
    key: Exclude<ProductField, 'shown' | 'photo' | 'category'>,
    label: string,
    opts: { hint?: string; required?: boolean; maxLength?: number; inputMode?: 'decimal' | 'numeric'; tabular?: boolean } = {},
  ) {
    return (
      <Field label={label} hint={opts.hint} error={errors[key]} required={opts.required}>
        {({ id, describedBy, invalid }) => (
          <Input
            id={id}
            name={key}
            value={values[key]}
            onChange={set(key)}
            maxLength={opts.maxLength}
            inputMode={opts.inputMode}
            autoComplete="off"
            className={opts.tabular ? 'tabular-nums' : undefined}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          />
        )}
      </Field>
    );
  }

  const categories = CATEGORY_OPTIONS.some((c) => c.value === values.category)
    ? CATEGORY_OPTIONS
    : [...CATEGORY_OPTIONS, { value: values.category, label: values.category }];
  const busy = pending || withdrawing;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
      <form ref={formRef} method="post" onSubmit={(e) => { e.preventDefault(); send(false); }} noValidate className="flex min-w-0 flex-col gap-5">
        {notice && (
          <p role="status" className="p-say font-semibold text-cool">
            {notice}
          </p>
        )}
        <p role="note" className="rounded-2xl border border-line bg-surface/85 px-4 py-3 text-sm text-ink">
          Your changes are saved as a draft. Nothing goes on the website until an ESS Admin approves it.
        </p>

        {mode === 'create' && (
          <Section title="Vendor">
            <div className="sm:col-span-2">
              <Field label="Vendor" hint="Whose product this is. Only active vendors and vendors waiting for review are listed." error={sellerError ?? undefined} required>
                {({ id, describedBy, invalid }) => (
                  <Select id={id} name="sellerId" value={sellerId} onChange={(e) => setSellerId(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid || undefined}>
                    <option value="">Choose a vendor…</option>
                    {props.sellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code}{s.status === 'PENDING_REVIEW' ? ', waiting for review' : ''})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          </Section>
        )}

        <Section title="The AC">
          <div className="sm:col-span-2">{text('name', 'Name', { required: true, maxLength: 200, hint: 'As customers see it, e.g. Daikin 1.5 Ton 5 Star Inverter Split AC.' })}</div>
          {text('brand', 'Brand', { maxLength: TEXT_LIMITS.brand })}
          {text('modelNumber', 'Model number', { maxLength: TEXT_LIMITS.modelNumber })}
          <Field label="Category" error={errors.category}>
            {({ id, describedBy, invalid }) => (
              <Select id={id} name="category" value={values.category} onChange={set('category')} aria-describedby={describedBy} aria-invalid={invalid || undefined}>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {text('tonnage', 'Tonnage', { maxLength: TEXT_LIMITS.tonnage, hint: 'e.g. 1.5 TR' })}
          {text('starRating', 'Star rating', { maxLength: TEXT_LIMITS.starRating, hint: 'Needed to send for review. e.g. 3 Star' })}
        </Section>

        <Section title="Price">
          {text('price', 'Price (incl. GST)', {
            inputMode: 'decimal',
            tabular: true,
            hint: 'For one AC, GST included, e.g. 45,990. Leave empty for "Price on request".',
          })}
          {text('mrp', 'MRP', { inputMode: 'decimal', tabular: true, hint: 'Needed to send for review. The price cannot be more than the MRP.' })}
        </Section>

        <Section title="Description">
          <p role="note" className="rounded-2xl border border-line bg-surface/85 px-4 py-3 text-sm text-ink sm:col-span-2">
            Everything here is shown on the website. Only write what is true about this AC: don&apos;t promise arrival times, don&apos;t call it
            &ldquo;genuine&rdquo; or &ldquo;OEM&rdquo;, don&apos;t mention &ldquo;certified&rdquo; or &ldquo;verified&rdquo; technicians, and don&apos;t add
            reviews.
          </p>
          <div className="sm:col-span-2">
            <Field label="Description" error={errors.description}>
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  name="description"
                  rows={4}
                  maxLength={TEXT_LIMITS.description}
                  value={values.description}
                  onChange={set('description')}
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                />
              )}
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Key features" hint={`One per line, up to ${MAX_FEATURES}.`} error={errors.keyFeatures}>
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  name="keyFeatures"
                  rows={5}
                  value={values.keyFeatures}
                  onChange={set('keyFeatures')}
                  aria-describedby={describedBy}
                  aria-invalid={invalid || undefined}
                />
              )}
            </Field>
          </div>
        </Section>

        <Section title="Details">
          <div className="sm:col-span-2">{text('warranty', 'Warranty', { maxLength: TEXT_LIMITS.warranty })}</div>
          {text('coolingCapacity', 'Cooling capacity', { maxLength: TEXT_LIMITS.coolingCapacity })}
          {text('powerConsumption', 'Power use', { maxLength: TEXT_LIMITS.powerConsumption })}
          {text('refrigerant', 'Refrigerant', { maxLength: TEXT_LIMITS.refrigerant })}
          {text('noiseLevel', 'Noise', { maxLength: TEXT_LIMITS.noiseLevel })}
          {text('dimensions', 'Size', { maxLength: TEXT_LIMITS.dimensions })}
          {text('countryOfOrigin', 'Country of origin', { maxLength: TEXT_LIMITS.countryOfOrigin })}
          <div className="sm:col-span-2">
            {text('manufacturerName', 'Manufacturer or importer', { maxLength: TEXT_LIMITS.manufacturerName, hint: 'Needed to send for review. Shown on the product page.' })}
          </div>
          <div className="sm:col-span-2">
            {text('manufacturerAddress', 'Manufacturer or importer address', { maxLength: TEXT_LIMITS.manufacturerAddress, hint: 'Needed to send for review. Shown on the product page.' })}
          </div>
          <div className="sm:col-span-2">
            {text('consumerCare', 'Consumer care (phone or email)', { maxLength: TEXT_LIMITS.consumerCare, hint: 'Needed to send for review. Where a buyer can get help.' })}
          </div>
        </Section>

        <div className="p-card rounded-[24px] p-4 text-ink sm:p-5">
          <PhotoPicker drawing={values.name || undefined} value={values.photo} onChange={(photo) => setValues((v) => ({ ...v, photo }))} onUploading={setUploading} error={errors.photo} />
        </div>

        <div className="p-card flex flex-col gap-4 rounded-[24px] p-4 text-ink sm:p-5">
          {message && (
            <div className="flex flex-wrap items-center gap-3">
              <Alert>{message}</Alert>
              {reloadable && (
                <Button type="button" variant="glass" size="sm" onClick={() => router.refresh()}>
                  Reload
                </Button>
              )}
            </div>
          )}
          {state.problems && state.problems.length > 1 && (
            <ul className="list-disc pl-6 text-sm font-semibold text-heat-text">
              {state.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <PendingButton pending={pending} pendingLabel="Saving…" disabled={withdrawing || uploading}>
              Save draft
            </PendingButton>
            {mode === 'draft' && (
              <>
                <Button type="button" variant="glass" disabled={busy || uploading} onClick={() => send(true)}>
                  Save and send for review
                </Button>
                <Button type="button" variant="glass" disabled={busy} onClick={withdraw}>
                  Withdraw
                </Button>
              </>
            )}
          </div>
        </div>
      </form>

      <section aria-label="Preview" className="flex flex-col gap-3 lg:sticky lg:top-6">
        <h2 className="text-lg font-bold text-ink">Preview</h2>
        <p className="text-sm text-muted">How this AC looks in the shop.</p>
        {/* The shop's own card, as it is; not clickable here. */}
        <div inert>
          <ProductCard product={previewProduct(values, props.mode === 'change' ? props.product : null, props.revision?.live?.stock)} />
        </div>
      </section>
    </div>
  );
}
