'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { PhotoImage } from '@/components/shop/photo-image';
import { ProductArt } from '@/components/shop/product-art';
import { isEssUploadedPhoto, isPhotoFile, isUploadedPhoto, photoSrc } from '@/lib/product-photo';
import { DeletePhotoDialog } from './delete-photo-dialog';

/**
 * The photos stored with the site (public/images/products), from GET /api/admin/photos. `photos`
 * stays null while loading; `failed` is set when the list could not be loaded.
 */
export function usePhotoList(): { photos: string[] | null; uploaded: string[]; failed: boolean; addUploaded: (url: string) => void; removeUploaded: (url: string) => void } {
  const [photos, setPhotos] = useState<string[] | null>(null);
  const [uploaded, setUploaded] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/admin/photos', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<{ photos?: unknown; uploaded?: unknown }>) : Promise.reject(new Error(String(res.status)))))
      .then((body) => {
        if (!live) return;
        setPhotos(Array.isArray(body.photos) ? body.photos.filter(isPhotoFile) : []);
        // ESS's own date folders only: the admin picker never offers a photo from a seller's folder.
        setUploaded(Array.isArray(body.uploaded) ? body.uploaded.filter(isEssUploadedPhoto) : []);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);
  const addUploaded = (url: string) => setUploaded((list) => (list.includes(url) ? list : [url, ...list]));
  const removeUploaded = (url: string) => setUploaded((list) => list.filter((u) => u !== url));
  return { photos, uploaded, failed, addUploaded, removeUploaded };
}

const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/** A one-time upload link: `signedUrl` to PUT the file to, `publicUrl` where it will be; or a message. */
export type UploadLinkAnswer = { signedUrl?: string; publicUrl?: string; error?: string };
export type GetUploadLink = (contentType: string, sizeBytes: number) => Promise<UploadLinkAnswer>;

/** The admin's link (POST /api/admin/photos/upload-link): into an ESS date folder only. */
async function adminUploadLink(contentType: string, sizeBytes: number): Promise<UploadLinkAnswer> {
  const res = await fetch('/api/admin/photos/upload-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType, sizeBytes }),
    cache: 'no-store',
  });
  const link = (await res.json().catch(() => ({}))) as UploadLinkAnswer;
  if (!res.ok || !isEssUploadedPhoto(link.publicUrl)) return { error: link.error ?? 'The upload could not be prepared. Please try again.' };
  return link;
}

/** Ask for a one-time link, then send the file straight to storage. Returns the photo's address. */
async function uploadPhoto(file: File, getLink: GetUploadLink): Promise<string> {
  if (!UPLOAD_TYPES.includes(file.type)) throw new Error('Use a JPEG, PNG or WebP photo.');
  if (file.size > UPLOAD_MAX_BYTES) throw new Error('The photo must be smaller than 5 MB.');
  const link = await getLink(file.type, file.size);
  if (!link.signedUrl || !isUploadedPhoto(link.publicUrl)) throw new Error(link.error ?? 'The upload could not be prepared. Please try again.');
  const put = await fetch(link.signedUrl, { method: 'PUT', headers: { 'Content-Type': file.type, 'x-upsert': 'false' }, body: file });
  if (!put.ok) throw new Error('The photo could not be uploaded. Please try again.');
  return link.publicUrl;
}

/** Delete an ESS uploaded photo (DELETE /api/admin/photos). Throws the message to show. */
async function deletePhoto(url: string): Promise<void> {
  const failed = 'The photo could not be deleted. Please try again.';
  const res = await fetch('/api/admin/photos', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
    cache: 'no-store',
  }).catch(() => null);
  if (res?.ok) return;
  const body = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
  throw new Error(body?.error ?? failed);
}

const dateOf = (url: string) => url.split('/').slice(-2, -1)[0];

/** What a screen reader hears on a photo's Delete button: the date, plus the position when several share it. */
function deleteName(url: string, uploaded: readonly string[]): string {
  const sameDay = uploaded.filter((u) => isEssUploadedPhoto(u) && dateOf(u) === dateOf(url));
  const place = sameDay.length > 1 ? `, photo ${sameDay.indexOf(url) + 1} of ${sameDay.length}` : '';
  return `Delete uploaded photo (${dateOf(url)})${place}`;
}

