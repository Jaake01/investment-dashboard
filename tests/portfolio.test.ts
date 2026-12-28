import { describe, expect, it } from 'vitest';
import { mergeImportedHoldings, reconcileWithCloud } from '../src/lib/holdings';
import { buildPortfolioView, snapshotFromView } from '../src/lib/portfolioView';
import { processTransactions } from '../src/lib/transactions';
import { withToday } from '../src/lib/snapshots';
import { FX, TODAY, holding, price, trade } from './helpers';

describe('processTransactions', () => {
  it('averages buys and realizes sells against the average', () => {
    const { holdings, realizedGains } = processTransactions([
      trade('2026-01-01', 'buy', 'A', 10, 100),
      trade('2026-01-11', 'buy', 'A', 10, 200),
      trade('2026-01-21', 'sell', 'A', 5, 180),
    ]);
    expect(holdings).toMatchObject([{ symbol: 'A', shares: 15, avgCost: 150 }]);
    expect(realizedGains).toMatchObject([{ shares: 5, realizedPnl: 150, returnPct: 20, holdingDays: 20 }]);
  });
  it('sorts by date first', () => {
    const { holdings, oversold } = processTransactions([trade('2026-02-01', 'sell', 'A', 5, 10), trade('2026-01-01', 'buy', 'A', 8, 10)]);
    expect(holdings[0].shares).toBe(3);
    expect(oversold).toEqual([]);
  });
  it('drops what is only left over from rounding', () => {
    const { holdings } = processTransactions([
      { ...trade('2026-01-01', 'buy', 'A', 1, 333.33), amount: 1000 },
      { ...trade('2026-01-02', 'sell', 'A', 1, 340), amount: 1020.01 },
    ]);
    expect(holdings).toEqual([]);
  });
  it('restarts the average after selling out', () => {
    const { holdings } = processTransactions([
      trade('2026-01-01', 'buy', 'A', 10, 100),
      trade('2026-01-02', 'sell', 'A', 10, 110),
      trade('2026-01-03', 'buy', 'A', 10, 50),
    ]);
    expect(holdings).toMatchObject([{ shares: 10, avgCost: 50 }]);
  });
  it('reports selling more than was held, and only realizes the held part', () => {
    const { realizedGains, oversold, holdings } = processTransactions([trade('2026-01-01', 'buy', 'A', 10, 100), trade('2026-01-02', 'sell', 'A', 15, 100)]);
    expect(realizedGains[0].shares).toBe(10);
    expect(oversold).toEqual([{ date: '2026-01-02', symbol: 'A', missingShares: 5 }]);
    expect(holdings).toEqual([]);
  });
});

describe('buildPortfolioView', () => {
  const holdings = [holding('2330', 'tw_stock', 100, 900), holding('AAPL', 'us_stock', 10, 100), holding('STRC', 'cash', 1, 100)];
  const prices = { ...price('2330', 1000, 800), ...price('AAPL', 110, 100) };

  it('converts everything to TWD', () => {
    const view = buildPortfolioView(holdings, prices, { TWD: 4000, USD: 100 }, FX, TODAY);
    // 100,000 + 33,000 + STRC at cost 3,000 + ledger 7,000
    expect(view.totalTwd).toBeCloseTo(143_000);
    expect(view.gainTwd).toBeCloseTo(13_000);
    expect(view.dayGainTwd).toBeCloseTo(20_000 + 3_000);
    expect(view.dayPct).toBeCloseTo((23_000 / 120_000) * 100);
    expect(view.usdExposure).toBeCloseTo((39_000 / 143_000) * 100);
    expect(view.classes.reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(100);
    // 現金 mixes a USD security with the ledger, so it is in TWD.
    expect(view.classes.find((c) => c.assetClass === 'cash')!.value).toBeCloseTo(10_000);
  });
  it('shows no day change for a quote from an earlier day, or without a previous close', () => {
    expect(buildPortfolioView(holdings, prices, {}, FX, '2026-01-02').dayGainTwd).toBeNull();
    expect(buildPortfolioView(holdings, price('AAPL', 110), {}, FX, TODAY).dayGainTwd).toBeNull();
  });
  it('has no total rather than a wrong one without a rate', () => {
    const view = buildPortfolioView(holdings, prices, {}, null);
    expect(view.totalTwd).toBeNull();
    expect(snapshotFromView(view, null, '2026-01-01')).toBeNull();
  });
  it('needs no rate when nothing is in USD', () => {
    const view = buildPortfolioView([holdings[0]], prices, {}, null);
    expect(view.totalTwd).toBe(100_000);
    expect(snapshotFromView(view, null, '2026-01-01')).toMatchObject({ totalValue: 100_000, classValues: { tw_stock: 100_000 } });
  });
  it('lists ledger currencies it cannot convert', () => {
    expect(buildPortfolioView([], {}, { TWD: 10, EUR: 5 }, FX)).toMatchObject({ totalTwd: 10, missingRates: ['EUR'] });
  });
  it('lets the live value replace a stored row for today', () => {
    const live = snapshotFromView(buildPortfolioView(holdings, prices, {}, FX), 30, '2026-01-02')!;
    const history = [{ date: '2026-01-01', totalValue: 1 }, { date: '2026-01-02', totalValue: 2 }];
    expect(withToday(history, live).map((s) => s.totalValue)).toEqual([1, live.totalValue]);
    expect(withToday(history, null)).toBe(history);
  });
});

describe('mergeImportedHoldings', () => {
  const row = { symbol: 'A', shares: 5, avgCost: 10, assetClass: 'us_stock' as const };
  it('updates, adds, removes sold positions and leaves manual ones alone', () => {
    const current = [
      holding('A', 'us_stock', 3, 10, { source: 'import' }),
      holding('SOLD', 'us_stock', 1, 1, { source: 'import' }),
      holding('MINE', 'us_stock', 1, 1),
    ];
    const { next, changed, removedIds } = mergeImportedHoldings(current, [row, { ...row, symbol: 'NEW' }]);
    expect(next.map((h) => [h.symbol, h.shares])).toEqual([['A', 5], ['MINE', 1], ['NEW', 5]]);
    expect(next[0].id).toBe('id-A');
    expect(changed.map((h) => h.symbol)).toEqual(['A', 'NEW']);
    expect(removedIds).toEqual(['id-SOLD']);
  });
  it('writes nothing when nothing changed, and drops duplicates', () => {
    const same = holding('A', 'us_stock', 5, 10, { source: 'import' });
    const { next, changed, removedIds } = mergeImportedHoldings([same, { ...same, id: 'copy' }], [row]);
    expect(next).toEqual([same]);
    expect(changed).toEqual([]);
    expect(removedIds).toEqual(['copy']);
  });
});

describe('reconcileWithCloud', () => {
  it('keeps local entries without duplicating what the Sheet imported on another device', () => {
    const remote = [
      holding('A', 'us_stock', 1, 1, { id: 'r1', source: 'import' }),
      holding('A', 'us_stock', 1, 1, { id: 'r2', source: 'import' }),
    ];
    const local = [holding('A', 'us_stock', 1, 1, { id: 'l1', source: 'import' }), holding('MINE', 'us_stock', 1, 1)];
    const { next, toUpload, duplicateIds } = reconcileWithCloud(local, remote);
    expect(next.map((h) => h.id)).toEqual(['r1', 'id-MINE']);
    expect(toUpload.map((h) => h.id)).toEqual(['id-MINE']);
    expect(duplicateIds).toEqual(['r2']);
  });
});
