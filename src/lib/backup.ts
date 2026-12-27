import type { Holding, Settings, Snapshot } from '../types';
import { ASSET_CLASSES, toSyncableSettings, type SyncableSettings } from '../types';
import { migrateSettings } from './settings';

export class BackupError extends Error {}

export interface Backup {
  holdings: Holding[];
  settings: Partial<SyncableSettings>;
  localHistory: Snapshot[];
}

const FORMAT = 'investment-dashboard-backup';

// API keys are left out: a backup file tends to end up in mail and cloud drives.
export function createBackup(holdings: Holding[], settings: Settings, localHistory: Snapshot[]): string {
  return JSON.stringify(
    { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), holdings, settings: toSyncableSettings(settings), localHistory },
    null,
    2,
  );
}

function isHolding(value: unknown): value is Holding {
  const h = value as Partial<Holding> | null;
  return (
    typeof h?.id === 'string' &&
    typeof h.symbol === 'string' &&
    Number.isFinite(h.shares) &&
    Number.isFinite(h.avgCost) &&
    ASSET_CLASSES.includes(h.assetClass!) &&
    (h.source === 'manual' || h.source === 'import')
  );
}

function isSnapshot(value: unknown): value is Snapshot {
  const s = value as Partial<Snapshot> | null;
  return typeof s?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Number.isFinite(s.totalValue);
}

export function parseBackup(text: string): Backup {
  let raw: { format?: unknown; holdings?: unknown; settings?: unknown; localHistory?: unknown };
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('這不是有效的 JSON 檔案');
  }
  if (raw?.format !== FORMAT || !Array.isArray(raw.holdings)) throw new BackupError('這不是本程式匯出的備份檔');
  if (!raw.holdings.every(isHolding)) throw new BackupError('備份檔的持股資料不完整，沒有匯入任何內容');
  const { finnhubApiKey: _f, twelveDataApiKey: _t, ...settings } = migrateSettings((raw.settings ?? {}) as Partial<Settings>);
  return {
    holdings: raw.holdings,
    settings,
    localHistory: Array.isArray(raw.localHistory) ? raw.localHistory.filter(isSnapshot) : [],
  };
}

// Quoted for spreadsheets; a leading = + @ would run as a formula in Excel. A
// leading "-" is left alone since that's just a negative number here.
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const text = v === null || v === undefined ? '' : String(v);
    const safe = typeof v === 'string' && /^[=+@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

export function downloadFile(filename: string, content: string, type: string): void {
  // The BOM makes Excel read the CSV as UTF-8 instead of garbling the Chinese.
  const blob = new Blob(type.includes('csv') ? ['\uFEFF', content] : [content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