const optionStyles =
  'flex cursor-pointer flex-col gap-2 rounded-2xl border border-line bg-surface/85 p-2 text-sm text-ink has-[:checked]:border-cool has-[:checked]:ring-2 has-[:checked]:ring-cool/40';

/**
 * Choose the product's photo: one of the site's photos, or "Drawn AC (no photo)" (the shop then
 * draws an AC of the right kind). The value is the file name, or "" for the drawn AC; the radios
 * are named "photo" so the form sends the choice. With `onUploaded` a new photo can be uploaded here (or the chosen
 * uploaded one changed for a new one), and with `onDeleted` an earlier ESS upload can be deleted.
 */
export function PhotoPicker({
  photos,
  uploaded = [],
  onUploaded,
  onDeleted,
  savedAs = 'product',
  failed = false,
  siteFiles = true,
  emptyLabel = 'Drawn AC (no photo)',
  value,
  onChange,
  error,
  getUploadLink = adminUploadLink,
  hint,
}: {
  photos: readonly string[] | null;
  /** Photos uploaded from the admin (addresses), newest first. */
  uploaded?: readonly string[];
  /** Given: the picker offers "Upload a photo"; called with the new photo's address. */
  onUploaded?: (url: string) => void;
  /** Given (admin only): each ESS uploaded photo has a Delete button; called once the photo is deleted. */
  onDeleted?: (url: string) => void;
  /** What the person saves to use a new photo, in the words of this form. */
  savedAs?: string;
  failed?: boolean;
  /** False: only uploaded photos are offered (listings: PYS accepts nothing else for review). */
  siteFiles?: boolean;
  /** The words for the empty choice. */
  emptyLabel?: string;
  value: string;
  onChange: (file: string) => void;
  error?: string;
  /** Where an upload link comes from (the admin's by default; the seller area passes its own). */
  getUploadLink?: GetUploadLink;
  /** Words under "Photo" instead of the default ones. */
  hint?: string;
}) {
  const id = useId();
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The photo the delete question is about, and whether the delete is on its way.
  const [asking, setAsking] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Where the focus goes once the question is closed: a photo's Delete button, or "" for the chosen radio.
  const [focusOn, setFocusOn] = useState<string | null>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  // Refs cover a second press before React has re-rendered, and a choice made while the delete was on its way.
  const sending = useRef(false);
  const chosen = useRef(value);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    chosen.current = value;
  }, [value]);
  useEffect(() => {
    const group = groupRef.current;
    if (focusOn === null || !group) return;
    const target = focusOn ? group.querySelector<HTMLElement>(`[data-delete="${focusOn}"]`) : (group.querySelector<HTMLElement>('input:checked') ?? group.querySelector<HTMLElement>('input'));
    target?.focus();
    setFocusOn(null);
  }, [focusOn]);
  // After the focus effect: with many photos the message under the list could be off the screen.
  useEffect(() => {
    if (message) messageRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [message]);

  async function confirmDelete() {
    const url = asking;
    if (!url || !onDeleted || sending.current) return;
    sending.current = true;
    setDeleting(true);
    setMessage(null);
    try {
      await deletePhoto(url);
      onDeleted(url);
      if (chosen.current === url) onChange('');
      setMessage('Photo deleted.');
      setFocusOn('');
    } catch (err) {
      setMessage((err as Error).message);
      setFocusOn(url);
    }
    sending.current = false;
    setDeleting(false);
    setAsking(null);
  }
  const files = [...uploaded, ...(siteFiles ? (photos ?? []) : [])];
  // A photo chosen earlier that is not in the folder now stays a choice, so it is not dropped unseen.
  const missing = value && !files.includes(value) ? value : null;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-2">
      <p id={`${id}-label`} className="text-base font-semibold text-ink">
        Photo
      </p>
      <p id={hintId} className="text-sm text-muted">
        {hint ?? (!siteFiles ? 'Upload a JPEG, PNG or WebP photo up to 5 MB, or choose one uploaded earlier. Only uploaded photos can be approved.' : onUploaded ? 'Photos stored with the website and photos you uploaded. Upload a JPEG, PNG or WebP photo up to 5 MB.' : 'Photos stored with the website. New photos are added to the website by a code change.')}
      </p>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
        aria-invalid={error ? true : undefined}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
      >
        <label className={optionStyles}>
          <span aria-hidden="true" className="block overflow-hidden rounded-xl">
            <ProductArt product={{ name: 'split', imageUrl: null }} sizes="160px" className="aspect-[3/2]" />
          </span>
          <span className="flex min-h-11 items-center gap-2">
            <input type="radio" name="photo" value="" checked={value === ''} onChange={() => onChange('')} className="size-5 shrink-0 accent-[var(--cool)]" />
            <span className="font-semibold">{emptyLabel}</span>
          </span>
        </label>
        {missing && (
          <label className={optionStyles}>
            <span className="flex min-h-11 items-center gap-2">
              <input type="radio" name="photo" value={missing} checked onChange={() => onChange(missing)} className="size-5 shrink-0 accent-[var(--cool)]" />
              <span className="break-all">{missing} (not in the photos folder)</span>
            </span>
          </label>
        )}
        {files.map((file) => {
          const deletable = Boolean(onDeleted) && uploaded.includes(file) && isEssUploadedPhoto(file);
          const card = (
            <label key={file} className={deletable ? `${optionStyles} flex-1` : optionStyles}>
              <span className="relative block aspect-[3/2] overflow-hidden rounded-xl bg-plate">
                <PhotoImage
                  src={photoSrc(file)}
                  alt=""
                  fill
                  sizes="160px"
                  className="object-contain p-1"
                  fallback={<span className="flex size-full items-center justify-center p-2 text-center text-sm text-taxi-ink">Photo not available</span>}
                />
              </span>
              <span className="flex min-h-11 items-center gap-2">
                <input type="radio" name="photo" value={file} checked={value === file} onChange={() => onChange(file)} className="size-5 shrink-0 accent-[var(--cool)]" />
                <span className="break-all">{isUploadedPhoto(file) ? `Uploaded photo (${dateOf(file)})` : file}</span>
              </span>
            </label>
          );
          if (!deletable) return card;
          return (
            <div key={file} className="flex flex-col gap-1">
              {card}
              <button
                type="button"
                data-delete={file}
                aria-label={deleteName(file, uploaded)}
                disabled={deleting || uploading}
                onClick={() => setAsking(file)}
                className="min-h-11 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-heat-text disabled:opacity-50"
              >
                Delete
              </button>
            </div>
          );
        })}
      </div>
      {onDeleted && (
        <DeletePhotoDialog
          open={asking !== null}
          busy={deleting}
          onCancel={() => {
            setFocusOn(asking);
            setAsking(null);
          }}
          onConfirm={confirmDelete}
        />
      )}
      {onUploaded && (
        <div className="flex flex-col gap-1">
          <label className="inline-flex min-h-11 w-fit cursor-pointer items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cool">
            {uploading ? 'Uploading…' : isUploadedPhoto(value) ? 'Change photo' : 'Upload a photo'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={uploading || deleting}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const old = value;
                setUploading(true);
                setMessage(null);
                try {
                  const url = await uploadPhoto(file, getUploadLink);
                  onUploaded(url);
                  onChange(url);
                  const oldStays = onDeleted && uploaded.includes(old) && isEssUploadedPhoto(old) ? ' The old photo is still in the list and can be deleted.' : '';
                  setMessage(isUploadedPhoto(old) ? `New photo chosen. Save the ${savedAs} to use it.${oldStays}` : `Photo uploaded and chosen. Save the ${savedAs} to use it.`);
                } catch (err) {
                  setMessage(err instanceof Error ? err.message : 'The photo could not be uploaded.');
                }
                setUploading(false);
              }}
            />
          </label>
        </div>
      )}
      {message && (
        <p ref={messageRef} role="status" className="text-sm text-ink">
          {message}
        </p>
      )}
      {photos === null && !failed && (
        <p role="status" className="text-sm text-muted">
          Loading the photos…
        </p>
      )}
      {failed && (
        <p role="status" className="text-sm text-muted">
          We couldn&apos;t load the photos. You can still choose the drawn AC, or reload the page to try again.
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm font-semibold text-heat-text">
          {error}
        </p>
      )}
    </div>
  );
}
