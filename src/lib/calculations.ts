import type { AssetClass, Currency, Holding, PriceEntry } from '../types';
import { CURRENCY_FOR_ASSET_CLASS } from '../types';
import { looksLikeTwSymbol } from './symbolClass';

// 現金 defaults to TWD, but if the symbol doesn't look like a TW ticker, it's
// almost certainly a USD-denominated holding someone tracks under 現金 for
// grouping purposes (STRC, or a plain "USD" balance) — auto-detected so no
// manual currency setting is needed. Other classes have a fixed currency.
export function currencyFor(holding: Pick<Holding, 'symbol' | 'assetClass'>): Currency {
  const { symbol, assetClass } = holding;
  if (assetClass === 'cash' && symbol && symbol !== 'TWD' && !looksLikeTwSymbol(symbol)) return 'USD';
  return CURRENCY_FOR_ASSET_CLASS[assetClass];
}

export interface HoldingMetrics {
  holding: Holding;
  currentPrice: number;
  priceIsLive: boolean;
  marketValue: number;
  costValue: number;
  gainLoss: number;
  gainLossPct: number;
}

export function currentPriceFor(holding: Holding, prices: Record<string, PriceEntry>): { price: number; isLive: boolean } {
  const entry = holding.symbol ? prices[holding.symbol] : undefined;
  if (entry) return { price: entry.price, isLive: true };
  return { price: holding.avgCost, isLive: false };
}

export function computeHoldingMetrics(holding: Holding, prices: Record<string, PriceEntry>): HoldingMetrics {
  const { price, isLive } = currentPriceFor(holding, prices);
  const marketValue = holding.shares * price;
  const costValue = holding.shares * holding.avgCost;
  const gainLoss = marketValue - costValue;
  return {
    holding,
    currentPrice: price,
    priceIsLive: isLive,
    marketValue,
    costValue,
    gainLoss,
    gainLossPct: costValue !== 0 ? (gainLoss / costValue) * 100 : 0,
  };
}

export function convertToTwd(nativeValue: number, currency: Currency, usdToTwd: number | null): number | null {
  if (currency === 'TWD') return nativeValue;
  return usdToTwd === null ? null : nativeValue * usdToTwd;
}

// Unrealized gain/loss as a percent of cost — null if there's no cost basis
// to divide by (not yet recorded, or a zero-cost position).
export function computeGainPct(value: number, cost: number | null | undefined): number | null {
  if (cost === null || cost === undefined || cost === 0) return null;
  return ((value - cost) / cost) * 100;
}

function sumBy<K extends string>(
  metrics: HoldingMetrics[],
  keyOf: (m: HoldingMetrics) => K | '',
  valueOf: (m: HoldingMetrics) => number,
): Partial<Record<K, number>> {
  const map: Partial<Record<K, number>> = {};
  for (const m of metrics) {
    const key = keyOf(m);
    if (m.marketValue <= 0 || !key) continue;
    map[key] = (map[key] ?? 0) + valueOf(m);
  }
  return map;
}

export interface MetricsTotals {
  totalValue: number;
  totalCost: number;
  classValues: Partial<Record<AssetClass, number>>;
  classCostValues: Partial<Record<AssetClass, number>>;
  symbolValues: Record<string, number>;
  symbolCostValues: Record<string, number>;
}

// The figures a daily snapshot stores: totals in TWD, the rest in each class's
// native currency — except 現金, which can mix TWD and USD holdings and so is
// always in TWD.
export function computeSnapshotTotals(metrics: HoldingMetrics[], usdToTwd: number): MetricsTotals {
  const twd = (value: number, m: HoldingMetrics) => convertToTwd(value, currencyFor(m.holding), usdToTwd)!;
  const classValue = (value: number, m: HoldingMetrics) => (m.holding.assetClass === 'cash' ? twd(value, m) : value);
  const classOf = (m: HoldingMetrics) => m.holding.assetClass;
  const symbolOf = (m: HoldingMetrics) => m.holding.symbol;
  return {
    totalValue: metrics.reduce((sum, m) => sum + twd(m.marketValue, m), 0),
    totalCost: metrics.reduce((sum, m) => sum + twd(m.costValue, m), 0),
    classValues: sumBy(metrics, classOf, (m) => classValue(m.marketValue, m)),
    classCostValues: sumBy(metrics, classOf, (m) => classValue(m.costValue, m)),
    symbolValues: sumBy(metrics, symbolOf, (m) => m.marketValue) as Record<string, number>,
    symbolCostValues: sumBy(metrics, symbolOf, (m) => m.costValue) as Record<string, number>,
  };
}
