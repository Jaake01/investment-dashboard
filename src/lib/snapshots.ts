import type { Snapshot } from '../types';

// Adds `entry`, replacing any existing one for the same date. Sorted by date.
export function upsertSnapshot(snapshots: Snapshot[], entry: Snapshot): Snapshot[] {
  return [...snapshots.filter((s) => s.date !== entry.date), entry].sort((a, b) => a.date.localeCompare(b.date));
}

// Past days come from the history source; today comes from live quotes, which
// are newer than any row the source may already have for today.
export function withToday(history: Snapshot[], live: Snapshot | null): Snapshot[] {
  return live ? upsertSnapshot(history, live) : history;
}
