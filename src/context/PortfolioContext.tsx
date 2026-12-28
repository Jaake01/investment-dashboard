import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FxRate, Holding, ImportedHoldingRow, PriceEntry, Settings, Snapshot, Transaction } from '../types';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useCloudSync, type SyncStatus } from '../hooks/useCloudSync';
import type { Backup } from '../lib/backup';
import { todayDateString } from '../lib/dates';
import { createDemoData, isDemo } from '../lib/demo';
import { mergeImportedHoldings } from '../lib/holdings';
import { newId } from '../lib/id';
import { buildPortfolioView, snapshotFromView, type PortfolioView } from '../lib/portfolioView';
import { DEFAULT_SETTINGS, hasRemovedSettings, normalizeSettings, withoutRemovedSettings } from '../lib/settings';
import { upsertSnapshot, withToday } from '../lib/snapshots';
import { storageKey } from '../lib/storage';
import { processTransactions, type ProcessedTransactions } from '../lib/transactions';

export type NewHoldingInput = Omit<Holding, 'id' | 'source'>;

interface PortfolioContextValue {
  holdings: Holding[];
  settings: Settings;
  prices: Record<string, PriceEntry>;
  fxRate: FxRate | null;
  usdToTwd: number | null;
  transactions: Transaction[];
  // Everything below is derived from the above.
  view: PortfolioView;
  snapshots: Snapshot[]; // past days, plus today once quotes are fresh
  processed: ProcessedTransactions; // realized gains etc. from `transactions`
  localHistory: Snapshot[];

  syncStatus: SyncStatus;
  syncError: string | null;

  addHolding: (input: NewHoldingInput) => void;
  updateHolding: (id: string, patch: Partial<NewHoldingInput>) => void;
  deleteHolding: (id: string) => void;
  restoreHolding: (holding: Holding) => void;
  setSettings: (patch: Partial<Settings>) => void;
  restoreBackup: (backup: Backup) => void;

  // For the data sync (DataSyncContext) only.
  applySheet: (rows: ImportedHoldingRow[], transactions: Transaction[] | null) => void;
  applyQuotes: (entries: PriceEntry[], fxRate: FxRate | null, complete: boolean) => void;
  applyCashBalances: (balances: Record<string, number>) => void;
  applyHistory: (history: Snapshot[]) => void;
}

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

const demo = isDemo ? createDemoData() : null;

