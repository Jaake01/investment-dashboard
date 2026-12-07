import { useEffect, useMemo, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { fetchBinanceQuotes } from '../lib/binanceQuotes';
import { buildSnapshotInput } from '../lib/snapshotInput';
import { useFxRate } from './useFxRate';

const REFRESH_INTERVAL_MS = 60_000;

export interface CryptoAutoRefreshState {
  enabled: boolean; // there are crypto holdings to refresh
  lastUpdatedAt: string | null;
  error: string;
}

// Crypto quotes from Binance once a minute (and once on load), in the
// background. Binance's public market data needs no key and has no daily
// quota, so unlike stocks this costs nothing. Each pass also records today's
// snapshot, so 總市值/損益/較昨日/趨勢圖 all move with it — the same things
// the manual refresh updates. Mounted once, in Layout. Skips while the tab
// is hidden and catches up as soon as it's visible again.
export function useCryptoAutoRefresh(): CryptoAutoRefreshState {
  const { holdings, prices, cashBalances, applyPriceUpdates, recordCurrentSnapshot } = usePortfolio();
  const { effectiveUsdToTwd, effectiveJpyToTwd } = useFxRate();
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState('');

  const symbolKey = useMemo(
    () =>
      Array.from(new Set(holdings.filter((h) => h.assetClass === 'crypto').map((h) => h.symbol.trim()).filter(Boolean)))
        .sort()
        .join(','),
    [holdings],
  );

  // The interval outlives renders; read the latest state through a ref so a
  // tick never builds a snapshot from stale holdings/prices/FX.
  const latest = useRef({ holdings, prices, cashBalances, effectiveUsdToTwd, effectiveJpyToTwd, applyPriceUpdates, recordCurrentSnapshot });
  latest.current = { holdings, prices, cashBalances, effectiveUsdToTwd, effectiveJpyToTwd, applyPriceUpdates, recordCurrentSnapshot };

  useEffect(() => {
    if (!symbolKey) return;
    const symbols = symbolKey.split(',');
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
        const { entries } = await fetchBinanceQuotes(symbols);
        if (cancelled || entries.length === 0) return;
        const s = latest.current;
        s.applyPriceUpdates(entries);
        const merged = { ...s.prices };
        for (const entry of entries) merged[entry.symbol] = entry;
        const snapshot = buildSnapshotInput(s.holdings, merged, s.cashBalances, s.effectiveUsdToTwd, s.effectiveJpyToTwd);
        if (snapshot) s.recordCurrentSnapshot(snapshot);
        setLastUpdatedAt(new Date().toISOString());
        setError('');
      } catch {
        if (!cancelled) setError('加密貨幣報價（Binance）讀取失敗，下一分鐘會再試');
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
