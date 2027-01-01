'use client';

import { useId, useRef, useState } from 'react';
import { PhotoImage } from '@/components/shop/photo-image';
import { ProductArt } from '@/components/shop/product-art';
import { isEssUploadedPhoto, isUploadedPhoto, photoSrc } from '@/lib/product-photo';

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

const buttonLook = 'inline-flex min-h-11 w-fit items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold';

/**
 * The one photo of this model, product or listing: upload it, change it or remove it. Without a photo the website shows
 * the drawing. Photos uploaded for other ACs are never offered here (owner, 1 Jan 2027). The value is an uploaded
 * photo's address, an old site photo's file name, or "" for the drawing; the form sends it as "photo".
 */
export function PhotoPicker({
  value,
  onChange,
  onUploading,
  savedAs = 'product',
  drawing = 'split',
  error,
  getUploadLink = adminUploadLink,
  hint = 'JPEG, PNG or WebP, up to 5 MB. Use only photos you may publish.',
}: {
  value: string;
  onChange: (photo: string) => void;
  /** The form keeps its Save buttons off meanwhile: a save before the photo has arrived would leave it out. */
  onUploading: (uploading: boolean) => void;
  /** What the person saves to use the photo, in the words of this form. */
  savedAs?: string;
  /** A name that ProductArt picks the drawing from: the one the website shows without a photo. */
  drawing?: string;
  error?: string;
  /** Where an upload link comes from (the admin's by default; the seller area passes its own). */
  getUploadLink?: GetUploadLink;
  hint?: string;
}) {
  const id = useId();
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  async function upload(file: File) {
    setUploading(true);
    onUploading(true);
    setMessage(null);
    try {
      onChange(await uploadPhoto(file, getUploadLink));
      setMessage(`Photo uploaded. Save the ${savedAs} to use it.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'The photo could not be uploaded.');
    }
    setUploading(false);
    onUploading(false);
  }

  function remove() {
    onChange('');
    setMessage(`Photo removed. Save the ${savedAs} to keep this change.`);
    // The Remove button is about to go: the keyboard stays in this box.
    fileRef.current?.focus();
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex flex-col gap-2">
      <p id={`${id}-label`} className="text-base font-semibold text-ink">
        Photo
      </p>
      <p id={hintId} className="text-sm text-muted">
        {hint}
      </p>
      <input type="hidden" name="photo" value={value} />
      <div className="w-full max-w-xs overflow-hidden rounded-2xl border border-line">
        {value ? (
          <span className="relative block aspect-[3/2] bg-plate">
            <PhotoImage
              src={photoSrc(value)}
              alt="The photo now"
              fill
              sizes="320px"
              className="object-contain p-1"
              fallback={<span className="flex size-full items-center justify-center p-2 text-center text-sm text-taxi-ink">Photo not available</span>}
            />
          </span>
        ) : (
          <div aria-hidden="true">
            <ProductArt product={{ name: drawing, imageUrl: null }} sizes="320px" className="aspect-[3/2]" />
          </div>
        )}
      </div>
      {!value && <p className="text-sm text-muted">No photo yet. This drawing is used until you upload one.</p>}
      <div className="flex flex-wrap gap-2">
        <label className={`${buttonLook} cursor-pointer text-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cool`}>
          {uploading ? 'Uploading…' : value ? 'Change photo' : 'Upload a photo'}
          <input
            ref={fileRef}
            type="file"
            data-photo-file
            accept={UPLOAD_TYPES.join(',')}
            className="sr-only"
            disabled={uploading}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
        {value && (
          <button type="button" disabled={uploading} onClick={remove} className={`${buttonLook} text-heat-text disabled:opacity-50`}>
            Remove photo
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="text-sm text-ink">
          {message}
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