export function PortfolioProvider({ children }: { children: ReactNode }) {
  const persist = demo === null;
  const [holdings, setHoldings] = useLocalStorage<Holding[]>(storageKey('holdings'), demo?.holdings ?? [], persist);
  const [storedSettings, setStoredSettings] = useLocalStorage<Settings>(
    storageKey('settings'),
    demo?.settings ?? DEFAULT_SETTINGS,
    persist,
  );
  // Normalized on every read: storage may hold settings saved by an older
  // version that are missing fields added since.
  const settings = useMemo(() => normalizeSettings(storedSettings), [storedSettings]);
  useEffect(() => {
    if (hasRemovedSettings(storedSettings)) setStoredSettings(withoutRemovedSettings);
  }, [storedSettings, setStoredSettings]);
  const [prices, setPrices] = useLocalStorage<Record<string, PriceEntry>>(storageKey('prices'), demo?.prices ?? {}, persist);
  const [fxRate, setFxRate] = useLocalStorage<FxRate | null>(storageKey('fxRate'), demo?.fxRate ?? null, persist);
  // Mirrors of the 現金帳戶 and 交易紀錄 Sheets, replaced wholesale on every
  // sync. Local only: any device can re-read them.
  const [cashBalances, setCashBalances] = useLocalStorage<Record<string, number>>(
    storageKey('cashBalances'),
    demo?.cashBalances ?? {},
    persist,
  );
  const [transactions, setTransactions] = useLocalStorage<Transaction[]>(storageKey('transactions'), demo?.transactions ?? [], persist);
  // In memory only: past days are read from the history source on every load.
  // A stored copy could only ever go stale or conflict with it.
  const [remoteHistory, setRemoteHistory] = useState<Snapshot[]>(demo?.history ?? []);
  // The exception — with no history source configured, this browser's own
  // record of each day it was open is all there is.
  const [localHistory, setLocalHistory] = useLocalStorage<Snapshot[]>(storageKey('localHistory'), [], persist);
  // The day `prices` are known to be current for. Until then there's no point
  // for today: yesterday's prices would be filed under today's date.
  const [quotesDate, setQuotesDate] = useState<string | null>(demo ? todayDateString() : null);

  const clearSheetData = useCallback(() => {
    setTransactions([]);
    setCashBalances({});
    setRemoteHistory([]);
    setLocalHistory([]);
  }, [setTransactions, setCashBalances, setLocalHistory]);

  const cloudSync = useCloudSync({
    holdings,
    setHoldings,
    settings,
    setSettings: setStoredSettings,
    onAccountSwitch: clearSheetData,
  });
  // Rebuilt every render; read through a ref so the context value below
  // doesn't have to change along with it.
  const cloudRef = useRef(cloudSync);
  cloudRef.current = cloudSync;
  const { syncStatus, syncError } = cloudSync;

  const usdToTwd = fxRate?.usdToTwd ?? null;
  const view = useMemo(
    () => buildPortfolioView(holdings, prices, cashBalances, fxRate),
    [holdings, prices, cashBalances, fxRate],
  );
  const processed = useMemo(() => processTransactions(transactions), [transactions]);

  const hasHistorySource = demo !== null || Boolean(settings.dailyAssetSheetUrl.trim());
  const today = useMemo(
    () => (quotesDate !== null && quotesDate === todayDateString() ? snapshotFromView(view, usdToTwd, quotesDate) : null),
    [view, usdToTwd, quotesDate],
  );
  const snapshots = useMemo(
    () => withToday(hasHistorySource ? remoteHistory : localHistory, today),
    [hasHistorySource, remoteHistory, localHistory, today],
  );
  useEffect(() => {
    if (!hasHistorySource && today) setLocalHistory((prev) => upsertSnapshot(prev, today));
  }, [hasHistorySource, today, setLocalHistory]);

  const value = useMemo<PortfolioContextValue>(
    () => ({
      holdings,
      settings,
      prices,
      fxRate,
      usdToTwd,
      transactions,
      view,
      snapshots,
      processed,
      localHistory,
      syncStatus,
      syncError,

      addHolding: (input) => {
        const holding: Holding = { ...input, id: newId(), source: 'manual' };
        setHoldings((prev) => [...prev, holding]);
        cloudRef.current.pushHoldings([holding]);
      },
      updateHolding: (id, patch) => {
        const current = holdings.find((h) => h.id === id);
        if (!current) return;
        const updated = { ...current, ...patch };
        setHoldings((prev) => prev.map((h) => (h.id === id ? updated : h)));
        cloudRef.current.pushHoldings([updated]);
      },
      deleteHolding: (id) => {
        setHoldings((prev) => prev.filter((h) => h.id !== id));
        cloudRef.current.pushHoldings([], [id]);
      },
      restoreHolding: (holding) => {
        setHoldings((prev) => [...prev.filter((h) => h.id !== holding.id), holding]);
        cloudRef.current.pushHoldings([holding]);
      },
      setSettings: (patch) => {
        const next = { ...settings, ...patch };
        setStoredSettings(next);
        cloudRef.current.pushSettings(next);
        // A disconnected Sheet's numbers shouldn't linger in the totals.
        if (patch.cashLedgerSheetUrl !== undefined && !patch.cashLedgerSheetUrl.trim()) setCashBalances({});
        if (patch.sheetUrl !== undefined && !patch.sheetUrl.trim()) setTransactions([]);
        if (patch.dailyAssetSheetUrl !== undefined) setRemoteHistory([]);
      },
      restoreBackup: (backup) => {
        const restored = new Set(backup.holdings.map((h) => h.id));
        const next = { ...settings, ...backup.settings };
        setHoldings(backup.holdings);
        setStoredSettings(next);
        setLocalHistory(backup.localHistory);
        cloudRef.current.pushHoldings(
          backup.holdings,
          holdings.filter((h) => !restored.has(h.id)).map((h) => h.id),
        );
        cloudRef.current.pushSettings(next);
      },

      applySheet: (rows, nextTransactions) => {
        const { next, changed, removedIds } = mergeImportedHoldings(holdings, rows);
        if (changed.length + removedIds.length > 0) {
          setHoldings(next);
          cloudRef.current.pushHoldings(changed, removedIds);
        }
        setTransactions(nextTransactions ?? []);
      },
      applyQuotes: (entries, nextFxRate, complete) => {
        if (entries.length > 0) {
          setPrices((prev) => ({ ...prev, ...Object.fromEntries(entries.map((e) => [e.symbol, e])) }));
        }
        setFxRate(nextFxRate);
        if (complete) setQuotesDate(todayDateString());
      },
      applyCashBalances: setCashBalances,
      applyHistory: setRemoteHistory,
    }),
    [
      holdings,
      settings,
      prices,
      fxRate,
      usdToTwd,
      transactions,
      view,
      snapshots,
      processed,
      localHistory,
      syncStatus,
      syncError,
      setHoldings,
      setStoredSettings,
      setPrices,
      setFxRate,
      setCashBalances,
      setTransactions,
      setLocalHistory,
    ],
  );

  return <PortfolioContext.Provider value={value}>{children}</PortfolioContext.Provider>;
}

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) throw new Error('usePortfolio must be used within a PortfolioProvider');
  return ctx;
}
