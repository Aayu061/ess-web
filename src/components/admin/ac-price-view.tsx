import { loadAdmin } from '@/lib/admin/guard';
import { getMe } from '@/lib/admin/pys-admin';
import { AcPriceCalculator } from './ac-price-calculator';
import { PysUnreachable } from './pys-link';

const PAGE = '/admin/price-calculator';

/** Rendered per request, inside <Suspense>: only for a signed-in person with an ESS role. */
export async function AcPriceScreen() {
  const me = await loadAdmin(getMe(), PAGE);
  if (!me.ok) return <PysUnreachable retryHref={PAGE} />;
  return <AcPriceCalculator />;
}
