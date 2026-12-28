import { useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { getProvider, PriceFetchError } from '../lib/priceProviders';
import { CsvImportError } from '../lib/csv';
import { fetchPriceHistorySheet, lookupQuote } from '../lib/priceHistorySheet';
import { fetchBinanceQuotes } from '../lib/binanceQuotes';
import { carryForward, fetchChartQuotes } from '../lib/chartQuotes';
import { looksLikeTwSymbol } from '../lib/symbolClass';
import { buildSnapshotInput } from '../lib/snapshotInput';
import { useFxRate } from './useFxRate';
import { activeApiKeyFor, type PriceEntry } from '../types';

// Twelve Data paces itself internally now (see the shared throttle in
// lib/priceProviders/twelvedata.ts, which also covers useFxRate's calls) —
// pacing it again here on top of that would just double the wait for no
// reason. Finnhub has no such shared throttle, so it still paces itself here.
const REQUEST_DELAY_MS: Record<string, number> = {
  finnhub: 250,
  twelvedata: 0,
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The 「立即刷新報價」 button (RefreshControl): fetches every holding's quote
// once and records today's snapshot. Stocks come from my-chart's quote worker,
// with the 股價歷史 Sheet (TW only) and Twelve Data/Finnhub as fallbacks;
// crypto from Binance. Both also refresh once a minute in the background
// (useQuoteAutoRefresh), without the fallbacks.
export function usePrices() {
  const { holdings, settings, prices, cashBalances, applyPriceUpdates, recordCurrentSnapshot } = usePortfolio();
  const { effectiveUsdToTwd, effectiveJpyToTwd } = useFxRate();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // A refresh can run for minutes (Twelve Data pacing); by the time it
  // records the snapshot, crypto has likely moved on (applied right away
  // below, and by useQuoteAutoRefresh every minute). Reading prices through
  // this ref picks those up instead of the click-time `prices`.
  const pricesRef = useRef(prices);
  pricesRef.current = prices;

  const refreshPrices = async () => {
    const allSymbols = Array.from(new Set(holdings.map((h) => h.symbol.trim()).filter((symbol) => symbol.length > 0)));
    if (allSymbols.length === 0) {
      setErrors([]);
      return;
    }

    setIsRefreshing(true);
    setErrors([]);
    const fetchedEntries: PriceEntry[] = [];
    const fetchErrors: string[] = [];

    // Crypto first, from Binance in one request. Anything Binance has no
    // USDT pair for (or a Binance outage) falls through to the provider.
    const cryptoSymbols = allSymbols.filter((symbol) =>
      holdings.some((h) => h.symbol.trim() === symbol && h.assetClass === 'crypto'),
    );
    let staleSymbols = allSymbols;
    let cryptoEntries: PriceEntry[] = [];
    if (cryptoSymbols.length > 0) {
      try {
        const { entries } = await fetchBinanceQuotes(cryptoSymbols);
        // Shown right away rather than after the stock loop below, which
        // Twelve Data's 8s-per-request pacing can stretch to minutes.
        if (entries.length > 0) applyPriceUpdates(entries);
        cryptoEntries = entries;
        const covered = new Set(entries.map((e) => e.symbol));
        staleSymbols = allSymbols.filter((symbol) => !covered.has(symbol));
      } catch {
        // Leave crypto to the provider below.
      }
    }

    let remainingSymbols = staleSymbols;
    let chartComplete = true;
    let idleSymbols: string[] = [];
    if (remainingSymbols.length > 0) {
      try {
        const { entries, idle, complete } = await fetchChartQuotes(
          remainingSymbols.map((symbol) => ({
            symbol,
            assetClass: holdings.find((h) => h.symbol.trim() === symbol)?.assetClass,
          })),
        );
        chartComplete = complete;
        idleSymbols = idle;
        fetchedEntries.push(...entries);
        const covered = new Set(entries.map((e) => e.symbol));
        remainingSymbols = remainingSymbols.filter((symbol) => !covered.has(symbol));
      } catch {
        chartComplete = false;
        fetchErrors.push('my-chart 報價服務無法連線，改試備援來源');
      }
    }

    // Fallback for TW symbols: the GAS-maintained 股價歷史 Sheet, since
    // Finnhub/Twelve Data's free tiers don't reliably cover TWSE. Never used
    // for US symbols: it's written once a day (~06:36 台灣時間), so until then
    // its latest row is still the close before last. Matched by symbol, not
    // assetClass, since a TW high-dividend ETF tracked under 現金 is still
    // TW-listed.
    if (settings.priceHistorySheetUrl.trim() && remainingSymbols.some(looksLikeTwSymbol)) {
      try {
        const twQuotes = await fetchPriceHistorySheet(settings.priceHistorySheetUrl);
        remainingSymbols = remainingSymbols.filter((symbol) => {
          const quote = looksLikeTwSymbol(symbol) ? lookupQuote(twQuotes, symbol) : undefined;
          if (quote !== undefined) {
            fetchedEntries.push({ symbol, price: quote.price, changePercent: quote.changePercent, updatedAt: new Date().toISOString() });
            return false;
          }
          return true;
        });
      } catch (err) {
        fetchErrors.push(err instanceof CsvImportError ? err.message : '股價歷史 Sheet 讀取失敗');
      }
    }

    // No recent trade and nothing in the Sheet: the last known price stands.
    remainingSymbols = remainingSymbols.filter((symbol) => {
      const previous = idleSymbols.includes(symbol) ? pricesRef.current[symbol] : undefined;
      if (previous) fetchedEntries.push(carryForward(previous));
      return !previous;
    });

    if (remainingSymbols.length > 0) {
      const provider = getProvider(settings.priceProvider);
      const apiKey = activeApiKeyFor(settings);
      if (!provider) {
        fetchErrors.push(`${remainingSymbols.join('、')}：抓不到報價，且未設定備援報價來源`);
      } else if (!apiKey.trim()) {
        fetchErrors.push(`${remainingSymbols.join('、')}：抓不到報價，且備援報價來源未填 API key`);
      } else {
        const delay = REQUEST_DELAY_MS[provider.id] ?? 1000;
        for (let i = 0; i < remainingSymbols.length; i++) {
          const symbol = remainingSymbols[i];
          const assetClass = holdings.find((h) => h.symbol.trim() === symbol)?.assetClass;
          try {
            const { price, changePercent } = await provider.fetchQuote(symbol, apiKey, assetClass);
            fetchedEntries.push({ symbol, price, changePercent, updatedAt: new Date().toISOString() });
          } catch (err) {
            fetchErrors.push(err instanceof PriceFetchError ? err.message : `${symbol}：報價失敗`);
          }
          if (i < remainingSymbols.length - 1) {
            await sleep(delay);
          }
        }
      }
    }

    if (fetchedEntries.length > 0) applyPriceUpdates(fetchedEntries);
    // Not when stock quotes failed and no fallback covered them: that would
    // file an old price under today's date.
    const idleUnpriced = remainingSymbols.some((s) => idleSymbols.includes(s) && !fetchedEntries.some((e) => e.symbol === s));
    const allStocksQuoted = (chartComplete && !idleUnpriced) || fetchedEntries.length === staleSymbols.length;
    if (allStocksQuoted && (fetchedEntries.length > 0 || cryptoEntries.length > 0)) {
      const mergedPrices = { ...pricesRef.current };
      // If nothing re-rendered since the crypto quotes were applied (no
      // stock fetch in between), the ref doesn't have them yet.
      for (const entry of cryptoEntries) {
        const current = mergedPrices[entry.symbol];
        if (!current || current.updatedAt < entry.updatedAt) mergedPrices[entry.symbol] = entry;
      }
      for (const entry of fetchedEntries) {
        mergedPrices[entry.symbol] = entry;
      }
      const snapshot = buildSnapshotInput(holdings, mergedPrices, cashBalances, effectiveUsdToTwd, effectiveJpyToTwd);
      if (snapshot) recordCurrentSnapshot(snapshot);
    }

    // Deduped — a flat-rate-limit failure (see twelvedata.ts's 429 handling)
    // throws the exact same message for every stale symbol in this refresh,
    // which would otherwise show as N near-identical entries instead of one
    // recognizable line.
    setErrors(Array.from(new Set(fetchErrors)));
    setIsRefreshing(false);
  };

  return { refreshPrices, isRefreshing, errors };
}
