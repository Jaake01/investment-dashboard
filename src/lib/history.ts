import type { Settings, Snapshot } from '../types';
import { CsvImportError, fetchCsvText, parseDailyAssetCsv } from './csv';

// The portfolio's past days. The 每日資產數據 Sheet (computed daily by its Apps
// Script from the 交易紀錄 ledger) is the record when set. Otherwise the daily
// GitHub Action's snapshots.json — whose totals leave out the 現金帳戶 balance,
// so it's never mixed into the Sheet or substituted when that fails to load.
export async function fetchHistory(settings: Pick<Settings, 'dailyAssetSheetUrl' | 'snapshotsUrl'>): Promise<Snapshot[]> {
  const sheetUrl = settings.dailyAssetSheetUrl.trim();
  if (sheetUrl) return parseDailyAssetCsv(await fetchCsvText(sheetUrl, '每日資產數據 Sheet'));

  const response = await fetch(settings.snapshotsUrl.trim(), { cache: 'no-store' }).catch(() => null);
  if (!response?.ok) throw new CsvImportError(`每日快照讀取失敗${response ? `（HTTP ${response.status}）` : ''}`);
  const raw = (await response.json().catch(() => null)) as Snapshot[] | null;
  if (!Array.isArray(raw)) throw new CsvImportError('每日快照的格式不正確');
  // Old runs left rows with a null total when the FX rate was missing.
  return raw.filter((s) => Number.isFinite(s.totalValue));
}
