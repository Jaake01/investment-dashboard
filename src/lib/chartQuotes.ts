import type { AssetClass, PriceEntry } from '../types';
import { QUOTE_HISTORY_URL, QUOTE_WORKER_URL } from './config';
import { todayDateString } from './dates';

// Quotes from the user's own my-chart project (github.com/Jaake01/my-chart):
// a Cloudflare Worker that proxies Yahoo Finance's last 5 daily bars. No key,
// no daily quota, covers US + TW (上市/上櫃) + FX, and its CORS allowlist
// already includes this app's origin (jaake01.github.io) and localhost.
// The worker rejects requests with more than 8 symbols.
const MAX_SYMBOLS_PER_REQUEST = 8;
// my-chart's static per-symbol {t, c, prev}, refreshed several times a day.
const SUMMARY_URL = `${QUOTE_HISTORY_URL}/_summary.json`;
const REQUEST_TIMEOUT_MS = 20_000;

// A 現金 holding entered as a plain currency balance. Would match an unrelated
// ticker (or nothing) on Yahoo; its price is always 1.
const CURRENCY_CODES = new Set(['USD', 'TWD', 'JPY']);
export function isCurrencyCode(symbol: string): boolean {
  return CURRENCY_CODES.has(symbol.trim().toUpperCase());
}

interface WorkerQuote {
  bars?: { t: number; c: number }[]; // t = trading day as UTC midnight (ms)
  time?: number; // last quote (ms)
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
  previousClose?: number;
}

