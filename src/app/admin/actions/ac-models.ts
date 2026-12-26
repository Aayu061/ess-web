'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { AC_MODELS_KEY, acModelRow, type AcModel } from '@/lib/ac-models';
import {
  AC_ADMIN_MESSAGES,
  addAcModel,
  checkAcModel,
  editAcModel,
  setAcModelRowHidden,
  type AcModelValues,
  type AcResult,
} from '@/lib/admin/ac-models';
import { readAdminAcModels } from '@/lib/admin/ac-models-read';
import { isEssAdmin } from '@/lib/admin/nav';
import { AdminAuthError, AdminForbiddenError, adminRequest, getMe } from '@/lib/admin/pys-admin';
import { PysError } from '@/lib/pys/client';

/**
 * "AC models" (ESS Admin only). Each action is one change: check the role, check the input again, read the published
 * list from PYS, apply only that change, save it as the draft, publish, and expire the public cache (tag "content") at
 * once. Because every save starts from the published list, a save that did not get published is simply tried again.
 *
 * R7: an ended session or missing access is returned as a flag ({ authError } / { forbidden }).
 */

export interface AcActionState {
  ok?: true;
  /** The whole list as PYS has it now (after a save, or when the screen is out of date). */
  models?: AcModel[];
  /** The row as it is now, when it was changed since the form was opened. */
  current?: AcModel;
  error?: string;
  fields?: Extract<AcResult, { ok: false }>['fields'];
  authError?: true;
  forbidden?: true;
}

const PAGE = '/admin/ac-models';
const PATH = `/content/${AC_MODELS_KEY}`;

function failure(err: unknown, what: string, error: string): AcActionState {
  unstable_rethrow(err);
  if (err instanceof AdminAuthError) return { authError: true };
  if (err instanceof AdminForbiddenError) return { forbidden: true };
  console.error(`AC models ${what} in PYS failed`, err instanceof PysError ? `${err.status} ${err.code}` : err instanceof Error ? err.name : 'unknown');
  return { error };
}

/** The role is checked before anything else reaches PYS. */
async function refused(): Promise<AcActionState | null> {
  try {
    return isEssAdmin((await getMe()).roles) ? null : { forbidden: true };
  } catch (err) {
    return failure(err, 'role check', AC_ADMIN_MESSAGES.unreachable);
  }
}

const readable = (rows: readonly unknown[]) => rows.map(acModelRow).filter((m): m is AcModel => m !== null);

async function change(apply: (rows: unknown[]) => AcResult): Promise<AcActionState> {
  let rows: unknown[];
  try {
    rows = (await readAdminAcModels()).raw;
  } catch (err) {
    return failure(err, 'read', AC_ADMIN_MESSAGES.unreachable);
  }
  const result = apply(rows);
  if (!result.ok) {
    if (result.fields) return { fields: result.fields };
    const { error, current } = result;
    return { error, ...(current && { current }), models: readable(rows) };
  }
  try {
    await adminRequest('PUT', PATH, { body: { models: result.rows } });
  } catch (err) {
    return failure(err, 'save', AC_ADMIN_MESSAGES.notSaved);
  }
  try {
    await adminRequest('POST', `${PATH}/publish`);
  } catch (err) {
    return failure(err, 'publish', AC_ADMIN_MESSAGES.notPublished);
  }
  updateTag('content');
  revalidatePath(PAGE);
  return { ok: true, models: readable(result.rows) };
}

/** "Save" on the form: add a model, or (with `id` and the row the form was opened with) edit one. */
export async function saveAcModel(input: { id?: string; before?: AcModel; values: AcModelValues }): Promise<AcActionState> {
  const no = await refused();
  if (no) return no;
  const { id, before, values } = input ?? {};
  if (!values || typeof values !== 'object') return { error: AC_ADMIN_MESSAGES.notSaved };
  const checked = checkAcModel(values);
  if (!checked.ok) return { fields: checked.fields };
  if (id === undefined) return change((rows) => addAcModel(rows, values));
  const opened = acModelRow(before);
  if (typeof id !== 'string' || !opened) return { error: AC_ADMIN_MESSAGES.notSaved };
  return change((rows) => editAcModel(rows, id, opened, values));
}

/** "Hide" and "Show". */
export async function setAcModelHidden(id: string, hidden: boolean): Promise<AcActionState> {
  const no = await refused();
  if (no) return no;
  if (typeof id !== 'string' || typeof hidden !== 'boolean') return { error: AC_ADMIN_MESSAGES.notSaved };
  return change((rows) => setAcModelRowHidden(rows, id, hidden));
}
