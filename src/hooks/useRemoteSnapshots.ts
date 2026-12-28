import { useEffect, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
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
  return Array.isArray(raw) ? raw.filter((s) => Number.isFinite(s.totalValue)) : [];
}

// Loads the portfolio's past days. The 每日資產數據 Sheet (computed daily by
// its Apps Script from the 交易紀錄 ledger) is the record; nothing is kept in
// the browser. The GitHub Action's totals leave out the 現金帳戶 balance, so
// its history is requested only when no Sheet is configured, never mixed into
// it or substituted when it fails to load.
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
        const history = sheetUrl ? await fetchSheetHistory(sheetUrl) : await fetchActionHistory();
        if (cancelled) return;
        setHistoryRef.current(history);
        lastSuccessMs = Date.now();
        setState({ lastRemoteDate: history.at(-1)?.date ?? null, checked: true, error: '' });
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
