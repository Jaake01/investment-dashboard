import type { Holding, PriceEntry } from '../types';
import type { SnapshotInput } from '../hooks/useSnapshots';
import {
  computeClassCostValues,
  computeClassValues,
  computeHoldingMetrics,
  computeSymbolCostValues,
  computeSymbolValues,
  computeTotalCostInTwd,
  computeTotalInTwd,
} from './calculations';
import { computeCashLedgerTwdTotal } from './cashLedger';

// Today's snapshot from the given prices — shared by the manual refresh
// (usePrices) and the once-a-minute crypto refresh (useCryptoAutoRefresh), so
// 趨勢圖/較昨日 follow whichever updated last. Null when there's no USD/TWD
// rate yet (the total can't be expressed in TWD).
export function buildSnapshotInput(
  holdings: Holding[],
  prices: Record<string, PriceEntry>,
  cashBalances: Record<string, number>,
  usdToTwd: number | null,
  jpyToTwd: number | null,
): SnapshotInput | null {
  const metrics = holdings.map((h) => computeHoldingMetrics(h, prices));
  const totalTwd = computeTotalInTwd(metrics, usdToTwd);
  if (totalTwd === null) return null;
  // Cash-ledger balances aren't Holdings, so they're folded into the
  // snapshot total (and the 現金 classValues bucket, for the pie chart's
  // day-change tracking) here rather than inside
  // computeTotalInTwd/computeClassValues — keeps 較昨日/趨勢圖 consistent with
  // PortfolioSummary's "total including cash ledger". A cash balance has no
  // cost basis of its own, so it counts equally toward both value and cost
  // (0% gain) — same treatment as PortfolioSummary's totalCostValue.
  const cashLedgerTwd = computeCashLedgerTwdTotal(cashBalances, usdToTwd, jpyToTwd);
  const classValues = computeClassValues(metrics);
  const classCostValues = computeClassCostValues(metrics);
  if (cashLedgerTwd !== 0) {
    classValues.cash = (classValues.cash ?? 0) + cashLedgerTwd;
    classCostValues.cash = (classCostValues.cash ?? 0) + cashLedgerTwd;
  }
  const totalCostTwd = computeTotalCostInTwd(metrics, usdToTwd);
  return {
    totalValue: totalTwd + cashLedgerTwd,
    totalCost: totalCostTwd === null ? undefined : totalCostTwd + cashLedgerTwd,
    classValues,
    classCostValues,
    symbolValues: computeSymbolValues(metrics),
    symbolCostValues: computeSymbolCostValues(metrics),
  };
}
