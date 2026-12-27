import type { AssetClass, RealizedGain, Snapshot } from '../types';
import { convertToTwd } from './calculations';
import { normalizeDate } from './dates';

export interface DailyReturn {
  date: string;
  pct: number;
}

// Each day's profit as a percent of the previous day's total assets.
//
// Profit = change in unrealized gain + what was realized since the previous
// snapshot. Comparing totals directly would count a deposit as a profit, and
// comparing unrealized gains alone would count taking a profit as a loss.
export function computeDailyReturns(
  snapshots: Snapshot[],
  realizedGains: RealizedGain[],
  usdToTwd: number | null,
): DailyReturn[] {
  const usable = snapshots.filter((s) => s.totalCost !== undefined && Number.isFinite(s.totalValue) && s.totalValue > 0);
  const returns: DailyReturn[] = [];
  for (let i = 1; i < usable.length; i++) {
    const prev = usable[i - 1];
    const cur = usable[i];
    const realized = realizedGains
      .filter((g) => g.sellDate > prev.date && g.sellDate <= cur.date)
      .reduce((sum, g) => sum + (convertToTwd(g.realizedPnl, g.currency, usdToTwd) ?? 0), 0);
    const profit = cur.totalValue - cur.totalCost! - (prev.totalValue - prev.totalCost!) + realized;
    returns.push({ date: cur.date, pct: (profit / prev.totalValue) * 100 });
  }
  return returns;
}

export interface PerformanceStats {
  totalReturn: number; // time-weighted, %
  maxDrawdown: number; // <= 0, %
  best: DailyReturn;
  worst: DailyReturn;
  winDays: number; // % of days that moved, which gained
  volatility: number | null; // annualized, %; null under MIN_DAYS_FOR_VOLATILITY days
}

const MIN_DAYS_FOR_VOLATILITY = 20;

export function computePerformance(returns: DailyReturn[]): PerformanceStats | null {
  if (returns.length === 0) return null;
  let index = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (const r of returns) {
    index *= 1 + r.pct / 100;
    peak = Math.max(peak, index);
    maxDrawdown = Math.min(maxDrawdown, (index / peak - 1) * 100);
  }
  const sorted = [...returns].sort((a, b) => a.pct - b.pct);
  const moved = returns.filter((r) => Math.abs(r.pct) >= 0.005);
  // Days without a move are weekends in an all-stock portfolio; annualizing
  // over the days that did move works for those and for 7-day crypto alike.
  let volatility: number | null = null;
  if (moved.length >= MIN_DAYS_FOR_VOLATILITY) {
    const mean = moved.reduce((sum, r) => sum + r.pct, 0) / moved.length;
    const variance = moved.reduce((sum, r) => sum + (r.pct - mean) ** 2, 0) / (moved.length - 1);
    const movedPerYear = Math.min(365, (moved.length / returns.length) * 365);
    volatility = Math.sqrt(variance * movedPerYear);
  }
  return {
    totalReturn: (index - 1) * 100,
    maxDrawdown,
    best: sorted[sorted.length - 1],
    worst: sorted[0],
    winDays: moved.length > 0 ? (moved.filter((r) => r.pct > 0).length / moved.length) * 100 : 0,
    volatility,
  };
}

// Null (no rate yet) rather than a partial sum.
export function sumRealizedTwd(gains: RealizedGain[], usdToTwd: number | null): number | null {
  let total = 0;
  for (const g of gains) {
    const twd = convertToTwd(g.realizedPnl, g.currency, usdToTwd);
    if (twd === null) return null;
    total += twd;
  }
  return total;
}

export function sumRealizedCostTwd(gains: RealizedGain[], usdToTwd: number | null): number | null {
  return sumRealizedTwd(
    gains.map((g) => ({ ...g, realizedPnl: g.avgBuyPrice * g.shares })),
    usdToTwd,
  );
}

export interface RealizedStats {
  count: number;
  winRate: number;
  // Average winning trade ÷ average losing trade, in TWD. Null without both.
  payoffRatio: number | null;
  avgHoldingDays: number | null;
}

export function computeRealizedStats(gains: RealizedGain[], usdToTwd: number | null): RealizedStats | null {
  if (gains.length === 0) return null;
  const wins = gains.filter((g) => g.realizedPnl > 0);
  const losses = gains.filter((g) => g.realizedPnl < 0);
  const winTwd = sumRealizedTwd(wins, usdToTwd);
  const lossTwd = sumRealizedTwd(losses, usdToTwd);
  const days = gains.map((g) => g.holdingDays).filter((d): d is number => d !== null);
  return {
    count: gains.length,
    winRate: (wins.length / gains.length) * 100,
    payoffRatio: winTwd && lossTwd ? winTwd / wins.length / Math.abs(lossTwd / losses.length) : null,
    avgHoldingDays: days.length > 0 ? days.reduce((a, b) => a + b, 0) / days.length : null,
  };
}

// The last `count` calendar months up to `today`, oldest first. Months without
// a sale are 0, so the axis has no holes.
export function computeMonthlyRealized(
  gains: RealizedGain[],
  usdToTwd: number | null,
  today: string,
  count = 12,
): { month: string; value: number }[] {
  const byMonth = new Map<string, number>();
  for (const g of gains) {
    const month = normalizeDate(g.sellDate)?.slice(0, 7);
    if (month) byMonth.set(month, (byMonth.get(month) ?? 0) + (convertToTwd(g.realizedPnl, g.currency, usdToTwd) ?? 0));
  }
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const key = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1)).toISOString().slice(0, 7);
    return { month: key, value: byMonth.get(key) ?? 0 };
  });
}

export interface RebalanceRow {
  assetClass: AssetClass;
  current: number; // %
  target: number; // %
  drift: number; // percentage points, current - target
  amountTwd: number; // to buy (> 0) or sell (< 0) to be on target
}

export function computeRebalance(
  weights: Partial<Record<AssetClass, number>>,
  targets: Partial<Record<AssetClass, number>>,
  totalTwd: number,
  classes: AssetClass[],
): RebalanceRow[] {
  return classes.map((assetClass) => {
    const current = weights[assetClass] ?? 0;
    const target = targets[assetClass] ?? 0;
    return { assetClass, current, target, drift: current - target, amountTwd: ((target - current) / 100) * totalTwd };
  });
}
