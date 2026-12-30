/* The numbers beside two menu items. Nothing while loading, when zero, or when the number could not be read. */
import { getNeedPrice, loadOverview } from '@/lib/admin/insights';

function Count({ value }: { value: number }) {
  return value > 0 ? (
    <span className="p-count tabular">
      {value}
      <span className="sr-only"> waiting</span>
    </span>
  ) : null;
}

export async function NeedPriceBadge() {
  return <Count value={(await getNeedPrice())?.total ?? 0} />;
}

export async function ToApproveBadge() {
  const overview = await loadOverview();
  return <Count value={overview.ok ? overview.data.requests.pendingReview : 0} />;
}
