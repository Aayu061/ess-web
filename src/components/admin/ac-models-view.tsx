import { readAdminAcModels } from '@/lib/admin/ac-models-read';
import { loadAdmin } from '@/lib/admin/guard';
import { isEssAdmin } from '@/lib/admin/nav';
import { getMe } from '@/lib/admin/pys-admin';
import { AcModelEditor } from './ac-model-editor';
import { PysUnreachable } from './pys-link';

const PAGE = '/admin/ac-models';

/**
 * /admin/ac-models (rendered per request, inside <Suspense>). ESS Staff and ESS Admin both see the list; only ESS Admin
 * gets the buttons (the actions and PYS check the role again).
 */
export async function AcModelsScreen() {
  const me = await loadAdmin(getMe(), PAGE);
  if (!me.ok) return <PysUnreachable retryHref={PAGE} />;
  const result = await loadAdmin(readAdminAcModels(), PAGE);
  if (!result.ok) return <PysUnreachable retryHref={PAGE} />;
  return <AcModelEditor models={result.data.models} canEdit={isEssAdmin(me.data.roles)} />;
}
