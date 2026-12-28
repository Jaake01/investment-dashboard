import type { Snapshot } from '../types';
import { fetchCsvText, parseDailyAssetCsv } from './csv';

// The portfolio's past days: the 每日資產數據 Sheet, computed daily by its Apps
// Script from the 交易紀錄 ledger.
export async function fetchHistory(sheetUrl: string): Promise<Snapshot[]> {
  return parseDailyAssetCsv(await fetchCsvText(sheetUrl, '每日資產數據 Sheet'));
}
