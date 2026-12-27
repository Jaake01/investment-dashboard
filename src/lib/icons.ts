import type { AssetClass } from '../types';

// Ticker-keyed, no-key CDNs (jsDelivr mirroring GitHub logo sets) — covers
// major crypto tickers and NYSE/NASDAQ stock logos with no lookup table
// needed. There's no equivalent free, ticker-keyed source for TW stocks
// (numeric codes aren't covered by any of these sets), so those still fall
// back to a monogram badge — as does any US ticker missing from the set,
// via SymbolIcon's onError handler.
const CRYPTO_ICON_BASE = 'https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color';
const US_STOCK_ICON_BASE = 'https://cdn.jsdelivr.net/gh/davidepalazzo/ticker-logos@main/ticker_icons';

export function realIconUrlFor(symbol: string, assetClass: AssetClass): string | null {
  if (assetClass === 'crypto') {
    return `${CRYPTO_ICON_BASE}/${symbol.trim().toLowerCase()}.png`;
  }
  if (assetClass === 'us_stock') {
    return `${US_STOCK_ICON_BASE}/${symbol.trim().toUpperCase()}.png`;
  }
  return null;
}

const CURRENCY_SIGNS: Record<string, string> = { TWD: 'NT$', USD: '$', USDT: '₮', JPY: '¥' };

// TW codes are only recognizable by their digits: 2330 and 2308 are both "23",
// and what sets 00878 and 00937B apart is at the end.
export function monogramFor(symbol: string, assetClass?: AssetClass): string {
  const s = symbol.trim().toUpperCase();
  if (assetClass === 'cash' && CURRENCY_SIGNS[s]) return CURRENCY_SIGNS[s];
  return /^\d/.test(s) ? s.slice(-4) : s.slice(0, 2);
}

// Deterministic color per symbol (not random) so the same holding always
// gets the same badge color across renders/reloads.
const MONOGRAM_COLORS = ['#3F7FB5', '#3E8A63', '#B9573F', '#7468A8', '#946C1C', '#B25478', '#2C857A', '#A9602F'];

export function monogramColorFor(symbol: string): string {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
  return MONOGRAM_COLORS[hash % MONOGRAM_COLORS.length];
}

// Some logos (Apple's, for one) are plain white and vanish on a white badge.
export function isWhiteLogo(img: HTMLImageElement): boolean {
  try {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    let opaque = 0;
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      opaque++;
      if (Math.min(data[i], data[i + 1], data[i + 2]) > 225) light++;
    }
    // An opaque image brings its own background.
    return opaque > 0 && opaque < size * size * 0.95 && light / opaque > 0.9;
  } catch {
    return false; // served without CORS headers
  }
}
