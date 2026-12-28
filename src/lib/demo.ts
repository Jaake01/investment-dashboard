import type { AssetClass, FxRate, Holding, PriceEntry, Settings, Snapshot, Transaction } from '../types';
import { ASSET_CLASSES, CURRENCY_FOR_ASSET_CLASS } from '../types';
import { addDays, todayDateString } from './dates';
import { buildPortfolioView, snapshotFromView } from './portfolioView';
import { DEFAULT_SETTINGS } from './settings';
import { processTransactions } from './transactions';

// `?demo` in the URL: a made-up portfolio to look around in. Nothing is
// fetched, saved or synced, and the visitor's own data is left alone.
export const isDemo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('demo');

export function enterDemo(): void {
  window.location.assign(`${window.location.pathname}?demo`);
}

export function leaveDemo(): void {
  window.location.assign(window.location.pathname);
}

type DemoTrade = [daysAgo: number, assetClass: AssetClass, symbol: string, name: string, action: 'buy' | 'sell', price: number, amount: number];

const TRADES: DemoTrade[] = [
  [388, 'tw_stock', '0050', '元大台灣50', 'buy', 48.2, 289200],
  [380, 'us_stock', 'AAPL', 'Apple', 'buy', 182, 5460],
  [371, 'us_stock', 'NVDA', 'NVIDIA', 'buy', 88, 7040],
  [352, 'crypto', 'BTC', 'Bitcoin', 'buy', 61000, 9150],
  [340, 'tw_stock', '2330', '台積電', 'buy', 815, 407500],
  [322, 'us_stock', 'TSLA', 'Tesla', 'buy', 246, 4920],
  [301, 'crypto', 'ETH', 'Ethereum', 'buy', 2450, 4900],
  [286, 'us_stock', 'AMD', 'AMD', 'buy', 148, 4440],
  [262, 'us_stock', 'AMD', 'AMD', 'sell', 171, 5130],
  [244, 'us_stock', 'MSFT', 'Microsoft', 'buy', 405, 6075],
  [231, 'tw_stock', '2603', '長榮', 'buy', 212, 212000],
  [205, 'tw_stock', '2603', '長榮', 'sell', 196, 196000],
  [188, 'us_stock', 'TSLA', 'Tesla', 'sell', 318, 3180],
  [171, 'crypto', 'SOL', 'Solana', 'buy', 138, 4140],
  [160, 'cash', '00937B', '群益ESG投等債20+', 'buy', 15.6, 156000],
  [142, 'crypto', 'ETH', 'Ethereum', 'sell', 3120, 3120],
  [118, 'us_stock', 'VOO', 'Vanguard S&P 500 ETF', 'buy', 542, 8130],
  [96, 'tw_stock', '2454', '聯發科', 'buy', 1320, 264000],
  [83, 'us_stock', 'INTC', 'Intel', 'buy', 34, 3400],
  [61, 'us_stock', 'INTC', 'Intel', 'sell', 29.5, 2950],
  [47, 'us_stock', 'GOOGL', 'Alphabet', 'buy', 176, 5280],
  [33, 'us_stock', 'NVDA', 'NVIDIA', 'sell', 139, 2780],
  [12, 'crypto', 'SOL', 'Solana', 'sell', 187, 1870],
];

const QUOTES: Record<string, [price: number, changePercent: number]> = {
  '0050': [58.9, 0.68],
  '2330': [1085, 1.4],
  '2454': [1255, -1.18],
  '00937B': [15.35, 0.13],
  AAPL: [231.4, 0.42],
  NVDA: [142.6, 2.15],
  TSLA: [301.2, -2.84],
  MSFT: [438.7, 0.31],
  VOO: [568.3, 0.55],
  GOOGL: [191.8, 1.07],
  BTC: [96400, 1.92],
  ETH: [3040, -0.86],
  SOL: [171.5, 3.4],
};

const CASH = { TWD: 385000, USD: 6200 };

// Small deterministic PRNG, so the demo looks the same on every load.
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

