import { useEffect, useMemo, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { binanceBaseSymbol, openBinanceTickerStream, type StreamStatus } from '../lib/binanceStream';
import type { PriceEntry } from '../types';

// Ticks arrive ~1/s per symbol; each applyPriceUpdates re-renders the whole
// dashboard and rewrites `prices` to localStorage, so ticks are buffered and
// applied in one batch at this cadence instead.
const FLUSH_INTERVAL_MS = 2_000;

// Live crypto quotes over Binance's WebSocket. Mounted once, in Layout, so it
// runs regardless of which tab is open. Everything derived from `prices`
// (總市值, 損益, 配置圖, 幣別分布…) follows automatically. Today's snapshot is
// deliberately NOT written from here — only the manual refresh records it,
// so the trend history isn't rewritten every couple of seconds.
export function useCryptoLivePrices(): StreamStatus {
  const { holdings, applyPriceUpdates } = usePortfolio();
  const [status, setStatus] = useState<StreamStatus>('idle');

  // Stable string key, so editing an unrelated holding (or a crypto
  // holding's share count) doesn't tear down and reopen the socket.
  const symbolKey = useMemo(() => {
    const pairs = new Set<string>();
    for (const h of holdings) {
      if (h.assetClass !== 'crypto') continue;
      const symbol = h.symbol.trim();
      const base = binanceBaseSymbol(symbol);
      if (base) pairs.add(`${symbol}=${base}`);
    }
    return Array.from(pairs).sort().join(',');
  }, [holdings]);

  const applyRef = useRef(applyPriceUpdates);
  applyRef.current = applyPriceUpdates;

  useEffect(() => {
    if (!symbolKey) {
      setStatus('idle');
      return;
    }
    const symbolMap = new Map(symbolKey.split(',').map((pair) => pair.split('=') as [string, string]));
    const pending = new Map<string, PriceEntry>();
    const flushTimer = setInterval(() => {
      if (pending.size === 0) return;
      const entries = Array.from(pending.values());
      pending.clear();
      applyRef.current(entries);
    }, FLUSH_INTERVAL_MS);
    const close = openBinanceTickerStream(symbolMap, (entry) => pending.set(entry.symbol, entry), setStatus);
    return () => {
      clearInterval(flushTimer);
      close();
    };
  }, [symbolKey]);

  return status;
}
