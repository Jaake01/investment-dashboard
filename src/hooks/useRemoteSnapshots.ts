import { useEffect, useRef, useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { mergeSnapshots } from '../lib/calculations';
import { REMOTE_SNAPSHOTS_URL } from '../lib/config';
import { CsvImportError, parseDailyAssetCsv } from '../lib/csv';
import type { Snapshot } from '../types';

// Module-scoped (not per-component) so only one instance fetches even if
// multiple components mount this hook.
let lastFetchMs = 0;
// Refetched while the tab stays open, so that a past day's last in-browser
// record (possibly taken mid-session) is replaced by the settled closes.
const REFETCH_INTERVAL_MS = 60 * 60_000;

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

// Pulls in the history recorded by .github/workflows/daily-snapshot.yml
// (which runs once a day regardless of whether anyone opens the site), plus
// (optionally) a longer-history "每日資產數據" Sheet backfilled from the
// 交易紀錄 ledger by an external Apps Script, and merges both into the
// locally recorded snapshots, so "較昨日" and the treemap's per-block
// change% stay accurate even across days nobody opened the dashboard.
export function useRemoteSnapshots() {
  const { settings, mergeRemoteSnapshots } = usePortfolio();
  const [lastRemoteDate, setLastRemoteDate] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  const latest = useRef({ settings, mergeRemoteSnapshots });
  latest.current = { settings, mergeRemoteSnapshots };

  useEffect(() => {
    const run = async () => {
      if (document.hidden || Date.now() - lastFetchMs < REFETCH_INTERVAL_MS) return;
      lastFetchMs = Date.now();
      const { settings } = latest.current;
      // Both sources are combined first so the context merges exactly once.
      let combinedRemote: Snapshot[] = [];

      // Every outcome here gets reported. This used to fail silently — a
      // non-ok response was ignored and a CsvImportError was swallowed
      // outright — so a Sheet that wasn't loading looked exactly like one
      // with nothing in it, and the only visible symptom was a trend chart
      // missing months of history for no stated reason. It stays best-effort
      // (a broken Sheet must not block the GitHub Action fetch below), but
      // never silent.
      if (settings.dailyAssetSheetUrl.trim()) {
        try {
          const res = await fetch(settings.dailyAssetSheetUrl, { cache: 'no-store' });
          if (!res.ok) {
            console.error(`每日資產數據 Sheet 讀取失敗：HTTP ${res.status} ${res.statusText}`);
          } else {
            const text = await res.text();
            combinedRemote = parseDailyAssetCsv(text);
            console.info(
              `每日資產數據 Sheet：讀到 ${combinedRemote.length} 天` +
                (combinedRemote.length > 0
                  ? `（${combinedRemote[0].date} ~ ${combinedRemote[combinedRemote.length - 1].date}）`
                  : ''),
            );
          }
        } catch (err) {
          console.error(
            '每日資產數據 Sheet 讀取失敗',
            err instanceof CsvImportError ? err.message : err,
          );
        }
      } else {
        console.info('每日資產數據 Sheet：設定裡沒有填網址，略過');
      }

      try {
        const res = await fetch(REMOTE_SNAPSHOTS_URL, { cache: 'no-store' });
        if (res.ok) {
          const raw = (await res.json()) as Snapshot[];
          // Runs of the Action from before it learned to abort on a missing
          // FX rate left rows with a null total baked into snapshots.json.
          // Those have to be dropped rather than merged: remote snapshots win
          // over local ones for past dates, so a null total doesn't just fail
          // to help — it blanks out a day the Sheet has a real value for.
          const remote = Array.isArray(raw) ? raw.filter((s) => Number.isFinite(s.totalValue)).map(dropUnpricedSymbols) : [];
          if (remote.length > 0) {
            // The Sheet wins on any date both cover. It replays the whole
            // 交易紀錄 ledger *and* the 現金帳戶 balances for every calendar
            // day, whereas the Action records holdings only — so the Action's
            // totals sit a cash-ledger's worth lower (~1M TWD here), and
            // letting them win put a cliff in the trend chart on whichever
            // day the Action's history happened to start.
            combinedRemote = mergeSnapshots(combinedRemote, remote);
            setLastRemoteDate(remote[remote.length - 1].date);
          }
        }
      } catch {
        // best-effort only — local manual refresh still works without this
      } finally {
        setChecked(true);
      }

      if (combinedRemote.length > 0) {
        console.info(`遠端快照合併：送出 ${combinedRemote.length} 天（Sheet + GitHub Action）`);
        latest.current.mergeRemoteSnapshots(combinedRemote);
      }
    };

    run();
    const timer = setInterval(run, REFETCH_INTERVAL_MS / 4);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, []);

  return { lastRemoteDate, checked };
}
