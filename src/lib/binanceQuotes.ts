import type { PriceEntry } from '../types';
import { todayDateString } from './dates';

// Binance's public market-data host: no API key and no daily quota (only a
// generous per-IP weight limit), so crypto can refresh every minute without
// touching Twelve Data credits.
const BINANCE_TICKER_URL = 'https://data-api.binance.vision/api/v3/ticker/24hr';
const BINANCE_KLINES_URL = 'https://data-api.binance.vision/api/v3/klines';

// Stablecoins are pinned at ~1 against USDT, and USDT itself has no USDT pair.
const SKIP_SYMBOLS = new Set(['USDT', 'USDC', 'FDUSD', 'DAI', 'TUSD', 'BUSD', 'USD']);

// Holdings may store a crypto symbol as a bare ticker ("BTC") or as a pair
// ("BTC/USD", the Twelve Data convention). Binance quotes against USDT, which
// this app treats as ~USD (the same USDC≈USD assumption as everywhere else).
export function binanceBaseSymbol(symbol: string): string | null {
  const base = symbol.trim().toUpperCase().split('/')[0];
  if (!/^[A-Z0-9]{2,15}$/.test(base) || SKIP_SYMBOLS.has(base)) return null;
  return base;
}

// Dated daily closes (UTC days) for one crypto holding, for the daily snapshot
// script and the holding detail chart. Empty when Binance has no USDT pair.
export async function fetchBinanceDailyBars(symbol: string, limit = 10): Promise<{ t: number; c: number }[]> {
  const base = binanceBaseSymbol(symbol);
  if (!base) return [];
  const response = await fetch(`${BINANCE_KLINES_URL}?symbol=${base}USDT&interval=1d&limit=${limit}`);
  if (response.status === 400) return [];
  if (!response.ok) throw new Error(`Binance HTTP ${response.status}`);
  const rows = (await response.json()) as [number, string, string, string, string][];
  return rows.map((row) => ({ t: row[0], c: Number(row[4]) }));
}

// Yesterday's close can't change any more, so it's asked for once per UTC day
// rather than with every minute's refresh.
const previousCloses = new Map<string, { day: string; close: number }>();

// The ticker's own change is over a rolling 24 hours, not since yesterday.
// Undefined on failure: a quote without 較昨日 beats no quote, and the next
// refresh tries again.
async function fetchPreviousClose(symbol: string): Promise<number | undefined> {
  const base = binanceBaseSymbol(symbol);
  if (!base) return undefined;
  const day = todayDateString();
  const cached = previousCloses.get(base);
  if (cached?.day === day) return cached.close;
  try {
    const yesterday = Date.parse(`${day}T00:00:00Z`) - 86_400_000;
    const close = (await fetchBinanceDailyBars(symbol)).find((bar) => bar.t === yesterday)?.c;
    if (close === undefined || !Number.isFinite(close) || close <= 0) return undefined;
    previousCloses.set(base, { day, close });
    return close;
  } catch {
    return undefined;
  }
}

interface TickerResponse {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
}

async function fetchTickers(pairs: string[]): Promise<TickerResponse[]> {
  const url = `${BINANCE_TICKER_URL}?symbols=${encodeURIComponent(JSON.stringify(pairs))}`;
  const response = await fetch(url);
  if (response.status === 400) throw new InvalidSymbolError();
  if (!response.ok) throw new Error(`Binance HTTP ${response.status}`);
  return (await response.json()) as TickerResponse[];
}

class InvalidSymbolError extends Error {}

export interface BinanceQuoteResult {
  entries: PriceEntry[];
  // Holding symbols Binance has no USDT pair for (or that were skipped as
  // stablecoins) — callers fall back to the regular provider for these.
  unsupported: string[];
}

// One request for every crypto holding. Binance rejects the whole batch if
// any one pair doesn't exist, so on that 400 it retries pair by pair to find
// out which ones are actually missing. Network/server errors are thrown.
export async function fetchBinanceQuotes(symbols: string[]): Promise<BinanceQuoteResult> {
  const byPair = new Map<string, string[]>(); // "BTCUSDT" → holding symbols
  const unsupported: string[] = [];
  for (const symbol of symbols) {
    const base = binanceBaseSymbol(symbol);
    if (!base) {
      unsupported.push(symbol);
      continue;
    }
    const pair = `${base}USDT`;
    byPair.set(pair, [...(byPair.get(pair) ?? []), symbol]);
  }
  const pairs = Array.from(byPair.keys());
  if (pairs.length === 0) return { entries: [], unsupported };

  let tickers: TickerResponse[];
  try {
    tickers = await fetchTickers(pairs);
  } catch (err) {
    if (!(err instanceof InvalidSymbolError)) throw err;
    const results = await Promise.all(
      pairs.map((pair) =>
        fetchTickers([pair]).catch((e) => {
          if (e instanceof InvalidSymbolError) return [];
          throw e;
        }),
      ),
    );
    tickers = results.flat();
  }

  const closes = new Map(
    await Promise.all(
      tickers.map(async (t) => [t.symbol, await fetchPreviousClose(byPair.get(t.symbol)?.[0] ?? '')] as const),
    ),
  );
  const entries: PriceEntry[] = [];
  const updatedAt = new Date().toISOString();
  const found = new Set<string>();
  for (const t of tickers) {
    const price = Number(t.lastPrice);
    if (!Number.isFinite(price) || price <= 0) continue;
    const changePercent = Number(t.priceChangePercent);
    found.add(t.symbol);
    for (const symbol of byPair.get(t.symbol) ?? []) {
      entries.push({
        symbol,
        price,
        changePercent: Number.isFinite(changePercent) ? changePercent : undefined,
        previousClose: closes.get(t.symbol),
        updatedAt,
      });
    }
  }
  for (const [pair, holdingSymbols] of byPair) {
    if (!found.has(pair)) unsupported.push(...holdingSymbols);
  }
  return { entries, unsupported };
}