// Yahoo symbols to try, in order, for one holding symbol.
export function yahooCandidates(symbol: string, assetClass?: AssetClass): string[] {
  const s = symbol.trim().toUpperCase();
  if (!s || isCurrencyCode(s)) return [];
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

interface WorkerResult {
  quotes: Record<string, WorkerQuote>;
  failed: boolean; // at least one batch didn't come back
}

async function fetchWorker(yahooSymbols: string[]): Promise<WorkerResult> {
  const batches: string[][] = [];
  for (let i = 0; i < yahooSymbols.length; i += MAX_SYMBOLS_PER_REQUEST) {
    batches.push(yahooSymbols.slice(i, i + MAX_SYMBOLS_PER_REQUEST));
  }
  const results = await Promise.allSettled(
    batches.map((batch) =>
      fetchJson<Record<string, WorkerQuote>>(`${QUOTE_WORKER_URL}/?symbols=${batch.map(encodeURIComponent).join(',')}`, {
        cache: 'no-store',
      }),
    ),
  );
  const ok = results.filter((r) => r.status === 'fulfilled');
  if (batches.length > 0 && ok.length === 0) throw new Error('my-chart worker unreachable');
  return { quotes: Object.assign({}, ...ok.map((r) => r.value)), failed: ok.length < batches.length };
}

// "No such symbol", as opposed to a temporary failure.
function isNotFound(quote: WorkerQuote | undefined): boolean {
  return quote?.error !== undefined && /404|no data|not found/i.test(quote.error);
}

// A real symbol that hasn't traded in the worker's whole 5-day window (thinly
// traded ETNs), as opposed to bars missing because of a hiccup: then the last
// quote would be recent.
const IDLE_AFTER_MS = 5 * 86_400_000;
export function isIdle(quote: WorkerQuote | undefined, now = Date.now()): boolean {
  return quote?.bars?.length === 0 && quote.time !== undefined && now - quote.time > IDLE_AFTER_MS;
}

// Yahoo sometimes omits a recent day's bar for a symbol, which would turn the
// price into the close before last, or the day change into a 2-day change.
// my-chart's summary has the gap filled, so whichever knows the later day wins.
export function toQuote(
  bars: { t: number; c: number }[],
  summary?: SummaryEntry,
  today: string = todayDateString(),
): ChartQuote | undefined {
  const last = bars[bars.length - 1];
  if (!last && !summary) return undefined;
  let price: number;
  let priceDay: number;
  let prev: number | null | undefined;
  if (!last || (summary && summary.t > last.t)) {
    price = summary!.c;
    priceDay = summary!.t;
    prev = summary!.prev;
  } else {
    price = last.c;
    priceDay = last.t;
    const before = bars[bars.length - 2];
    if (summary && summary.t === last.t) prev = summary.prev;
    else if (summary && (!before || summary.t > before.t)) prev = summary.c;
    else prev = before?.c;
  }
  if (!Number.isFinite(price) || price <= 0) return undefined;
  // No bar for today yet (weekend, holiday, before the open): the latest close
  // is already yesterday's price.
  const tradedToday = priceDay >= Date.parse(`${today}T00:00:00Z`);
  return {
    price,
    changePercent: prev ? (price / prev - 1) * 100 : undefined,
    previousClose: tradedToday ? (prev ?? undefined) : price,
  };
}

// Which of a TW code's candidates worked, so the once-a-minute refresh
// doesn't re-ask for the wrong suffix every time.
const resolvedCandidate = new Map<string, string>();

export interface ChartQuotesResult {
  entries: PriceEntry[];
  // Symbols without a recent trade: their last known price still stands (see
  // carryForward). Not counted against `complete`.
  idle: string[];
  // False when something failed temporarily, i.e. a missing symbol might just
  // be down rather than unknown. Callers must not record a snapshot then: it
  // would file an old price under today's date.
  complete: boolean;
}

// The entry for an idle symbol: same price, no change today.
export function carryForward(previous: PriceEntry): PriceEntry {
  const { symbol, price } = previous;
  return { symbol, price, changePercent: 0, previousClose: price, updatedAt: new Date().toISOString() };
}

// Regular-session price: live during trading hours, otherwise the latest
// close. The worker's pre/post/overnight price (`ext`) is deliberately not
// used, so valuations and daily snapshots stay on official prices.
// Symbols without a quote are simply absent; throws if the worker is down.
export async function fetchChartQuotes(
  items: { symbol: string; assetClass?: AssetClass }[],
): Promise<ChartQuotesResult> {
  const entries: PriceEntry[] = [];
  const idle: string[] = [];
  let complete = true;
  let pending = items
    .map(({ symbol, assetClass }) => {
      const candidates = yahooCandidates(symbol, assetClass);
      const known = candidates.find((c) => c === resolvedCandidate.get(symbol));
      return { symbol, candidates: known ? [known] : candidates };
    })
    .filter((p) => p.candidates.length > 0);
  if (pending.length === 0) return { entries, idle, complete };
  const summaryPromise = fetchJson<Record<string, SummaryEntry>>(SUMMARY_URL).catch(
    (): Record<string, SummaryEntry> => ({}),
  );

  while (pending.length > 0) {
    let result: WorkerResult;
    try {
      result = await fetchWorker(Array.from(new Set(pending.map((p) => p.candidates[0]))));
    } catch (err) {
      if (entries.length === 0 && idle.length === 0) throw err;
      return { entries, idle, complete: false }; // the .TWO retry failed; keep the first round's quotes
    }
    if (result.failed) complete = false;
    const summary = await summaryPromise;
    const updatedAt = new Date().toISOString();
    const next: typeof pending = [];
    for (const { symbol, candidates } of pending) {
      const [candidate, ...rest] = candidates;
      const workerQuote = result.quotes[candidate];
      const bars = workerQuote?.bars ?? [];
      const quote = bars.length > 0 ? toQuote(bars, summary[candidate]) : undefined;
      if (quote) {
        entries.push({ symbol, ...quote, updatedAt });
        resolvedCandidate.set(symbol, candidate);
      } else if (isIdle(workerQuote)) {
        idle.push(symbol);
        resolvedCandidate.set(symbol, candidate);
      } else if (workerQuote && !isNotFound(workerQuote)) complete = false;
      else if (rest.length > 0) next.push({ symbol, candidates: rest });
    }
    pending = next;
  }
  return { entries, idle, complete };
}

export async function fetchChartFxRates(): Promise<{ usdToTwd?: number; jpyToTwd?: number }> {
  const { quotes } = await fetchWorker(['TWD=X', 'JPYTWD=X']);
  return {
    usdToTwd: toQuote(quotes['TWD=X']?.bars ?? [])?.price,
    jpyToTwd: toQuote(quotes['JPYTWD=X']?.bars ?? [])?.price,
  };
}

export type DailyBar = { t: number; c: number };

// Dated daily closes for one Yahoo symbol: my-chart's static history, with the
// worker's last few days on top. Used by the daily snapshot script, which has
// to know which day a price belongs to rather than just "the latest".
async function fetchDailyBars(yahooSymbol: string): Promise<DailyBar[]> {
  const file = yahooSymbol.replace(/[^A-Za-z0-9.-]/g, '_');
  const [history, live] = await Promise.all([
    // Most symbols my-chart doesn't track simply 404 here.
    fetchJson<{ bars: DailyBar[] }>(`${QUOTE_HISTORY_URL}/${file}.json`)
      .then((doc) => doc.bars)
      .catch((): DailyBar[] => []),
    fetchWorker([yahooSymbol]).then(({ quotes }) => {
      const quote = quotes[yahooSymbol];
      if (quote?.bars) return quote.bars;
      if (isNotFound(quote)) return [];
      throw new Error(`${yahooSymbol}: ${quote?.error ?? 'no response'}`);
    }),
  ]);
  const byDay = new Map<number, number>();
  for (const bar of [...history, ...live]) byDay.set(bar.t, bar.c);
  return Array.from(byDay, ([t, c]) => ({ t, c })).sort((a, b) => a.t - b.t);
}

export async function fetchDailyBarsFor(symbol: string, assetClass?: AssetClass): Promise<DailyBar[]> {
  for (const candidate of yahooCandidates(symbol, assetClass)) {
    const bars = await fetchDailyBars(candidate);
    if (bars.length > 0) return bars;
  }
  return [];
}

export function fetchUsdToTwdBars(): Promise<DailyBar[]> {
  return fetchDailyBars('TWD=X');
}

// The close that was current at the end of `date` (YYYY-MM-DD): that day's own
// bar, or the last one before it for weekends/holidays. Never a later day's.
const MAX_CLOSE_AGE_MS = 15 * 86_400_000; // longest holiday closure (農曆年), with room for thinly traded ETNs
export function closeOn(bars: DailyBar[], date: string, maxAgeMs = MAX_CLOSE_AGE_MS): number | undefined {
  const day = Date.parse(`${date}T00:00:00Z`);
  const bar = bars.filter((b) => b.t <= day).at(-1);
  return bar && day - bar.t <= maxAgeMs ? bar.c : undefined;
}
