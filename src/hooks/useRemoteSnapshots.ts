import { useEffect, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { withSymbolValues } from '../lib/calculations';
import { REMOTE_SNAPSHOTS_URL } from '../lib/config';
import { CsvImportError, parseDailyAssetCsv } from '../lib/csv';
import type { Snapshot } from '../types';

// Reread while the tab stays open, so yesterday's in-memory record gives way
// to the Sheet's settled closes. Retried sooner after a failure.
const REFETCH_INTERVAL_MS = 60 * 60_000;
const TICK_MS = 60_000;

export interface RemoteSnapshotsState {
  lastRemoteDate: string | null;
  checked: boolean;
  error: string;
}

// Rows recorded before 2026-12-22 used the cost basis for any holding without
// a quote (every TW one). Value identical to cost means "no price".
function dropUnpricedSymbols(s: Snapshot): Snapshot {
  if (!s.symbolValues || !s.symbolCostValues) return s;
  const costs = s.symbolCostValues;
  return {
    ...s,
    symbolValues: Object.fromEntries(Object.entries(s.symbolValues).filter(([symbol, v]) => v !== costs[symbol])),
  };
}

async function fetchSheetHistory(url: string): Promise<Snapshot[]> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store' });
  } catch {
    throw new CsvImportError('無法連線');
  }
  if (!res.ok) throw new CsvImportError(`HTTP ${res.status}`);
  return parseDailyAssetCsv(await res.text());
}

// Written once a day by .github/workflows/daily-snapshot.yml.
async function fetchActionHistory(): Promise<Snapshot[]> {
  const res = await fetch(REMOTE_SNAPSHOTS_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = (await res.json()) as Snapshot[];
  // Old runs left rows with a null total when the FX rate was missing.
  return Array.isArray(raw) ? raw.filter((s) => Number.isFinite(s.totalValue)).map(dropUnpricedSymbols) : [];
}

// Loads the portfolio's past days. The 每日資產數據 Sheet (computed daily by
// its Apps Script from the 交易紀錄 ledger) is the record; nothing is kept in
// the browser. The GitHub Action's history only adds what the Sheet has no
// columns for, per-holding values. Its totals leave out the 現金帳戶 balance,
// so they're used only when no Sheet is configured, never mixed into it or
// substituted when it fails to load.
// Mounted once, in Layout.
export function useRemoteSnapshots(): RemoteSnapshotsState {
  const { settings, setSnapshotHistory } = usePortfolio();
  const [state, setState] = useState<RemoteSnapshotsState>({ lastRemoteDate: null, checked: false, error: '' });
  const setHistoryRef = useRef(setSnapshotHistory);
  setHistoryRef.current = setSnapshotHistory;
  // On a new device the URL arrives with the cloud settings, after mount.
  const sheetUrl = settings.dailyAssetSheetUrl.trim();

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let lastSuccessMs = 0;

    const run = async () => {
      if (inFlight || document.hidden || Date.now() - lastSuccessMs < REFETCH_INTERVAL_MS) return;
      inFlight = true;
      try {
        const [sheet, action] = await Promise.all([
          sheetUrl ? fetchSheetHistory(sheetUrl) : null,
          fetchActionHistory().catch((err: unknown) => {
            if (!sheetUrl) throw err;
            return [];
          }),
        ]);
        if (cancelled) return;
        const actionByDate = new Map(action.map((s) => [s.date, s]));
        setHistoryRef.current(sheet ? sheet.map((s) => withSymbolValues(s, actionByDate.get(s.date))) : action);
        lastSuccessMs = Date.now();
        setState({ lastRemoteDate: action.at(-1)?.date ?? null, checked: true, error: '' });
      } catch (err) {
        if (cancelled) return;
        const reason = err instanceof CsvImportError ? `：${err.message}` : '';
        setState((prev) => ({
          ...prev,
          checked: true,
          error: `${sheetUrl ? '每日資產數據 Sheet' : '每日快照'}讀取失敗${reason}，稍後會再試`,
        }));
      } finally {
        inFlight = false;
      }
    };

    run();
    const timer = setInterval(run, TICK_MS);
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [sheetUrl]);

  return state;
}
