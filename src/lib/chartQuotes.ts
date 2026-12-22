import type { AssetClass, PriceEntry } from '../types';

// Quotes from the user's own my-chart project (github.com/Jaake01/my-chart):
// a Cloudflare Worker that proxies Yahoo Finance's last 5 daily bars. No key,
// no daily quota, covers US + TW (上市/上櫃) + FX, and its CORS allowlist
// already includes this app's origin (jaake01.github.io) and localhost.
const WORKER_URL = 'https://my-chart-live.aa90154.workers.dev';
// The worker rejects requests with more than 8 symbols.
const MAX_SYMBOLS_PER_REQUEST = 8;
// my-chart's static per-symbol {t, c, prev}, refreshed several times a day.
const SUMMARY_URL = 'https://jaake01.github.io/my-chart/data/_summary.json';
const REQUEST_TIMEOUT_MS = 20_000;

// Would match an unrelated ticker (or nothing) on Yahoo.
const CURRENCY_CODES = new Set(['USD', 'TWD', 'JPY']);

interface WorkerQuote {
  bars?: { t: number; c: number }[]; // t = trading day as UTC midnight (ms)
  error?: string;
}

interface SummaryEntry {
  t: number;
  c: number;
  prev: number | null;
}

export interface ChartQuote {
  price: number;
  changePercent?: number;
}

// Yahoo symbols to try, in order, for one holding symbol.
export function yahooCandidates(symbol: string, assetClass?: AssetClass): string[] {
  const s = symbol.trim().toUpperCase();
  if (!s || CURRENCY_CODES.has(s)) return [];
  if (assetClass === 'crypto') return [`${s.split('/')[0]}-USD`];
  // TW codes start with a digit (2330, 00937B). Nothing in the code itself
  // says 上市 (.TW) or 上櫃 (.TWO), so the second is tried if the first fails.
  if (/^\d/.test(s)) return [`${s}.TW`, `${s}.TWO`];
  return [s.replace('.', '-')]; // BRK.B → BRK-B
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchWorker(yahooSymbols: string[]): Promise<Record<string, WorkerQuote>> {
  const batches: string[][] = [];
  for (let i = 0; i < yahooSymbols.length; i += MAX_SYMBOLS_PER_REQUEST) {
    batches.push(yahooSymbols.slice(i, i + MAX_SYMBOLS_PER_REQUEST));
  }
  const results = await Promise.allSettled(
    batches.map((batch) =>
      fetchJson<Record<string, WorkerQuote>>(`${WORKER_URL}/?symbols=${batch.map(encodeURIComponent).join(',')}`, {
        cache: 'no-store',
      }),
    ),
  );
  const ok = results.filter((r) => r.status === 'fulfilled');
  if (batches.length > 0 && ok.length === 0) throw new Error('my-chart worker unreachable');
  return Object.assign({}, ...ok.map((r) => r.value));
}

// Yahoo sometimes omits a recent day's bar for a symbol, which would turn the
// price into the close before last, or the day change into a 2-day change.
// my-chart's summary has the gap filled, so whichever knows the later day wins.
export function toQuote(bars: { t: number; c: number }[], summary?: SummaryEntry): ChartQuote | undefined {
  const last = bars[bars.length - 1];
  if (!last && !summary) return undefined;
  let price: number;
  let prev: number | null | undefined;
  if (!last || (summary && summary.t > last.t)) {
    price = summary!.c;
    prev = summary!.prev;
  } else {
    price = last.c;
    const before = bars[bars.length - 2];
    if (summary && summary.t === last.t) prev = summary.prev;
    else if (summary && (!before || summary.t > before.t)) prev = summary.c;
    else prev = before?.c;
  }
  if (!Number.isFinite(price) || price <= 0) return undefined;
  return { price, changePercent: prev ? (price / prev - 1) * 100 : undefined };
}

// Regular-session price: live during trading hours, otherwise the latest
// close. The worker's pre/post/overnight price (`ext`) is deliberately not
// used, so valuations and daily snapshots stay on official prices.
// Symbols without a quote are simply absent; throws if the worker is down.
export async function fetchChartQuotes(
  items: { symbol: string; assetClass?: AssetClass }[],
): Promise<PriceEntry[]> {
  const summaryPromise = fetchJson<Record<string, SummaryEntry>>(SUMMARY_URL).catch(
    (): Record<string, SummaryEntry> => ({}),
  );
  const entries: PriceEntry[] = [];
  let pending = items
    .map(({ symbol, assetClass }) => ({ symbol, candidates: yahooCandidates(symbol, assetClass) }))
    .filter((p) => p.candidates.length > 0);

  while (pending.length > 0) {
    let quotes: Record<string, WorkerQuote>;
    try {
      quotes = await fetchWorker(Array.from(new Set(pending.map((p) => p.candidates[0]))));
    } catch (err) {
      if (entries.length > 0) break; // the .TWO retry failed; keep the first round's quotes
      throw err;
    }
    const summary = await summaryPromise;
    const updatedAt = new Date().toISOString();
    const next: typeof pending = [];
    for (const { symbol, candidates } of pending) {
      const [candidate, ...rest] = candidates;
      const bars = quotes[candidate]?.bars ?? [];
      const quote = bars.length > 0 ? toQuote(bars, summary[candidate]) : undefined;
      if (quote) entries.push({ symbol, ...quote, updatedAt });
      else if (rest.length > 0) next.push({ symbol, candidates: rest });
    }
    pending = next;
  }
  return entries;
}

export async function fetchChartFxRates(): Promise<{ usdToTwd?: number; jpyToTwd?: number }> {
  const quotes = await fetchWorker(['TWD=X', 'JPYTWD=X']);
  return {
    usdToTwd: toQuote(quotes['TWD=X']?.bars ?? [])?.price,
    jpyToTwd: toQuote(quotes['JPYTWD=X']?.bars ?? [])?.price,
  };
}
