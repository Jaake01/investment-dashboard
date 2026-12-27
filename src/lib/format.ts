import type { AssetClass, Currency } from '../types';

export const CURRENCY_PREFIX: Record<string, string> = { TWD: 'NT$', USD: 'US$', USDT: 'US$', JPY: 'JP¥' };

const integer = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 });
const upTo1 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 1 });
const upTo2 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
const upTo4 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 4 });
const upTo8 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 8 });
const fixed2 = new Intl.NumberFormat('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fixed3 = new Intl.NumberFormat('zh-TW', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const significant = new Intl.NumberFormat('zh-TW', { maximumSignificantDigits: 4 });

export const MINUS = '\u2212'; // − lines up with + in tabular figures, unlike "-"

function signFor(value: number, signed: boolean | undefined): string {
  return value < 0 ? MINUS : signed && value > 0 ? '+' : '';
}

// Whole units, e.g. "NT$1,234" / "−US$56".
export function formatMoney(value: number, currency: Currency | string, opts: { signed?: boolean } = {}): string {
  const rounded = Math.round(value) || 0;
  const prefix = CURRENCY_PREFIX[currency];
  const digits = integer.format(Math.abs(rounded));
  return `${signFor(rounded, opts.signed)}${prefix ? `${prefix}${digits}` : `${digits} ${currency}`}`;
}

// Per-unit prices keep more digits the smaller they are, so neither a NT$2,305
// stock nor a US$0.0123 coin loses what matters.
export function formatPrice(value: number, currency: Currency | string): string {
  const abs = Math.abs(value);
  const digits =
    abs === 0 ? '0' : abs < 0.1 ? significant.format(abs) : abs < 10 ? fixed3.format(abs) : abs < 1000 ? fixed2.format(abs) : abs < 10000 ? upTo1.format(abs) : integer.format(abs);
  return `${signFor(value, false)}${CURRENCY_PREFIX[currency] ?? ''}${digits}`;
}

// Chart axes and tight spots: 502.1萬 / 1.2億.
export function formatCompact(value: number, currency?: Currency | string, digits = 1): string {
  const abs = Math.abs(value);
  const nf = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: digits });
  const body = abs >= 1e8 ? `${nf.format(abs / 1e8)}億` : abs >= 1e4 ? `${nf.format(abs / 1e4)}萬` : nf.format(abs);
  return `${signFor(value, false)}${currency ? (CURRENCY_PREFIX[currency] ?? '') : ''}${body}`;
}

export function formatShares(value: number, assetClass: AssetClass): string {
  if (assetClass !== 'crypto') return upTo2.format(value);
  return Math.abs(value) < 1 ? upTo8.format(Number(value.toPrecision(5))) : upTo4.format(value);
}

export function formatNumber(value: number): string {
  return upTo4.format(value);
}

export function formatPercent(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  return `${signFor(rounded, true)}${Math.abs(rounded).toFixed(digits)}%`;
}

export type Tone = 'up' | 'down' | 'flat';

// Judged on what is actually displayed, so a "0.0%" never shows up coloured.
export function toneOf(value: number | null | undefined, digits = 1): Tone {
  if (value === null || value === undefined) return 'flat';
  const rounded = Number(value.toFixed(digits));
  return rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

// www.google.com's News tab (tbm=nws) rather than news.google.com: only the
// former can be forced into a true date sort (sbd:1) with a date range (qdr).
// "新聞" in the query biases results toward Chinese-language coverage.
function newsSearchUrl(query: string, range: 'd' | 'w'): string {
  const params = new URLSearchParams({ q: query, tbm: 'nws', tbs: `qdr:${range},sbd:1`, hl: 'zh-TW', gl: 'TW' });
  return `https://www.google.com/search?${params.toString()}`;
}

export function googleNewsUrlFor(symbol: string): string {
  return newsSearchUrl(`${symbol} 新聞`, 'w');
}

export function usMarketNewsUrl(): string {
  return newsSearchUrl('美股 新聞', 'd');
}
