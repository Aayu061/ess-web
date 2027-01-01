import { connection } from 'next/server';
import { readAdminAcModels } from '@/lib/admin/ac-models-read';
import { listProductPhotos } from '@/lib/admin/photos';
import { AdminAuthError, AdminForbiddenError, AdminValidationError, adminRequest } from '@/lib/admin/pys-admin';
import { isEssUploadedPhoto } from '@/lib/product-photo';
import { getAdminSession } from '@/lib/admin/session';
import { PysError } from '@/lib/pys/client';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * GET /api/admin/photos → { photos: ["voltas-185v.jpg", …] }: the product photos the admin photo
 * picker can offer. This address is outside /admin, so the proxy's sign-in gate does not cover
 * it: it checks the admin session itself (401 without one). It takes nothing from the request (the
 * folder is fixed), and the answer is never cached.
 */
export async function GET(): Promise<Response> {
  await connection();
  if (!(await getAdminSession())) {
    return Response.json({ error: 'Please sign in again.' }, { status: 401, headers: NO_STORE });
  }
  const [photos, uploaded] = await Promise.all([listProductPhotos(), listUploadedPhotos()]);
  return Response.json({ photos, uploaded }, { headers: NO_STORE });
}

const DELETE_FAILED = 'The photo could not be deleted. Please try again.';

/**
 * DELETE /api/admin/photos { url } → { deleted: true }: remove one photo uploaded from the admin (an ESS date folder,
 * never a seller's). PYS checks the person's role and refuses a photo that a product uses; the AC models list is only
 * website text to PYS, so that one is checked here. DELETE on purpose: another site's
 * page cannot send it without a CORS preflight, which is never allowed here.
 */
export async function DELETE(request: Request): Promise<Response> {
  await connection();
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers: NO_STORE });
  if (!(await getAdminSession())) return fail('Please sign in again.', 401);
  const url = ((await request.json().catch(() => null)) as { url?: unknown } | null)?.url;
  if (!isEssUploadedPhoto(url)) return fail(DELETE_FAILED, 400);
  try {
    const model = (await readAdminAcModels()).models.find((m) => m.photo === url);
    if (model) return fail(`This photo is used on the AC models page (${model.brand} ${model.model}). Change that model's photo first.`, 409);
    await adminRequest('POST', '/product-photos/delete', { path: url.split('/ess-product-photos/')[1] });
    return Response.json({ deleted: true }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof AdminAuthError) return fail(err.message, 401);
    if (err instanceof AdminForbiddenError) return fail(err.message, 403);
    if (err instanceof PysError && err.status === 409) return fail(err.message, 409);
    if (err instanceof AdminValidationError || (err instanceof PysError && err.status === 400)) return fail(DELETE_FAILED, 400);
    console.error('photo delete failed', err instanceof Error ? err.name : 'error');
    return fail(DELETE_FAILED, 502);
  }
}

/** Photos uploaded from the admin (PYS storage, ESS date folders only: never a seller folder), newest first. If PYS cannot be reached the site photos still show. */
async function listUploadedPhotos(): Promise<string[]> {
  try {
    const res = await adminRequest<{ photos?: Array<{ publicUrl?: unknown }> }>('GET', '/product-photos');
    return (res.photos ?? []).map((p) => p.publicUrl).filter(isEssUploadedPhoto);
  } catch {
    return [];
  }
}
