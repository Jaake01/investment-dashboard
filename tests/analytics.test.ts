import { describe, expect, it } from 'vitest';
import { computeDailyReturns, computeMonthlyRealized, computePerformance, computeRealizedStats, computeRebalance, sumRealizedTwd } from '../src/lib/analytics';
import { historySeries, inRange } from '../src/lib/historySeries';
import { processTransactions } from '../src/lib/transactions';
import type { Snapshot } from '../src/types';
import { trade } from './helpers';

const day = (date: string, totalValue: number, totalCost: number): Snapshot => ({ date, totalValue, totalCost });

describe('daily returns', () => {
  it('does not count a deposit as a profit', () => {
    const [r] = computeDailyReturns([day('2026-01-01', 1000, 1000), day('2026-01-02', 1510, 1500)], [], 30);
    expect(r.pct).toBeCloseTo(1);
  });
  it('does not count taking a profit out as a loss', () => {
    const { realizedGains } = processTransactions([trade('2026-01-01', 'buy', '2330', 10, 100, 'tw_stock'), trade('2026-01-02', 'sell', '2330', 10, 150, 'tw_stock')]);
    const [r] = computeDailyReturns([day('2026-01-01', 2500, 2000), day('2026-01-02', 1000, 1000)], realizedGains, 30);
    expect(r.pct).toBeCloseTo(0);
  });
});

describe('performance', () => {
  it('chains returns and finds the deepest fall', () => {
    const stats = computePerformance([
      { date: 'a', pct: 10 },
      { date: 'b', pct: -20 },
      { date: 'c', pct: 5 },
    ])!;
    expect(stats.totalReturn).toBeCloseTo((1.1 * 0.8 * 1.05 - 1) * 100);
    expect(stats.maxDrawdown).toBeCloseTo(-20);
    expect([stats.best.date, stats.worst.date]).toEqual(['a', 'b']);
    expect(stats.volatility).toBeNull(); // too few days
  });
  it('has nothing to say about a single day', () => expect(computePerformance([])).toBeNull());
});

describe('realized gains', () => {
  const { realizedGains } = processTransactions([
    trade('2025-12-01', 'buy', 'WIN', 10, 100),
    trade('2025-12-01', 'buy', 'LOSE', 10, 100),
    trade('2026-01-10', 'sell', 'WIN', 10, 130),
    trade('2026-03-10', 'sell', 'LOSE', 10, 90),
  ]);
  it('sums in TWD, or not at all without a rate', () => {
    expect(sumRealizedTwd(realizedGains, 30)).toBeCloseTo((300 - 100) * 30);
    expect(sumRealizedTwd(realizedGains, null)).toBeNull();
  });
  it('computes win rate and payoff ratio', () => {
    expect(computeRealizedStats(realizedGains, 30)).toMatchObject({ count: 2, winRate: 50, payoffRatio: 3 });
  });
  it('fills months without a sale', () => {
    expect(computeMonthlyRealized(realizedGains, 30, '2026-03-20', 4)).toEqual([
      { month: '2025-12', value: 0 },
      { month: '2026-01', value: 9000 },
      { month: '2026-02', value: 0 },
      { month: '2026-03', value: -3000 },
    ]);
  });
});

it('rebalancing amounts cancel out', () => {
  const rows = computeRebalance({ crypto: 60, us_stock: 40 }, { crypto: 50, us_stock: 50 }, 1000, ['crypto', 'us_stock']);
  expect(rows.map((r) => r.amountTwd)).toEqual([-100, 100]);
});

describe('history series', () => {
  const snapshots = [day('2026-01-01', 100, 80), day('2026-01-04', 120, 80)];
  it('shows missing days as gaps', () => {
    const { values, gains } = historySeries(snapshots, 'total', 'all');
    expect(values.map((p) => p.value)).toEqual([100, null, null, 120]);
    expect(gains.at(-1)!.value).toBeCloseTo(50);
  });
  it('limits the range from the newest day', () => expect(inRange(snapshots, 7)).toHaveLength(2));
});
