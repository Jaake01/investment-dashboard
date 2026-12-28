// Runs once a day via .github/workflows/daily-snapshot.yml (schedule
// trigger) so the portfolio's daily snapshot history gets recorded even on
// days nobody opens the dashboard in a browser. Reuses the same pure lib
// functions the React app uses in the browser (src/lib/*, useSnapshots),
// just driven from Node instead of a button click.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchAndParseSheet } from '../src/lib/csv';
import { fetchBinanceDailyBars } from '../src/lib/binanceQuotes';
import { closeOn, fetchChartQuotes, fetchDailyBarsFor, fetchUsdToTwdBars, type DailyBar } from '../src/lib/chartQuotes';
import { processTransactions } from '../src/lib/transactions';
import {
  computeClassCostValues,
  computeClassValues,
  computeHoldingMetrics,
  computeSymbolCostValues,
  computeSymbolValues,
  computeTotalCostInTwd,
  computeTotalInTwd,
} from '../src/lib/calculations';
import { recordSnapshot } from '../src/hooks/useSnapshots';
import { DEFAULT_SHEET_URL } from '../src/lib/config';
import type { Holding, ImportedHoldingRow, PriceEntry, Snapshot } from '../src/types';

const SHEET_URL = process.env.SNAPSHOT_SHEET_URL?.trim() || DEFAULT_SHEET_URL;
const OUTPUT_PATH = fileURLToPath(new URL('../public/snapshots.json', import.meta.url));
const DAY_MS = 86_400_000;
// Also redo the days before, which picks up corrected closes, trades entered
// late, and days a run failed or was skipped.
const DAYS_TO_RECORD = 3;

// The latest UTC day whose US session is over (22:00 UTC is past the close in
// both summer and winter time). Prices are then looked up *for that date*, so
// it doesn't matter how late GitHub starts the job: this used to store
// whatever the price was at run time, and delays of 10+ hours filed one day's
// prices under another.
function latestSettledDate(now = Date.now()): string {
  return new Date(now - 22 * 60 * 60_000).toISOString().slice(0, 10);
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((resolve) => setTimeout(resolve, attempt * 5_000));
    }
  }
}

// Crypto from Binance (as in the browser): Yahoo drops whole days for it.
async function fetchBars(row: ImportedHoldingRow): Promise<DailyBar[]> {
  if (row.assetClass === 'crypto') {
    const bars = await fetchBinanceDailyBars(row.symbol);
    if (bars.length > 0) return bars;
  }
  return fetchDailyBarsFor(row.symbol, row.assetClass);
}

async function main() {
  const { rows, transactions } = await withRetry(() => fetchAndParseSheet(SHEET_URL));
  const latestDate = latestSettledDate();
  // Without a 交易紀錄 ledger there's no telling what was held on past days.
  const dates = transactions
    ? Array.from({ length: DAYS_TO_RECORD }, (_, i) =>
        new Date(Date.parse(latestDate) - (DAYS_TO_RECORD - 1 - i) * DAY_MS).toISOString().slice(0, 10),
      )
    : [latestDate];
  const rowsOn = (date: string): ImportedHoldingRow[] =>
    transactions ? processTransactions(transactions.filter((tx) => tx.date <= date)).holdings : rows;

  const usdToTwdBars = await withRetry(fetchUsdToTwdBars);
  const barsBySymbol = new Map<string, DailyBar[]>();
  const assetClassOf = new Map<string, ImportedHoldingRow['assetClass']>();
  for (const date of dates) {
    for (const row of rowsOn(date)) {
      if (barsBySymbol.has(row.symbol)) continue;
      assetClassOf.set(row.symbol, row.assetClass);
      barsBySymbol.set(row.symbol, await withRetry(() => fetchBars(row)));
    }
  }

  // Holdings that haven't traded lately have no bars at all.
  const barless = [...barsBySymbol].filter(([, bars]) => bars.length === 0).map(([symbol]) => symbol);
  const idle = new Set(
    (await withRetry(() => fetchChartQuotes(barless.map((symbol) => ({ symbol, assetClass: assetClassOf.get(symbol) }))))).idle,
  );

  let snapshots: Snapshot[] = existsSync(OUTPUT_PATH) ? JSON.parse(readFileSync(OUTPUT_PATH, 'utf-8')) : [];
  // The price behind the last snapshot before `date`, for a symbol with no
  // trade since: it's idle, or its first bar in the window is after `date`.
  const carriedPrice = (symbol: string, date: string): number | undefined => {
    const firstBar = barsBySymbol.get(symbol)?.[0];
    const untraded = firstBar ? firstBar.t > Date.parse(`${date}T00:00:00Z`) : idle.has(symbol);
    if (!untraded) return undefined;
    const previous = snapshots.filter((s) => s.date < date && s.symbolValues?.[symbol]).at(-1);
    if (!previous) return undefined;
    const shares = rowsOn(previous.date)
      .filter((row) => row.symbol === symbol)
      .reduce((sum, row) => sum + row.shares, 0);
    return shares > 0 ? previous.symbolValues![symbol] / shares : undefined;
  };

  for (const date of dates) {
    const holdings: Holding[] = rowsOn(date).map((row) => ({ ...row, id: row.symbol, source: 'import' }));
    const prices: Record<string, PriceEntry> = {};
    const missing: string[] = [];
    for (const { symbol, assetClass } of holdings) {
      // Crypto trades every day, so a missing bar is a gap, not a holiday.
      let price = closeOn(barsBySymbol.get(symbol) ?? [], date, assetClass === 'crypto' ? 0 : undefined);
      if (price === undefined && assetClass !== 'crypto') {
        price = carriedPrice(symbol, date);
        if (price !== undefined) console.log(`${date}: ${symbol} hasn't traded lately, keeping its last price ${price.toFixed(2)}`);
      }
      if (price === undefined) missing.push(symbol);
      else prices[symbol] = { symbol, price, updatedAt: new Date().toISOString() };
    }
    const usdToTwd = closeOn(usdToTwdBars, date);
    if (usdToTwd === undefined) missing.push('USD/TWD');

    // No price means no snapshot: valuing a holding at cost instead looks
    // plausible and is wrong. Older days just keep what they had.
    if (missing.length > 0 || usdToTwd === undefined) {
      const message = `${date}: no close for ${missing.join(', ')}`;
      if (date === latestDate) throw new Error(`${message} — not recording a snapshot.`);
      console.warn(`${message} — keeping the existing snapshot.`);
      continue;
    }

    const metrics = holdings.map((h) => computeHoldingMetrics(h, prices));
    const totalTwd = computeTotalInTwd(metrics, usdToTwd);
    if (totalTwd === null) throw new Error(`${date}: could not compute a TWD total.`);
    // Unlike the browser, this script has no access to the 現金帳戶 cash
    // ledger (a separate Sheet), so these totals are holdings-only. The
    // 每日資產數據 Sheet wins over them for that reason.
    snapshots = recordSnapshot(
      snapshots,
      {
        totalValue: totalTwd,
        totalCost: computeTotalCostInTwd(metrics, usdToTwd) ?? undefined,
        classValues: computeClassValues(metrics),
        classCostValues: computeClassCostValues(metrics),
        symbolValues: computeSymbolValues(metrics),
        symbolCostValues: computeSymbolCostValues(metrics),
      },
      date,
    );
    console.log(`Recorded snapshot for ${date}: ${totalTwd.toFixed(0)} TWD (${holdings.length} symbols)`);
  }
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(snapshots, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
