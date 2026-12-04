import { useEffect, useMemo, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { fetchFinnhubQuote } from '../lib/priceProviders/finnhub';
import { PriceFetchError } from '../lib/priceProviders';
import type { PriceEntry } from '../types';

const REFRESH_INTERVAL_MS = 60_000;
// Finnhub's free tier allows 60 calls/minute with no daily cap, so a
// once-a-minute pass over a typical US-stock list fits comfortably — unlike
// Twelve Data's 8/minute + 800/day, which a 15-symbol list would exhaust in
// under an hour. Spacing keeps bursts polite.
const REQUEST_DELAY_MS = 250;

export type UsStockRefreshStatus =
  | { kind: 'off' }
  | { kind: 'closed'; lastUpdatedAt: string | null }
  | { kind: 'active'; lastUpdatedAt: string | null; isFetching: boolean };

const etFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// NYSE/NASDAQ regular session, 9:30–16:00 America/New_York, Mon–Fri.
// Exchange holidays aren't modelled: on those days the quote just doesn't
// move, which costs a few free Finnhub calls and nothing else.
export function isUsMarketOpen(date = new Date()): boolean {
  const parts = Object.fromEntries(etFormatter.formatToParts(date).map((p) => [p.type, p.value]));
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false;
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Once-a-minute US-stock quotes via Finnhub while the US market is open and
// the page is visible. Mounted once, in Layout. Runs whenever a Finnhub key
// is saved, regardless of which provider 即時報價 API is set to — the manual
// refresh button keeps working as before. Like the crypto stream, it never
// writes today's snapshot; only the manual refresh does.
export function useUsStockAutoRefresh(): { status: UsStockRefreshStatus; error: string } {
  const { holdings, settings, applyPriceUpdates } = usePortfolio();
  const apiKey = settings.finnhubApiKey.trim();
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [marketOpen, setMarketOpen] = useState(() => isUsMarketOpen());
  const [error, setError] = useState('');

  const symbolKey = useMemo(
    () =>
      Array.from(new Set(holdings.filter((h) => h.assetClass === 'us_stock').map((h) => h.symbol.trim()).filter(Boolean)))
        .sort()
        .join(','),
    [holdings],
  );

  const applyRef = useRef(applyPriceUpdates);
  applyRef.current = applyPriceUpdates;

  useEffect(() => {
    if (!apiKey || !symbolKey) return;
    const symbols = symbolKey.split(',');
    let cancelled = false;
    let inFlight = false;
    let lastFetchMs = 0;

    const run = async () => {
      const open = isUsMarketOpen();
      setMarketOpen(open);
      // One pass on load even when closed, so the dashboard opens on the
      // latest close rather than whatever was cached; after that, only
      // while the market is open.
      if (inFlight || document.hidden || (!open && lastFetchMs !== 0)) return;
      if (Date.now() - lastFetchMs < REFRESH_INTERVAL_MS - 5_000) return;
      inFlight = true;
      lastFetchMs = Date.now();
      setIsFetching(true);
      const entries: PriceEntry[] = [];
      const errors: string[] = [];
      for (let i = 0; i < symbols.length && !cancelled; i++) {
        const symbol = symbols[i];
        try {
          const { price, changePercent } = await fetchFinnhubQuote(symbol, apiKey, 'us_stock');
          entries.push({ symbol, price, changePercent, updatedAt: new Date().toISOString() });
        } catch (err) {
          errors.push(err instanceof PriceFetchError ? err.message : `${symbol}：報價失敗`);
        }
        if (i < symbols.length - 1) await sleep(REQUEST_DELAY_MS);
      }
      inFlight = false;
      if (cancelled) return;
      if (entries.length > 0) {
        applyRef.current(entries);
        setLastUpdatedAt(new Date().toISOString());
      }
      // Every symbol failing the same way (bad key, HTTP 429) would otherwise
      // repeat once per symbol.
      setError(Array.from(new Set(errors)).slice(0, 3).join('；'));
      setIsFetching(false);
    };

    run();
    const timer = setInterval(run, REFRESH_INTERVAL_MS);
    // A hidden tab skips its ticks; catch up as soon as it's visible again.
    const onVisible = () => {
      if (!document.hidden) run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      setIsFetching(false);
    };
  }, [apiKey, symbolKey]);

  if (!apiKey || !symbolKey) return { status: { kind: 'off' }, error: '' };
  if (!marketOpen) return { status: { kind: 'closed', lastUpdatedAt }, error };
  return { status: { kind: 'active', lastUpdatedAt, isFetching }, error };
}
