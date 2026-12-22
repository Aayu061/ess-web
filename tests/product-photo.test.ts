import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---- Fakes: the admin session, Next's request-time marker and the PYS admin client (for the admin photo list) ----
let session: { accessToken: string } | null = null;
vi.mock('@/lib/admin/session', () => ({ getAdminSession: async () => session }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: async () => {},
}));
const adminRequest = vi.fn();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (...args: unknown[]) => adminRequest(...args),
}));

import { GET } from '@/app/api/admin/photos/route';
import { POST } from '@/app/api/admin/photos/upload-link/route';
import { isEssUploadedPhoto, isPhotoChoice, isSellerPhoto, isUploadedPhoto, photoChoiceOf, photoSrc, photoUrlForPys } from '@/lib/product-photo';

const HOST = 'https://abcdefghijklmnopqrst.supabase.co'; // 20-letter project ref
const BUCKET = `${HOST}/storage/v1/object/public/ess-product-photos`;
const UUID = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
const ESS = `${BUCKET}/2026-12-18/${UUID}.webp`;
const SELLER = `${BUCKET}/sellers/COOLCO/2026-12-18/${UUID}.jpg`;

beforeEach(() => {
  session = null;
  adminRequest.mockReset();
});

describe('S14 R2.2: the wider photo check', () => {
  it('photo check accepts sellers/<CODE>/<date>/<uuid>.jpg and still refuses other shapes', () => {
    for (const ext of ['jpg', 'png', 'webp']) expect(isUploadedPhoto(`${BUCKET}/sellers/COOLCO/2026-12-18/${UUID}.${ext}`)).toBe(true);
    expect(isUploadedPhoto(`${BUCKET}/sellers/A1/2026-12-18/${UUID}.jpg`)).toBe(true);
    expect(isUploadedPhoto(`${BUCKET}/sellers/COOL-CO-2/2026-12-18/${UUID}.png`)).toBe(true);
    expect(isUploadedPhoto(`${BUCKET}/sellers/${'A'.repeat(31)}/2026-12-18/${UUID}.jpg`)).toBe(true);
    // ESS's own date folder still counts
    expect(isUploadedPhoto(ESS)).toBe(true);

    for (const bad of [
      `${BUCKET}/sellers/coolco/2026-12-18/${UUID}.jpg`, // lowercase code
      `${BUCKET}/sellers/-COOLCO/2026-12-18/${UUID}.jpg`, // code starts with a dash
      `${BUCKET}/sellers/A/2026-12-18/${UUID}.jpg`, // code too short
      `${BUCKET}/sellers/${'A'.repeat(32)}/2026-12-18/${UUID}.jpg`, // code too long
      `${BUCKET}/sellers/COOLCO/${UUID}.jpg`, // no date folder
      `${BUCKET}/sellers/2026-12-18/${UUID}.jpg`, // no code folder
      `${BUCKET}/sellers/COOLCO/2026-12-18/${UUID.toUpperCase()}.jpg`, // uppercase uuid
      `${BUCKET}/sellers/COOLCO/2026-12-18/${UUID}.JPG`, // uppercase extension
      `${BUCKET}/sellers/COOLCO/2026-12-18/${UUID}.gif`,
      `${BUCKET}/sellers/COOLCO/x/2026-12-18/${UUID}.jpg`, // an extra folder
      `${BUCKET}/sellers/COOLCO/../2026-12-18/${UUID}.jpg`,
      `${BUCKET}/sellers/COOLCO/%2e%2e/2026-12-18/${UUID}.jpg`,
      `${BUCKET}/sellers/../sellers/COOLCO/2026-12-18/${UUID}.jpg`,
      `${BUCKET}/other/COOLCO/2026-12-18/${UUID}.jpg`,
      `${SELLER}?x=1`,
      `${SELLER}#top`,
      SELLER.replace('https:', 'http:'),
      SELLER.replace('.supabase.co', '.evil.com'),
      SELLER.replace('ess-product-photos', 'service-report-media'),
    ]) {
      expect(isUploadedPhoto(bad), bad).toBe(false);
    }
  });

  it('tells an ESS date-folder photo from a seller-folder photo', () => {
    expect(isEssUploadedPhoto(ESS)).toBe(true);
    expect(isEssUploadedPhoto(SELLER)).toBe(false);
    expect(isSellerPhoto(SELLER)).toBe(true);
    expect(isSellerPhoto(SELLER, 'COOLCO')).toBe(true);
    expect(isSellerPhoto(SELLER, 'FROSTY')).toBe(false);
    expect(isSellerPhoto(ESS)).toBe(false);
    expect(isSellerPhoto(null)).toBe(false);
  });

  it('a seller photo is a photo choice, shown and stored as it is', () => {
    expect(isPhotoChoice(SELLER)).toBe(true);
    expect(photoChoiceOf(SELLER)).toBe(SELLER);
    expect(photoSrc(SELLER)).toBe(SELLER);
    expect(photoUrlForPys(SELLER)).toBe(SELLER);
  });

  it('the admin picker never offers seller-folder photos', async () => {
    session = { accessToken: 'dev-admin-token' };
    adminRequest.mockResolvedValueOnce({ photos: [{ publicUrl: SELLER }, { publicUrl: ESS }] });
    const res = await GET();
    const { uploaded } = (await res.json()) as { uploaded: string[] };
    expect(uploaded).toEqual([ESS]);
  });

  it('the admin upload link must point into an ESS date folder, never a seller folder', async () => {
    session = { accessToken: 'dev-admin-token' };
    adminRequest.mockResolvedValueOnce({ signedUrl: `${HOST}/storage/v1/object/upload/sign/x?token=t`, publicUrl: SELLER });
    const res = await POST(new Request('http://x/api/admin/photos/upload-link', { method: 'POST', body: JSON.stringify({ contentType: 'image/jpeg', sizeBytes: 1000 }) }));
    expect(res.status).toBe(502);
  });
});
