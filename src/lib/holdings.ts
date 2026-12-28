import type { Holding, ImportedHoldingRow } from '../types';
import { newId } from './id';

export interface HoldingsChange {
  next: Holding[];
  changed: Holding[]; // added or modified, i.e. what has to be written to the cloud
  removedIds: string[];
}

// Applies a Sheet sync on top of the current holdings, by symbol. `rows` lists
// everything the Sheet currently holds, so an imported holding missing from it
// has been sold out and is removed. Manual holdings the Sheet doesn't mention
// are left alone; one it does mention becomes the Sheet's from then on.
export function mergeImportedHoldings(holdings: Holding[], rows: ImportedHoldingRow[]): HoldingsChange {
  const rowBySymbol = new Map(rows.map((row) => [row.symbol, row]));
  const next: Holding[] = [];
  const changed: Holding[] = [];
  const removedIds: string[] = [];
  const seen = new Set<string>();

  for (const holding of holdings) {
    const row = rowBySymbol.get(holding.symbol);
    if (!row) {
      if (holding.source === 'import') removedIds.push(holding.id);
      else next.push(holding);
      continue;
    }
    // A second copy of the same synced symbol (two devices that each imported
    // the Sheet before syncing used to end up with both) would double-count.
    if (seen.has(row.symbol)) {
      removedIds.push(holding.id);
      continue;
    }
    seen.add(row.symbol);
    const updated: Holding = {
      ...holding,
      shares: row.shares,
      avgCost: row.avgCost,
      assetClass: row.assetClass,
      name: row.name ?? holding.name,
      source: 'import',
    };
    const isSame = (['shares', 'avgCost', 'assetClass', 'name', 'source'] as const).every((k) => updated[k] === holding[k]);
    next.push(isSame ? holding : updated);
    if (!isSame) changed.push(updated);
  }
  for (const row of rowBySymbol.values()) {
    if (seen.has(row.symbol)) continue;
    const added: Holding = { id: newId(), ...row, source: 'import' };
    next.push(added);
    changed.push(added);
  }
  return { next, changed, removedIds };
}

// First delivery of the cloud's holdings after signing in: a union, so what
// was entered on this device before signing in isn't lost. Imported holdings
// match by symbol, since every device that syncs the Sheet creates its own ids
// — for the same reason the cloud can hold several copies of one. Only the
// first is kept; `duplicateIds` are to be deleted there. Manual holdings are
// never treated as duplicates.
export function reconcileWithCloud(local: Holding[], remote: Holding[]): { next: Holding[]; toUpload: Holding[]; duplicateIds: string[] } {
  const remoteIds = new Set(remote.map((h) => h.id));
  const importedSymbols = new Set<string>();
  const kept: Holding[] = [];
  const duplicateIds: string[] = [];
  for (const h of remote) {
    if (h.source === 'import' && importedSymbols.has(h.symbol)) {
      duplicateIds.push(h.id);
      continue;
    }
    if (h.source === 'import') importedSymbols.add(h.symbol);
    kept.push(h);
  }
  const toUpload = local.filter((h) => !remoteIds.has(h.id) && !(h.source === 'import' && importedSymbols.has(h.symbol)));
  return { next: [...kept, ...toUpload], toUpload, duplicateIds };
}
