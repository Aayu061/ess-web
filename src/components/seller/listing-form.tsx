'use client';

import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { unstable_rethrow, useRouter } from 'next/navigation';
import {
  createSellerChangeAction,
  createSellerListingAction,
  saveSellerDraftAction,
  sellerPhotoUploadLinkAction,
  withdrawSellerListingAction,
  type SellerListingState,
} from '@/app/seller/actions/listings';
import { Alert } from '@/components/admin/alert';
import { PendingButton } from '@/components/admin/pending-button';
import { PhotoPicker } from '@/components/admin/photo-picker';
import { ProductCard } from '@/components/shop/product-card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { LISTING_MESSAGES, draftFormValues, listingFormValues, submitMissing, type ListingPayload, type LiveListing } from '@/lib/admin/listings';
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
import { isSellerPhoto, isUploadedPhoto } from '@/lib/product-photo';
import { SELLER_LOGIN_PATH, SELLER_PASSWORD_STEP } from '@/lib/seller/gate';
import { SELLER_LISTING_TEXT, type SellerRevision } from '@/lib/seller/listings';
import { WithdrawDialog } from './withdraw-dialog';

/**
 * The seller's listing form (S14 R2.2): a copy of the admin product form (components/admin/product-form.tsx), not a
 * prop on it. The admin form calls the admin actions, the admin photo list and the admin sign-in redirects directly,
 * and has the seller picker; switching all four by props would thread seller code through a live admin screen. The
 * shared parts (fields, checks, the payload and the preview card) come from the same lib files, so both forms check
 * the same way. There is no display order, no seller picker and no approve or reject here.
 */

/** `sellerCode`: the session seller's code (a photo for review must be in its folder); `sellerName`: for the preview card. */
/** `reuse`: the details of a finished listing to start a new draft from (S14 R2.2b); that listing itself is never changed. */
type Common = { sellerCode: string; sellerName?: string; reuse?: ListingPayload };
type Props = Common &
  (
    | { mode: 'create'; productId?: undefined; live?: undefined; revision?: undefined; added?: undefined }
    | { mode: 'change'; productId: string; live: LiveListing; revision?: undefined; added?: undefined }
    | { mode: 'draft'; revision: SellerRevision; added?: boolean; productId?: undefined; live?: undefined }
  );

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
      {/* Two columns by the room the card has, not by the screen: the menu takes part of it. */}
      <div className="@container mt-4">
        <div className="grid gap-4 @lg:grid-cols-2">{children}</div>
      </div>
    </fieldset>
  );
}

/** What the form starts from, and what a change is compared with (the live listing). */
function startOf(props: Props): { start: ProductFormValues; base: ProductFormValues | null; source: unknown } {
  const reuse = props.reuse as Record<string, unknown> | undefined;
  if (props.mode === 'create') return { start: reuse ? listingFormValues(reuse) : EMPTY_PRODUCT_FORM, base: null, source: reuse ?? null };
  if (props.mode === 'change') {
    const live = listingFormValues(props.live as Record<string, unknown>);
    // compared with the live listing, so a reused detail that is live already is not sent again
    return reuse ? { start: listingFormValues({ ...props.live, ...reuse }), base: live, source: [props.live, reuse] } : { start: live, base: live, source: props.live };
  }
  const rev = props.revision;
  return { start: draftFormValues(rev), base: rev.kind === 'CHANGE' && rev.live ? listingFormValues(rev.live as Record<string, unknown>) : null, source: rev };
}

