import { loadAdmin } from '@/lib/admin/guard';
import { isEssAdmin } from '@/lib/admin/nav';
import { adminRequest, getMe } from '@/lib/admin/pys-admin';
import type { AdminPrices } from '@/lib/admin/types';
import { PriceEditor } from './price-editor';
import { PysUnreachable } from './pys-link';

const PAGE = '/admin/prices';

/**
 * /admin/prices (rendered per request, inside <Suspense>). ESS Staff and ESS Admin both read the
 * prices; only ESS Admin gets the inputs (the actions and PYS check the role again).
 */
export async function PriceScreen() {
  const me = await loadAdmin(getMe(), PAGE);
  if (!me.ok) return <PysUnreachable retryHref={PAGE} />;
  const result = await loadAdmin(adminRequest<AdminPrices>('GET', '/prices'), PAGE);
  if (!result.ok) return <PysUnreachable retryHref={PAGE} />;

  return (
    <>
      <h1 className="text-[clamp(28px,4vw,40px)] font-bold text-ink">Prices</h1>
      <p className="mt-2 max-w-3xl text-muted">
        Prices before GST. The website shows the price with GST. Changing a price here does not change AMC contracts already sold.
      </p>
      <p className="mt-2 max-w-3xl text-muted">AMC bills use the GST set in PYS billing settings.</p>
      <div className="mt-6">
        <PriceEditor prices={result.data} canEdit={isEssAdmin(me.data.roles)} />
      </div>
    </>
  );
}
