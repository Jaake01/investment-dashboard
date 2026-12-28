export type AssetClass = 'us_stock' | 'tw_stock' | 'crypto' | 'cash' | 'other';

// Canonical display order used everywhere asset classes are listed (tabs,
// treemap blocks, dropdowns): crypto, us_stock, tw_stock, cash, other.
export const ASSET_CLASSES: AssetClass[] = ['crypto', 'us_stock', 'tw_stock', 'cash', 'other'];

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  us_stock: '美股',
  tw_stock: '台股',
  crypto: '加密貨幣',
  cash: '現金',
  other: '其他',
};

export type Currency = 'USD' | 'TWD';

// Crypto is quoted against USDT/USDC, which this app treats as 1:1 with USD.
export const CURRENCY_FOR_ASSET_CLASS: Record<AssetClass, Currency> = {
  us_stock: 'USD',
  tw_stock: 'TWD',
  crypto: 'USD',
  cash: 'TWD',
  other: 'TWD',
};

export interface Holding {
  id: string;
  symbol: string;
  name?: string;
  shares: number;
  avgCost: number;
  assetClass: AssetClass;
  source: 'manual' | 'import';
  notes?: string;
}

export type Theme = 'light' | 'dark' | 'system';

// Which colour means "up": 'red' is the Taiwan/China/Japan convention,
// 'green' the US/crypto one.
export type UpColor = 'red' | 'green';

export interface Settings {
  sheetUrl: string;
  // Optional: CSV published from the GAS-maintained "股價歷史" Google Sheet
  // tab (symbol/date/close). Fallback for TW symbols my-chart's quote worker
  // (lib/chartQuotes.ts) can't quote. Used to be a separate tab with a live GOOGLEFINANCE
  // formula, but that only recalculates when the sheet is opened, so it went
  // stale silently; 股價歷史 is written by a scheduled trigger instead, so
  // it's only ever as stale as "days since the trigger last ran".
  priceHistorySheetUrl: string;
  // Optional: CSV published from a "現金帳戶" Google Sheet tab — an
  // append-only cash ledger (date/currency/type/amount/note) kept in sync
  // with the 交易紀錄 tab via an Apps Script trigger. Summed by currency to
  // show current cash balances, independent of any 現金-class Holding.
  cashLedgerSheetUrl: string;
  // Optional: CSV published from a "每日資產數據" Google Sheet tab — computed
  // from the 交易紀錄 ledger plus historical GOOGLEFINANCE prices by an
  // external Apps Script. The record for all past days when set; without it,
  // this browser records each day it is open (see PortfolioContext).
  dailyAssetSheetUrl: string;
  // 'system' follows the OS/browser prefers-color-scheme; 'light'/'dark' force it.
  theme: Theme;
  upColor: UpColor;
  // Target share (0-100) per asset class, for the 再平衡 card. Empty = not set.
  targetAllocation: Partial<Record<AssetClass, number>>;
  // Total-assets goal in TWD; 0 = not set.
  goalTwd: number;
}

export interface PriceEntry {
  symbol: string;
  price: number;
  updatedAt: string;
  // Day change %, when the price source provides one (not all do — e.g. the
  // GOOGLEFINANCE TW quote sheet has no previous-close data).
  changePercent?: number;
  // The price that was current at the end of the UTC day before `updatedAt`
  // (see todayDateString for why UTC): what 較昨日 compares against. Equal to
  // `price` on days without a session, e.g. a stock on a weekend.
  previousClose?: number;
}

export interface FxRate {
  usdToTwd: number;
  // Optional since it's fetched independently of usdToTwd — one can succeed
  // while the other fails, or this simply hasn't been fetched yet.
  jpyToTwd?: number;
  updatedAt: string;
  source: 'auto';
}

export interface Snapshot {
  date: string;
  totalValue: number; // TWD, whole-portfolio market value (used by the trend chart)
  // Optional because snapshots recorded before cost tracking was added don't
  // have it — the 損益 chart and performance figures skip those. Cash-ledger
  // balances count at face value (cost === value), contributing 0% gain.
  totalCost?: number; // TWD, whole-portfolio cost basis
  // Native currency of each class (現金 in TWD, since it can mix currencies).
  classValues?: Partial<Record<AssetClass, number>>; // market value
  classCostValues?: Partial<Record<AssetClass, number>>; // cost basis
}

export interface ImportedHoldingRow {
  symbol: string;
  shares: number;
  avgCost: number;
  assetClass: AssetClass;
  name?: string;
}

export type TransactionAction = 'buy' | 'sell';

export interface Transaction {
  date: string;
  assetClass: AssetClass;
  symbol: string;
  name?: string;
  action: TransactionAction;
  price: number;
  amount: number;
}

// One sell event's outcome, derived from a symbol's running weighted-average
// cost at the moment it was sold (see processTransactions in transactions.ts).
export interface RealizedGain {
  id: string;
  sellDate: string;
  symbol: string;
  name?: string;
  assetClass: AssetClass;
  currency: Currency;
  avgBuyPrice: number;
  sellPrice: number;
  shares: number;
  realizedPnl: number; // native currency (see `currency`)
  returnPct: number;
  // Days since this symbol's current holding period began (see
  // processTransactions) — null only if the sell somehow has no matching
  // open position, which shouldn't happen in practice.
  holdingDays: number | null;
}
