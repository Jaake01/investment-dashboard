import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fetchCashLedgerSheet } from '../lib/cashLedger';
import { CsvImportError, fetchAndParseSheet } from '../lib/csv';
import { isDemo } from '../lib/demo';
import { fetchHistory } from '../lib/history';
import { nextFxRate, quoteItemsFor, refreshQuotes } from '../lib/quoteRefresh';
import { usePortfolio } from './PortfolioContext';

export type SourceId = 'holdings' | 'cash' | 'history' | 'quotes';

export interface SourceStatus {
  state: 'off' | 'loading' | 'ok' | 'error';
  error: string;
  updatedAt: string | null; // last success
}

const OFF: SourceStatus = { state: 'off', error: '', updatedAt: null };
const SOURCE_IDS: SourceId[] = ['holdings', 'cash', 'history', 'quotes'];

const MINUTE = 60_000;
const INTERVAL_MS: Record<SourceId, number> = { holdings: 15 * MINUTE, cash: 15 * MINUTE, history: 60 * MINUTE, quotes: MINUTE };
const RETRY_MS = MINUTE;
const TICK_MS = 2_000;

const FALLBACK_ERRORS: Record<SourceId, string> = {
  holdings: '持股 Sheet 同步失敗',
  cash: '現金帳戶讀取失敗',
  history: '歷史資料讀取失敗',
  quotes: '報價更新失敗',
};

interface DataSyncValue {
  status: Record<SourceId, SourceStatus>;
  // Symbols no quote source knows; valued at cost.
  missingQuotes: string[];
  isRefreshing: boolean;
  // Everything, now — including the quota-limited quote fallbacks.
  // Resolves to the errors that came up.
  refreshAll: () => Promise<string[]>;
}

const DataSyncContext = createContext<DataSyncValue | null>(null);

