import type { Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  sheetUrl: '',
  priceProvider: 'none',
  finnhubApiKey: '',
  twelveDataApiKey: '',
  priceHistorySheetUrl: '',
  cashLedgerSheetUrl: '',
  dailyAssetSheetUrl: '',
  theme: 'system',
  upColor: 'red',
  targetAllocation: {},
  goalTwd: 0,
};

type StoredSettings = Partial<Settings> & { apiKey?: string; snapshotsUrl?: string };

// Settings saved by an older version, brought up to the current shape — from
// localStorage or from the cloud. Fields that are merely missing stay missing
// here (normalizeSettings fills in defaults).
export function migrateSettings(stored: StoredSettings): Partial<Settings> {
  // Before the per-provider key split there was one shared `apiKey`. It moves
  // to whichever provider is selected, and is then dropped: keeping it would
  // reassign a stale key the next time the provider changes.
  const { apiKey: legacyApiKey, snapshotsUrl: _removed, ...rest } = stored;
  const next: Partial<Settings> = { ...rest };
  if (legacyApiKey) {
    if (next.priceProvider === 'finnhub' && !next.finnhubApiKey) next.finnhubApiKey = legacyApiKey;
    else if (next.priceProvider === 'twelvedata' && !next.twelveDataApiKey) next.twelveDataApiKey = legacyApiKey;
  }
  return next;
}

export function normalizeSettings(stored: StoredSettings): Settings {
  return { ...DEFAULT_SETTINGS, ...migrateSettings(stored) };
}