export function ListingForm(props: Props) {
  const { mode, sellerCode } = props;
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const initial = startOf(props);
  const [loaded, setLoaded] = useState<ProductFormValues>(initial.start);
  const [values, setValues] = useState<ProductFormValues>(loaded);
  const [checked, setChecked] = useState<ProductFieldErrors | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reloadable, setReloadable] = useState(false);
  const [notice, setNotice] = useState<string | null>(props.mode === 'draft' && props.added ? LISTING_MESSAGES.saved : null);
  const [asking, setAsking] = useState(false);
  // The photos this form can offer: the current one (if it is an uploaded photo) and any uploaded here.
  const [uploaded, setUploaded] = useState<string[]>(() => (isUploadedPhoto(initial.start.photo) ? [initial.start.photo] : []));
  const stampRef = useRef(props.mode === 'draft' ? props.revision.updatedAt : '');

  // Follows fresh details from the server; typed changes are replaced too, and the person is told.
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
  const inFlight = useRef(false);

  function access(result: SellerListingState): boolean {
    if (result.authError) {
      setMessage(SELLER_LISTING_TEXT.signIn);
      router.replace(`${SELLER_LOGIN_PATH}?expired=1`);
      return true;
    }
    if (result.passwordStep) {
      setMessage(SELLER_LISTING_TEXT.passwordFirst);
      router.replace(SELLER_PASSWORD_STEP);
      return true;
    }
    return false;
  }

  type Sent = { fd: FormData; sent: ProductFormValues; thenSubmit: boolean };
  const [state, dispatch, pending] = useActionState(async (_prev: SellerListingState, { fd, sent, thenSubmit }: Sent): Promise<SellerListingState> => {
    let result: SellerListingState;
    try {
      if (props.mode === 'create') result = await createSellerListingAction(fd);
      else if (props.mode === 'change') result = await createSellerChangeAction(props.productId, fd, initial.base);
      else result = await saveSellerDraftAction(props.revision.id, stampRef.current, props.revision.kind, fd, initial.base, thenSubmit);
    } catch (err) {
      // Saving a new draft ends with a redirect to it: let Next carry it out.
      unstable_rethrow(err);
      result = { error: LISTING_MESSAGES.unreachable };
    } finally {
      inFlight.current = false;
    }
    if (result.revision) stampRef.current = result.revision.updatedAt;
    if (access(result)) return result;
    if (result.ok) {
      setMessage(null);
      setReloadable(false);
      setNotice(thenSubmit ? LISTING_MESSAGES.submitted : LISTING_MESSAGES.saved);
      setLoaded(sent);
      router.refresh();
    } else {
      if (result.revision) setLoaded(sent);
      setMessage(result.error ?? result.problems?.join(' ') ?? (result.fields ? LISTING_MESSAGES.checkFields : null));
      setReloadable(Boolean(result.conflict || result.notFound || result.readOnly));
      if (result.notFound || result.readOnly) router.refresh();
    }
    return result;
  }, {});

  const errors: ProductFieldErrors = checked ?? state.fields ?? {};

  useEffect(() => {
    if (state.fields) focusFirst(state.fields);
  }, [state]);

  function focusFirst(fields: ProductFieldErrors) {
    const first = FIELD_ORDER.find((f) => fields[f]);
    const el = first ? formRef.current?.elements.namedItem(first) : null;
    if (el instanceof HTMLElement) el.focus();
    else if (el instanceof RadioNodeList && el[0] instanceof HTMLElement) el[0].focus();
  }

  /**
   * Sending for review needs a photo. One the seller chose here must be in their own folder; a live photo they did not
   * touch (a change) is not sent at all, so it needs nothing.
   */
  function photoProblem(): string | null {
    const untouched = initial.base !== null && values.photo === initial.base.photo && mode !== 'create' && (props.mode === 'change' || props.revision?.kind === 'CHANGE');
    if (untouched) return null;
    return isSellerPhoto(values.photo, sellerCode) ? null : LISTING_MESSAGES.photoForReview;
  }

  function send(thenSubmit: boolean) {
    if (pending || inFlight.current || !formRef.current) return;
    const fd = new FormData(formRef.current);
    const result = toProductInput(fd, 'update');
    const missing: ProductFieldErrors = thenSubmit ? submitMissing(values) : {};
    if (!result.ok) {
      const fields = { ...result.fields, ...missing };
      setChecked(fields);
      setMessage(PRODUCT_MESSAGES.checkFields);
      setNotice(null);
      focusFirst(fields);
      return;
    }
    const photo = thenSubmit ? photoProblem() : null;
    if (thenSubmit && (Object.keys(missing).length > 0 || photo)) {
      const fields: ProductFieldErrors = { ...missing, ...(photo ? { photo } : {}) };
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
    let result: SellerListingState;
    try {
      result = await withdrawSellerListingAction(props.revision.id);
    } catch {
      result = { error: LISTING_MESSAGES.unreachable };
    }
    setWithdrawing(false);
    if (access(result)) return;
    if (result.ok) router.refresh();
    else {
      setMessage(result.error ?? LISTING_MESSAGES.notSaved);
      setReloadable(Boolean(result.conflict || result.notFound || result.readOnly));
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
  const liveNow = props.mode === 'change' ? props.live : props.revision?.live;
  const preview = previewProduct(values, null, liveNow?.stock);
  const card = props.sellerName ? { ...preview, seller: { ...preview.seller, code: sellerCode, name: props.sellerName, legalName: props.sellerName, isFirstParty: false } } : preview;

  return (
    <div className="@container">
      {/* The preview stands beside the form when there is room for both. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:items-start">
        <form ref={formRef} method="post" onSubmit={(e) => { e.preventDefault(); send(false); }} noValidate className="flex min-w-0 flex-col gap-5">
          {notice && (
            <p role="status" className="p-say font-semibold text-cool">
              {notice}
            </p>
          )}
          <p role="note" className="rounded-2xl border border-line bg-surface/85 px-4 py-3 text-sm text-ink">
            Your changes are saved as a draft. Nothing goes on the website until ESS approves it.
          </p>
          {props.reuse && (
            <p role="note" className="p-say text-sm font-semibold text-ink">
              {SELLER_LISTING_TEXT.reused}
            </p>
          )}

          <Section title="The AC">
            <div className="@lg:col-span-2">{text('name', 'Name', { required: true, maxLength: 200, hint: 'As customers see it, e.g. Daikin 1.5 Ton 5 Star Inverter Split AC.' })}</div>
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
            <p role="note" className="rounded-2xl border border-line bg-surface/85 px-4 py-3 text-sm text-ink @lg:col-span-2">
              Everything here is shown on the website. Only write what is true about this AC: don&apos;t promise arrival times, don&apos;t call it
              &ldquo;genuine&rdquo; or &ldquo;OEM&rdquo;, don&apos;t mention &ldquo;certified&rdquo; or &ldquo;verified&rdquo; technicians, and don&apos;t add
              reviews.
            </p>
            <div className="@lg:col-span-2">
              <Field label="Description" error={errors.description}>
                {({ id, describedBy, invalid }) => (
                  <Textarea id={id} name="description" rows={4} maxLength={TEXT_LIMITS.description} value={values.description} onChange={set('description')} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
                )}
              </Field>
            </div>
            <div className="@lg:col-span-2">
              <Field label="Key features" hint={`One per line, up to ${MAX_FEATURES}.`} error={errors.keyFeatures}>
                {({ id, describedBy, invalid }) => (
                  <Textarea id={id} name="keyFeatures" rows={5} value={values.keyFeatures} onChange={set('keyFeatures')} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
                )}
              </Field>
            </div>
          </Section>

          <Section title="Details">
            <div className="@lg:col-span-2">{text('warranty', 'Warranty', { maxLength: TEXT_LIMITS.warranty })}</div>
            {text('coolingCapacity', 'Cooling capacity', { maxLength: TEXT_LIMITS.coolingCapacity })}
            {text('powerConsumption', 'Power use', { maxLength: TEXT_LIMITS.powerConsumption })}
            {text('refrigerant', 'Refrigerant', { maxLength: TEXT_LIMITS.refrigerant })}
            {text('noiseLevel', 'Noise', { maxLength: TEXT_LIMITS.noiseLevel })}
            {text('dimensions', 'Size', { maxLength: TEXT_LIMITS.dimensions })}
            {text('countryOfOrigin', 'Country of origin', { maxLength: TEXT_LIMITS.countryOfOrigin })}
            <div className="@lg:col-span-2">
              {text('manufacturerName', 'Manufacturer or importer', { maxLength: TEXT_LIMITS.manufacturerName, hint: 'Needed to send for review. Shown on the product page.' })}
            </div>
            <div className="@lg:col-span-2">
              {text('manufacturerAddress', 'Manufacturer or importer address', { maxLength: TEXT_LIMITS.manufacturerAddress, hint: 'Needed to send for review. Shown on the product page.' })}
            </div>
            <div className="@lg:col-span-2">
              {text('consumerCare', 'Consumer care (phone or email)', { maxLength: TEXT_LIMITS.consumerCare, hint: 'Needed to send for review. Where a buyer can reach you for help.' })}
            </div>
          </Section>

          <div className="p-card rounded-[24px] p-4 text-ink sm:p-5">
            <PhotoPicker
              photos={[]}
              uploaded={uploaded}
              onUploaded={(url) => setUploaded((list) => (list.includes(url) ? list : [url, ...list]))}
              savedAs="listing"
              siteFiles={false}
              emptyLabel="No photo yet"
              hint={SELLER_LISTING_TEXT.photoHint}
              getUploadLink={sellerPhotoUploadLinkAction}
              value={values.photo}
              onChange={(photo) => setValues((v) => ({ ...v, photo }))}
              error={errors.photo}
            />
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
              <PendingButton pending={pending} pendingLabel="Saving…" disabled={withdrawing}>
                Save draft
              </PendingButton>
              {mode === 'draft' && (
                <>
                  <Button type="button" variant="glass" disabled={busy} onClick={() => send(true)}>
                    Save and send for review
                  </Button>
                  <Button type="button" variant="glass" disabled={busy} onClick={() => setAsking(true)}>
                    Withdraw
                  </Button>
                </>
              )}
            </div>
          </div>
        </form>

        <WithdrawDialog
          open={asking}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void withdraw();
          }}
        />

        <section aria-label="Preview" className="flex min-w-0 flex-col gap-3 @4xl:sticky @4xl:top-4">
          <h2 className="text-lg font-bold text-ink">Preview</h2>
          <p className="text-sm text-muted">How this AC looks in the shop.</p>
          {/* The shop card's small blue labels are under 4.5:1 by day in here, so they get a solid ground. */}
          <div inert className="max-w-sm [&_span.text-cool]:bg-(--card-solid)">
            <ProductCard product={card} />
          </div>
        </section>
      </div>
    </div>
  );
}