// The one place that fetches data on a schedule. Each source runs when due
// (its interval, or a minute after a failure), right away when its key — what
// it depends on, like the Sheet URL — changes, and never while the tab is
// hidden; it catches up as soon as the tab is visible again.
export function DataSyncProvider({ children }: { children: ReactNode }) {
  const portfolio = usePortfolio();
  const { settings, holdings } = portfolio;
  const [status, setStatus] = useState<Record<SourceId, SourceStatus>>({ holdings: OFF, cash: OFF, history: OFF, quotes: OFF });
  const [missingQuotes, setMissingQuotes] = useState<string[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // '' = nothing to fetch.
  const keys: Record<SourceId, string> = useMemo(() => {
    const items = quoteItemsFor(holdings);
    return {
      holdings: settings.sheetUrl.trim(),
      cash: settings.cashLedgerSheetUrl.trim(),
      history: settings.dailyAssetSheetUrl.trim() || settings.snapshotsUrl.trim(),
      // FX is needed even without a quotable holding, e.g. for a USD balance.
      quotes:
        items.length > 0 || holdings.length > 0 || settings.cashLedgerSheetUrl.trim()
          ? `fx,${items.map((i) => `${i.assetClass}:${i.symbol}`).sort().join(',')}`
          : '',
    };
  }, [holdings, settings.sheetUrl, settings.cashLedgerSheetUrl, settings.dailyAssetSheetUrl, settings.snapshotsUrl]);

  // Runs outlive renders; they read the latest state through this ref, so a
  // result is never applied on top of stale holdings or rates.
  const latest = useRef({ portfolio, keys });
  latest.current = { portfolio, keys };

  const nextDue = useRef<Record<SourceId, number>>({ holdings: 0, cash: 0, history: 0, quotes: 0 });
  const inFlight = useRef<Partial<Record<SourceId, Promise<string>>>>({});

  // Resolves to an error message, or ''.
  const run = useCallback((id: SourceId, manual: boolean): Promise<string> => {
    const key = latest.current.keys[id];
    if (!key || isDemo) return Promise.resolve('');

    const execute = async (): Promise<string> => {
      setStatus((prev) => ({ ...prev, [id]: { ...prev[id], state: 'loading' } }));
      let error = '';
      const isStale = () => latest.current.keys[id] !== key;
      try {
        const { settings: s, holdings: h, prices } = latest.current.portfolio;
        if (id === 'holdings') {
          const { rows, transactions } = await fetchAndParseSheet(key);
          if (!isStale()) latest.current.portfolio.applySheet(rows, transactions);
        } else if (id === 'cash') {
          const balances = await fetchCashLedgerSheet(key);
          if (!isStale()) latest.current.portfolio.applyCashBalances(balances);
        } else if (id === 'history') {
          const history = await fetchHistory(s);
          if (!isStale()) latest.current.portfolio.applyHistory(history);
        } else {
          const result = await refreshQuotes(quoteItemsFor(h), s, prices, { withFallbacks: manual });
          const { portfolio: p } = latest.current;
          // Quotes for since-changed holdings are still good quotes; they're
          // just not complete, and the changed key triggers another pass.
          p.applyQuotes(result.entries, nextFxRate(p.fxRate, result), result.complete && !isStale());
          if (!isStale()) setMissingQuotes(result.missing);
          error = result.errors.join('；');
        }
      } catch (err) {
        error = err instanceof CsvImportError ? err.message : FALLBACK_ERRORS[id];
      }
      if (isStale()) return '';
      nextDue.current[id] = Date.now() + (error ? RETRY_MS : INTERVAL_MS[id]);
      setStatus((prev) => ({
        ...prev,
        [id]: { state: error ? 'error' : 'ok', error, updatedAt: error ? prev[id].updatedAt : new Date().toISOString() },
      }));
      return error;
    };

    // Never two runs of one source at once: a manual refresh waits its turn.
    const previous = inFlight.current[id];
    if (previous && !manual) return previous;
    const promise = (previous ?? Promise.resolve('')).then(execute).finally(() => {
      if (inFlight.current[id] === promise) delete inFlight.current[id];
    });
    inFlight.current[id] = promise;
    return promise;
  }, []);

  const keysOfLastTick = useRef<Record<SourceId, string>>({ holdings: '', cash: '', history: '', quotes: '' });
  const tick = useCallback(() => {
    if (document.hidden) return;
    for (const id of SOURCE_IDS) {
      const key = latest.current.keys[id];
      if (keysOfLastTick.current[id] !== key) {
        // Left for the next tick if a run for the old key is still going.
        if (inFlight.current[id]) continue;
        keysOfLastTick.current[id] = key;
        nextDue.current[id] = 0;
        if (!key) setStatus((prev) => ({ ...prev, [id]: OFF }));
      }
      if (key && !inFlight.current[id] && Date.now() >= nextDue.current[id]) run(id, false);
    }
  }, [run]);

  useEffect(() => {
    if (isDemo) return;
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [tick]);
  useEffect(() => {
    if (!isDemo) tick();
  }, [tick, keys]);

  const refreshAll = useCallback(async () => {
    setIsRefreshing(true);
    try {
      // Sheets first, so a trade just added there gets its quote in this same
      // refresh.
      const sheetErrors = await Promise.all([run('holdings', true), run('cash', true), run('history', true)]);
      await new Promise((resolve) => setTimeout(resolve, 50)); // let the new holdings render
      const quoteError = await run('quotes', true);
      return [...sheetErrors, quoteError].filter(Boolean);
    } finally {
      setIsRefreshing(false);
    }
  }, [run]);

  const value = useMemo(
    () => ({ status, missingQuotes, isRefreshing, refreshAll }),
    [status, missingQuotes, isRefreshing, refreshAll],
  );
  return <DataSyncContext.Provider value={value}>{children}</DataSyncContext.Provider>;
}

export function useDataSync(): DataSyncValue {
  const ctx = useContext(DataSyncContext);
  if (!ctx) throw new Error('useDataSync must be used within a DataSyncProvider');
  return ctx;
}
