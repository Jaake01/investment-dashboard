import { useEffect, useMemo, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { fetchBinanceQuotes } from '../lib/binanceQuotes';
import { carryForward, fetchChartFxRates, fetchChartQuotes } from '../lib/chartQuotes';
import { buildSnapshotInput } from '../lib/snapshotInput';
import type { AssetClass, PriceEntry } from '../types';

const REFRESH_INTERVAL_MS = 60_000;

export interface QuoteAutoRefreshState {
  enabled: boolean; // there are holdings to refresh
  lastUpdatedAt: string | null;
  error: string;
}

// Every quote plus FX once a minute (and once on load), in the background:
// crypto from Binance, stocks and FX from my-chart's worker. Neither needs a
// key. Each pass also records today's snapshot, so 總市值/損益/較昨日/趨勢圖
// all move with it. One pass for everything, so a snapshot never mixes fresh
// crypto with days-old stock prices. Mounted once, in Layout. Skips while the
// tab is hidden and catches up as soon as it's visible again.
export function useQuoteAutoRefresh(): QuoteAutoRefreshState {
  const { holdings, prices, fxRate, cashBalances, applyPriceUpdates, setFxRate, recordCurrentSnapshot } = usePortfolio();
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState('');

  const symbolKey = useMemo(
    () =>
      Array.from(new Set(holdings.filter((h) => h.symbol.trim()).map((h) => `${h.assetClass}:${h.symbol.trim()}`)))
        .sort()
        .join(','),
    [holdings],
  );

  // The interval outlives renders; read the latest state through a ref so a
  // tick never builds a snapshot from stale holdings/prices/FX.
  const latest = useRef({ holdings, prices, fxRate, cashBalances, applyPriceUpdates, setFxRate, recordCurrentSnapshot });
  latest.current = { holdings, prices, fxRate, cashBalances, applyPriceUpdates, setFxRate, recordCurrentSnapshot };

  useEffect(() => {
    if (!symbolKey) return;
    const items = symbolKey.split(',').map((key) => {
      const [assetClass, ...symbol] = key.split(':');
      return { assetClass: assetClass as AssetClass, symbol: symbol.join(':') };
    });
    let cancelled = false;
    let inFlight = false;
    let lastRunMs = 0;

    const run = async () => {
      if (inFlight || document.hidden) return;
      // visibilitychange can fire right after an interval tick.
      if (Date.now() - lastRunMs < REFRESH_INTERVAL_MS - 5_000) return;
      inFlight = true;
      lastRunMs = Date.now();
      try {
        const failures: string[] = [];
        const crypto = items.filter((i) => i.assetClass === 'crypto');
        const [binance, fx] = await Promise.all([
          crypto.length > 0 ? fetchBinanceQuotes(crypto.map((i) => i.symbol)).catch(() => null) : null,
          fetchChartFxRates().catch(() => null),
        ]);
        // Crypto Binance doesn't have (or a Binance outage) goes to the worker.
        const covered = new Set(binance?.entries.map((e) => e.symbol));
        const chart = await fetchChartQuotes(items.filter((i) => i.assetClass !== 'crypto' || !covered.has(i.symbol))).catch(
          () => null,
        );
        if (cancelled) return;
        if (!chart?.complete) failures.push('股票報價');
        if (fx?.usdToTwd === undefined) failures.push('匯率');

        const s = latest.current;
        const entries: PriceEntry[] = [...(binance?.entries ?? []), ...(chart?.entries ?? [])];
        for (const symbol of chart?.idle ?? []) {
          const previous = s.prices[symbol];
          if (previous) entries.push(carryForward(previous));
          else failures.push(`${symbol}（近期無成交，也沒有先前的報價）`);
        }
        if (entries.length > 0) s.applyPriceUpdates(entries);
        const usdToTwd = fx?.usdToTwd ?? s.fxRate?.usdToTwd;
        const jpyToTwd = fx?.jpyToTwd ?? s.fxRate?.jpyToTwd;
        if (fx?.usdToTwd !== undefined) {
          s.setFxRate({ usdToTwd: fx.usdToTwd, jpyToTwd, updatedAt: new Date().toISOString(), source: 'auto' });
        }

        if (failures.length === 0) {
          const merged = { ...s.prices };
          for (const entry of entries) merged[entry.symbol] = entry;
          const snapshot = buildSnapshotInput(s.holdings, merged, s.cashBalances, usdToTwd ?? null, jpyToTwd ?? null);
          if (snapshot) s.recordCurrentSnapshot(snapshot);
          setLastUpdatedAt(new Date().toISOString());
          setError('');
        } else {
          setError(`${failures.join('、')}自動更新失敗，下一分鐘會再試`);
        }
      } finally {
        inFlight = false;
      }
    };

    run();
    const timer = setInterval(run, REFRESH_INTERVAL_MS);
    const onVisible = () => {
      if (!document.hidden) run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [symbolKey]);

  return { enabled: symbolKey.length > 0, lastUpdatedAt, error };
}