export interface DemoData {
  holdings: Holding[];
  settings: Settings;
  prices: Record<string, PriceEntry>;
  fxRate: FxRate;
  cashBalances: Record<string, number>;
  transactions: Transaction[];
  history: Snapshot[];
}

export function createDemoData(): DemoData {
  const today = todayDateString();
  const updatedAt = new Date().toISOString();
  const transactions: Transaction[] = TRADES.map(([daysAgo, assetClass, symbol, name, action, price, amount]) => ({
    date: addDays(today, -daysAgo),
    assetClass,
    symbol,
    name,
    action,
    price,
    amount,
  }));
  const holdings: Holding[] = processTransactions(transactions).holdings.map((h) => ({ ...h, id: `demo-${h.symbol}`, source: 'manual' }));
  const prices = Object.fromEntries(
    Object.entries(QUOTES).map(([symbol, [price, changePercent]]) => [symbol, { symbol, price, previousClose: price / (1 + changePercent / 100), updatedAt }]),
  );
  const fxRate: FxRate = { usdToTwd: 31.8, jpyToTwd: 0.208, updatedAt, source: 'auto' };

  // Each class's gain wanders from 0 to where it stood yesterday, on the cost
  // basis the trades above actually had on that day.
  const random = seededRandom(20260115);
  const days = 389;
  const closes = Object.fromEntries(Object.entries(prices).map(([symbol, p]) => [symbol, { ...p, price: p.previousClose }]));
  const end = snapshotFromView(buildPortfolioView(holdings, closes, CASH, fxRate), fxRate.usdToTwd, today)!;
  const gainPaths = Object.fromEntries(
    ASSET_CLASSES.map((c) => {
      const cost = end.classCostValues?.[c] ?? 0;
      const target = cost > 0 ? (end.classValues?.[c] ?? 0) / cost - 1 : 0;
      const step = c === 'crypto' ? 0.02 : c === 'cash' ? 0.0004 : 0.009;
      const walk = [0];
      for (let i = 1; i <= days; i++) walk.push(walk[i - 1] + (random() - 0.5) * 2 * step);
      // Bridge: bend the walk so it ends exactly on that gain.
      return [c, walk.map((v, i) => v + ((target - walk[days]) * i) / days)];
    }),
  ) as Record<AssetClass, number[]>;

  const history: Snapshot[] = [];
  for (let i = 1; i <= days; i++) {
    const date = addDays(today, i - days - 1);
    const held = processTransactions(transactions.filter((t) => t.date <= date)).holdings;
    // What hasn't been bought yet was still cash, and what was sold became it.
    const cash = transactions.reduce((sum, t) => {
      if (t.date <= date) return sum;
      const rate = CURRENCY_FOR_ASSET_CLASS[t.assetClass] === 'USD' ? fxRate.usdToTwd : 1;
      return sum + (t.action === 'buy' ? t.amount : -t.amount) * rate;
    }, CASH.TWD + CASH.USD * fxRate.usdToTwd);
    const classCostValues: Partial<Record<AssetClass, number>> = { cash };
    for (const h of held) classCostValues[h.assetClass] = (classCostValues[h.assetClass] ?? 0) + h.shares * h.avgCost;
    const classValues: Partial<Record<AssetClass, number>> = {};
    let totalValue = 0;
    let totalCost = 0;
    for (const c of ASSET_CLASSES) {
      const cost = classCostValues[c];
      if (cost === undefined) continue;
      const value = cost * (1 + gainPaths[c][i]);
      classValues[c] = value;
      const rate = c === 'us_stock' || c === 'crypto' ? fxRate.usdToTwd : 1;
      totalValue += value * rate;
      totalCost += cost * rate;
    }
    history.push({ date, totalValue, totalCost, classValues, classCostValues });
  }

  return {
    holdings,
    settings: {
      ...DEFAULT_SETTINGS,
      targetAllocation: { crypto: 15, us_stock: 40, tw_stock: 30, cash: 15 },
      goalTwd: 5_000_000,
    },
    prices,
    fxRate,
    cashBalances: CASH,
    transactions,
    history,
  };
}
