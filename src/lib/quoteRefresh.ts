import type { FxRate, Holding, PriceEntry, Settings } from '../types';
import { fetchBinanceQuotes } from './binanceQuotes';
import { carryForward, fetchChartFxRates, fetchChartQuotes, isCurrencyCode } from './chartQuotes';
import { CsvImportError } from './csv';
import { fetchPriceHistorySheet, lookupQuote } from './priceHistorySheet';
import { looksLikeTwSymbol } from './symbolClass';

export interface QuoteRefreshResult {
  entries: PriceEntry[];
  usdToTwd?: number;
  jpyToTwd?: number;
  // Symbols no source had a price for.
  missing: string[];
  // Nothing failed temporarily, i.e. the prices really are today's. When
  // false, today's snapshot must not be recorded: it would file an old price
  // under today's date.
  complete: boolean;
  errors: string[];
}

export interface QuoteItem {
  symbol: string;
  assetClass: Holding['assetClass'];
}

export function quoteItemsFor(holdings: Holding[]): QuoteItem[] {
  const bySymbol = new Map<string, QuoteItem>();
  for (const { symbol: raw, assetClass } of holdings) {
    const symbol = raw.trim();
    if (symbol && !isCurrencyCode(symbol) && !bySymbol.has(symbol)) bySymbol.set(symbol, { symbol, assetClass });
  }
  return Array.from(bySymbol.values());
}

// One pass over every quote plus FX, so a snapshot never mixes fresh crypto
// with days-old stock prices. Crypto comes from Binance, stocks and FX from
// my-chart's worker — both free, without a key, fine to call every minute.
// `withFallbacks` (the refresh button) also tries the 股價歷史 Sheet.
export async function refreshQuotes(
  items: QuoteItem[],
  settings: Settings,
  prices: Record<string, PriceEntry>, // the last known ones
  { withFallbacks }: { withFallbacks: boolean },
): Promise<QuoteRefreshResult> {
  const entries: PriceEntry[] = [];
  const errors: string[] = [];
  let missing = items;
  const take = (found: PriceEntry[]) => {
    entries.push(...found);
    const covered = new Set(found.map((e) => e.symbol));
    missing = missing.filter((i) => !covered.has(i.symbol));
  };

  const crypto = items.filter((i) => i.assetClass === 'crypto');
  const [binance, fx] = await Promise.all([
    crypto.length > 0 ? fetchBinanceQuotes(crypto.map((i) => i.symbol)).catch(() => null) : null,
    fetchChartFxRates().catch((): Awaited<ReturnType<typeof fetchChartFxRates>> => ({})),
  ]);
  if (binance) take(binance.entries);

  // Crypto Binance doesn't have (or a Binance outage) goes to the worker too.
  let chartComplete = true;
  let idle: string[] = [];
  if (missing.length > 0) {
    const chart = await fetchChartQuotes(missing).catch(() => null);
    chartComplete = chart?.complete ?? false;
    if (chart) take(chart.entries);
    idle = chart?.idle ?? [];
  }

  if (withFallbacks) {
    // TW symbols only: the Sheet is written once a day (~06:36 台灣時間), so for
    // US symbols its latest row can still be the close before last. Matched by
    // symbol, not class — a TW ETF tracked under 現金 is still TW-listed.
    if (settings.priceHistorySheetUrl.trim() && missing.some((i) => looksLikeTwSymbol(i.symbol))) {
      try {
        const quotes = await fetchPriceHistorySheet(settings.priceHistorySheetUrl);
        const updatedAt = new Date().toISOString();
        take(
          missing.flatMap(({ symbol }) => {
            const quote = looksLikeTwSymbol(symbol) ? lookupQuote(quotes, symbol) : undefined;
            return quote ? [{ symbol, ...quote, updatedAt }] : [];
          }),
        );
      } catch (err) {
        errors.push(err instanceof CsvImportError ? err.message : '股價歷史 Sheet 讀取失敗');
      }
    }
  }

  // No recent trade and nothing in the Sheet: the last known price stands.
  take(missing.flatMap(({ symbol }) => (idle.includes(symbol) && prices[symbol] ? [carryForward(prices[symbol])] : [])));

  // Valued at cost if there's no last price either; not something to record.
  const idleUnpriced = missing.filter((i) => idle.includes(i.symbol));
  for (const { symbol } of idleUnpriced) errors.push(`${symbol}：近期無成交，也沒有先前的報價`);
  const stocksCovered = (chartComplete && idleUnpriced.length === 0) || missing.length === 0;
  if (!chartComplete && missing.length > 0) errors.push('股票報價暫時無法更新');
  const { usdToTwd, jpyToTwd } = fx;
  if (usdToTwd === undefined) errors.push('匯率暫時無法更新');
  return {
    entries,
    usdToTwd,
    jpyToTwd,
    missing: missing.map((i) => i.symbol),
    complete: stocksCovered && usdToTwd !== undefined,
    errors,
  };
}

// A rate that couldn't be fetched keeps its last known value.
export function nextFxRate(current: FxRate | null, result: QuoteRefreshResult): FxRate | null {
  if (result.usdToTwd === undefined && result.jpyToTwd === undefined) return current;
  const usdToTwd = result.usdToTwd ?? current?.usdToTwd;
  if (usdToTwd === undefined) return current;
  return { usdToTwd, jpyToTwd: result.jpyToTwd ?? current?.jpyToTwd, updatedAt: new Date().toISOString(), source: 'auto' };
}
