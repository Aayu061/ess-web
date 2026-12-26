import 'server-only';
import { AC_MODELS, AC_MODELS_KEY, acModelRows } from '@/lib/ac-models';
import { PysError } from '@/lib/pys/client';
import { adminRequest } from './pys-admin';
import type { AdminContentBlock } from './types';

/**
 * The published list as the admin area sees it, straight from PYS: the start of every change.
 *
 * The built-in list is used only when PYS says the block does not exist (404 NOT_FOUND) or was never published. Any
 * other failure or an answer that holds no list is thrown: saving the built-in list over it would wipe ESS's changes.
 */
export async function readAdminAcModels(): Promise<NonNullable<ReturnType<typeof acModelRows>>> {
  const builtIn = () => ({ raw: [...AC_MODELS], models: [...AC_MODELS] });
  let block: AdminContentBlock;
  try {
    block = await adminRequest<AdminContentBlock>('GET', `/content/${AC_MODELS_KEY}`);
  } catch (err) {
    if (err instanceof PysError && err.status === 404 && err.code === 'NOT_FOUND') return builtIn();
    throw err;
  }
  if (block?.published === null) return builtIn();
  const rows = acModelRows(block?.published);
  if (!rows) throw new PysError(502, 'BAD_CONTENT', 'The stored AC list cannot be read.');
  return rows;
}
