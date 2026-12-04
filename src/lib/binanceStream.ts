import type { PriceEntry } from '../types';

// Binance's market-data-only WebSocket host. Unlike stream.binance.com it
// carries no trading/account endpoints and isn't region-gated the same way,
// and it needs no API key — so live crypto quotes cost no Twelve Data credits.
const BINANCE_STREAM_BASE = 'wss://data-stream.binance.vision/stream?streams=';

// Stablecoins quoted against USDT are pinned at ~1 and USDT itself has no
// USDT pair — streaming them adds noise without information.
const SKIP_SYMBOLS = new Set(['USDT', 'USDC', 'FDUSD', 'DAI', 'TUSD', 'BUSD', 'USD']);

// Holdings may store a crypto symbol as a bare ticker ("BTC") or as a pair
// ("BTC/USD", the Twelve Data convention). Binance quotes against USDT, which
// this app treats as ~USD (the same USDC≈USD assumption as everywhere else).
export function binanceBaseSymbol(symbol: string): string | null {
  const base = symbol.trim().toUpperCase().split('/')[0];
  if (!/^[A-Z0-9]{2,15}$/.test(base) || SKIP_SYMBOLS.has(base)) return null;
  return base;
}

export type StreamStatus = 'idle' | 'connecting' | 'live' | 'reconnecting';

interface TickerMessage {
  stream?: string;
  data?: { s?: string; c?: string; P?: string };
}

const MAX_BACKOFF_MS = 30_000;

// One combined-stream connection for every crypto holding. `@ticker` pushes
// about once a second per symbol with the last price (c) and the rolling
// 24h change % (P). Reconnects with exponential backoff — Binance also drops
// every connection after 24h by design, which this handles the same way.
export function openBinanceTickerStream(
  // holding symbol (as stored) → Binance base symbol
  symbolMap: Map<string, string>,
  onTick: (entry: PriceEntry) => void,
  onStatus: (status: StreamStatus) => void,
): () => void {
  const bySymbol = new Map<string, string[]>(); // "BTCUSDT" → holding symbols
  for (const [holdingSymbol, base] of symbolMap) {
    const pair = `${base}USDT`;
    bySymbol.set(pair, [...(bySymbol.get(pair) ?? []), holdingSymbol]);
  }
  const streams = Array.from(bySymbol.keys()).map((pair) => `${pair.toLowerCase()}@ticker`);
  if (streams.length === 0) {
    onStatus('idle');
    return () => {};
  }

  let ws: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    let receivedAny = false;
    onStatus(attempt === 0 ? 'connecting' : 'reconnecting');
    ws = new WebSocket(BINANCE_STREAM_BASE + streams.join('/'));
    ws.onmessage = (event) => {
      let msg: TickerMessage;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const pair = msg.data?.s;
      const price = Number(msg.data?.c);
      if (!pair || !Number.isFinite(price) || price <= 0) return;
      if (!receivedAny) {
        receivedAny = true;
        attempt = 0;
        onStatus('live');
      }
      const changePercent = Number(msg.data?.P);
      const updatedAt = new Date().toISOString();
      for (const symbol of bySymbol.get(pair) ?? []) {
        onTick({ symbol, price, changePercent: Number.isFinite(changePercent) ? changePercent : undefined, updatedAt });
      }
    };
    ws.onclose = () => {
      ws = null;
      if (closed) return;
      attempt += 1;
      onStatus('reconnecting');
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempt, 5));
      retryTimer = setTimeout(connect, delay);
    };
    // onerror is always followed by onclose, which owns the retry.
    ws.onerror = () => {};
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    ws?.close();
    ws = null;
  };
}
