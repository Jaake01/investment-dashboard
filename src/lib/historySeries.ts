import type { AssetClass, Snapshot } from '../types';
import { computeGainPct } from './calculations';
import { addDays, daysBetween } from './dates';

export type Series = 'total' | AssetClass;
export type RangeDays = 7 | 30 | 180 | 365 | 'all';

export const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: 7, label: '7天' },
  { value: 30, label: '1月' },
  { value: 180, label: '6月' },
  { value: 365, label: '1年' },
  { value: 'all', label: '全部' },
];

// The last month rather than everything: with months of data the full range
// flattens recent movement into a straight line.
export const DEFAULT_RANGE: RangeDays = 30;

// Snapshots of the last `range` days up to the newest one.
export function inRange(snapshots: Snapshot[], range: RangeDays): Snapshot[] {
  const latest = snapshots.at(-1)?.date;
  if (!latest || range === 'all') return snapshots;
  const start = addDays(latest, -(range - 1));
  return snapshots.filter((s) => s.date >= start);
}

export interface HistorySeries {
  values: { date: string; value: number | null }[];
  gains: { date: string; value: number | null }[]; // unrealized gain, %
}

// One point per calendar day, not per snapshot: a day without one is null, so
// the charts can show it as a gap instead of a smooth line across it. Both
// series cover the same days, so the two charts line up.
export function historySeries(snapshots: Snapshot[], series: Series, range: RangeDays): HistorySeries {
  const scoped = inRange(
    snapshots.filter((s) => Number.isFinite(s.totalValue)),
    range,
  );
  if (scoped.length === 0) return { values: [], gains: [] };
  const byDate = new Map(scoped.map((s) => [s.date, s]));
  const first = scoped[0].date;
  const dates = Array.from({ length: daysBetween(first, scoped[scoped.length - 1].date) + 1 }, (_, i) => addDays(first, i));
  const read = (s: Snapshot | undefined) => ({
    value: (series === 'total' ? s?.totalValue : s?.classValues?.[series]) ?? null,
    cost: series === 'total' ? s?.totalCost : s?.classCostValues?.[series],
  });
  return {
    values: dates.map((date) => ({ date, value: read(byDate.get(date)).value })),
    gains: dates.map((date) => {
      const { value, cost } = read(byDate.get(date));
      return { date, value: value === null ? null : computeGainPct(value, cost) };
    }),
  };
}
