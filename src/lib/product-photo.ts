/**
 * Product photos stored with this site (public/images/products/), client-safe.
 *
 * The shop shows only these photos (ProductArt draws the AC for anything else), and reads them as
 * a site path: /images/products/<file>. PYS stores a product's photo in `imageUrl`, which its
 * validator requires to be a full web address (z.string().url()), so a site path alone would be
 * refused. The admin area therefore sends PYS the full address under PHOTO_ORIGIN, and the site
 * turns that back into the site path when it reads products (lib/data.ts, the admin screens).
 * This is the only place that knows about the two forms.
 */

/** The site's own address, fixed so a photo chosen on a preview deployment is still known in production. */
export const PHOTO_ORIGIN = 'https://extreme-sales-services.vercel.app';
export const PHOTO_DIR_PATH = '/images/products/';

/** Plain file names the shop can show (lower-case .jpg/.jpeg/.png/.webp/.avif); no folders, no "..". */
const PHOTO_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpe?g|png|webp|avif)$/;

export function isPhotoFile(name: unknown): name is string {
  return typeof name === 'string' && PHOTO_FILE.test(name) && !name.includes('..');
}

/**
 * Photos uploaded from the admin (S10) live in the PYS storage bucket "ess-product-photos", one per
 * upload, named <YYYY-MM-DD>/<uuid>.<jpg|png|webp> by PYS. S14 R2.2: a seller's own photos live in
 * sellers/<SELLER_CODE>/<YYYY-MM-DD>/<uuid>.<jpg|png|webp> in the same bucket (the code is the seller's
 * seller_code, ^[A-Z0-9][A-Z0-9-]{1,30}$, which never changes). Only exactly these shapes on a Supabase
 * project host count: anything else (another bucket, another site, odd names) is not a photo choice.
 */
const ESS_UPLOADED_PHOTO =
  /^https:\/\/[a-z0-9]{20}\.supabase\.co\/storage\/v1\/object\/public\/ess-product-photos\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const SELLER_PHOTO =
  /^https:\/\/[a-z0-9]{20}\.supabase\.co\/storage\/v1\/object\/public\/ess-product-photos\/sellers\/([A-Z0-9][A-Z0-9-]{1,30})\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/** An ESS photo (date folder) or a seller's own photo (sellers/<code>/date folder): the shop and review screens show both. */
export function isUploadedPhoto(value: unknown): value is string {
  return isEssUploadedPhoto(value) || isSellerPhoto(value);
}

/** Only ESS's own date folders: the admin photo picker offers these and never a seller's folder. */
export function isEssUploadedPhoto(value: unknown): value is string {
  return typeof value === 'string' && ESS_UPLOADED_PHOTO.test(value);
}

/** A photo in a seller's folder; with `code`, only in that seller's own folder. */
export function isSellerPhoto(value: unknown, code?: string): value is string {
  if (typeof value !== 'string') return false;
  const m = SELLER_PHOTO.exec(value);
  return Boolean(m && (code === undefined || m[1] === code));
}

/** A value the photo picker may hold: a site photo file name or an uploaded photo address. */
export function isPhotoChoice(value: unknown): value is string {
  return isPhotoFile(value) || isUploadedPhoto(value);
}

/** Where a photo choice is shown from: the site path for a site file, the address itself for an upload. */
export function photoSrc(choice: string): string {
  return isUploadedPhoto(choice) ? choice : sitePhotoPath(choice);
}

/** "voltas-185v.jpg" → "/images/products/voltas-185v.jpg" (what the shop shows). */
export function sitePhotoPath(file: string): string {
  return `${PHOTO_DIR_PATH}${file}`;
}

/** The address PYS stores for a chosen photo; "" (the drawn AC) → null. Uploads are stored as they are. */
export function photoUrlForPys(choice: string): string | null {
  if (isUploadedPhoto(choice)) return choice;
  return isPhotoFile(choice) ? `${PHOTO_ORIGIN}${sitePhotoPath(choice)}` : null;
}

function fileFromPath(pathname: string): string | null {
  if (!pathname.startsWith(PHOTO_DIR_PATH)) return null;
  const file = pathname.slice(PHOTO_DIR_PATH.length);
  return isPhotoFile(file) ? file : null;
}

/**
 * The site photo file a stored address points to, or null (no photo, a stock photo, another
 * website, an odd path). Accepts the site path and full addresses on PHOTO_ORIGIN or `origins`.
 */
export function photoFileOf(imageUrl: string | null | undefined, origins: readonly string[] = []): string | null {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('/') && !imageUrl.startsWith('//')) return fileFromPath(imageUrl);
  let url: URL;
  try {
    url = new URL(imageUrl);
  } catch {
    return null;
  }
  const known = [PHOTO_ORIGIN, ...origins].some((o) => {
    try {
      return new URL(o).origin === url.origin;
    } catch {
      return false;
    }
  });
  // A raw ".." would already be folded away by URL parsing; check the address as typed too.
  if (!known || url.search || url.hash || imageUrl.includes('..')) return null;
  return fileFromPath(url.pathname);
}

/** For the public pages: this site's photo as its site path; any other address is left as it is. */
export function photoPathFromPys(imageUrl: string | null, origins: readonly string[] = []): string | null {
  const file = photoFileOf(imageUrl, origins);
  return file ? sitePhotoPath(file) : imageUrl;
}

/** The picker value for a stored address: a site photo file, an uploaded photo address, or null. */
export function photoChoiceOf(imageUrl: string | null | undefined, origins: readonly string[] = []): string | null {
  return photoFileOf(imageUrl, origins) ?? (isUploadedPhoto(imageUrl) ? imageUrl : null);
}
