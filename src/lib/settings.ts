import type { Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  sheetUrl: '',
  priceHistorySheetUrl: '',
  cashLedgerSheetUrl: '',
  dailyAssetSheetUrl: '',
  theme: 'system',
  upColor: 'red',
  targetAllocation: {},
  goalTwd: 0,
};

// Saved by older versions: the Finnhub/Twelve Data fallback and the public
// daily snapshots. The API keys are secrets that must never reach the cloud or
// a backup file, so settings from anywhere outside go through here first.
const REMOVED_KEYS = ['apiKey', 'priceProvider', 'finnhubApiKey', 'twelveDataApiKey', 'snapshotsUrl'];

export function hasRemovedSettings(stored: object): boolean {
  return REMOVED_KEYS.some((key) => key in stored);
}

export function withoutRemovedSettings<T extends object>(stored: T): T {
  return Object.fromEntries(Object.entries(stored).filter(([key]) => !REMOVED_KEYS.includes(key))) as T;
}

// `stored` may also lack fields added since it was saved.
export function normalizeSettings(stored: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, ...withoutRemovedSettings(stored) };
}
