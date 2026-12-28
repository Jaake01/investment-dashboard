import type { AssetClass, FxRate, Holding, PriceEntry, Transaction, TransactionAction } from '../src/types';

export const TODAY = '2026-01-01';
export const FX: FxRate = { usdToTwd: 30, jpyToTwd: 0.2, updatedAt: '2026-01-01T00:00:00Z', source: 'auto' };

export function holding(symbol: string, assetClass: AssetClass, shares: number, avgCost: number, rest: Partial<Holding> = {}): Holding {
  return { id: `id-${symbol}`, symbol, assetClass, shares, avgCost, source: 'manual', ...rest };
}

export function price(symbol: string, value: number, previousClose?: number): Record<string, PriceEntry> {
  return { [symbol]: { symbol, price: value, previousClose, updatedAt: `${TODAY}T01:00:00Z` } };
}

export function trade(date: string, action: TransactionAction, symbol: string, shares: number, at: number, assetClass: AssetClass = 'us_stock'): Transaction {
  return { date, action, symbol, assetClass, price: at, amount: shares * at };
}
