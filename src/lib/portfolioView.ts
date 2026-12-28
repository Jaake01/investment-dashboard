import type { AssetClass, Currency, FxRate, Holding, PriceEntry, Snapshot } from '../types';
import { ASSET_CLASSES, CURRENCY_FOR_ASSET_CLASS } from '../types';
import { computeHoldingMetrics, computeSnapshotTotals, convertToTwd, currencyFor, type HoldingMetrics } from './calculations';
import { compareCashCurrencies, twdRateForCashCurrency } from './cashLedger';
import { todayDateString } from './dates';

export interface Position extends HoldingMetrics {
  id: string;
  symbol: string;
  label: string;
  assetClass: AssetClass;
  currency: Currency;
  changePercent?: number; // since the previous close, see dayChangeFor
  // Null while the USD/TWD rate is unknown.
  valueTwd: number | null;
  costTwd: number | null;
  gainTwd: number | null;
  // Today's shares at the current price vs the previous close, so a purchase or
  // sale isn't mistaken for a price move. Null without a previous close.
  dayGain: number | null; // native currency
  dayGainTwd: number | null;
  weight: number; // % of total assets
}

// One currency of the 現金帳戶 ledger. Not a Holding: no price, no cost basis of
// its own, so it counts equally toward value and cost (zero gain).
export interface CashBalance {
  currency: string;
  amount: number;
  valueTwd: number | null;
  weight: number;
}

export interface ClassView {
  assetClass: AssetClass;
  currency: Currency;
  // In the class's own currency; 現金 can mix currencies, so it's in TWD.
  value: number | null;
  valueTwd: number | null;
  costTwd: number | null;
  gainTwd: number | null;
  gainPct: number | null;
  dayGainTwd: number | null;
  dayPct: number | null;
  weight: number;
}

export interface PortfolioView {
  positions: Position[];
  cashBalances: CashBalance[];
  classes: ClassView[]; // only those with something in them
  totalTwd: number | null;
  costTwd: number | null;
  gainTwd: number | null;
  gainPct: number | null;
  dayGainTwd: number | null;
  dayPct: number | null;
  // USD-denominated share of total assets, %.
  usdExposure: number;
  // Ledger currencies left out of every TWD figure for lack of a rate.
  missingRates: string[];
}

// Sum that is null as soon as one part is: a total that silently leaves out
// the USD holdings would look plausible and be wrong.
function sumOrNull(values: (number | null)[]): number | null {
  let total = 0;
  for (const v of values) {
    if (v === null) return null;
    total += v;
  }
  return total;
}

// Day gains are missing per symbol (some quote sources have no day change), so
// the rest still adds up; null only when nothing has one.
function sumKnown(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length > 0 ? known.reduce((a, b) => a + b, 0) : null;
}

function pctOf(part: number | null, whole: number | null): number | null {
  return part === null || whole === null || whole === 0 ? null : (part / whole) * 100;
}

function dayPctOf(dayGain: number | null, value: number | null): number | null {
  return dayGain === null || value === null ? null : pctOf(dayGain, value - dayGain);
}

// % since the previous close. Undefined unless the quote is from today: a
// stored one from an earlier day would report that day's move.
function dayChangeFor(quote: PriceEntry | undefined, today: string): number | undefined {
  if (!quote?.previousClose || !quote.updatedAt.startsWith(today)) return undefined;
  return (quote.price / quote.previousClose - 1) * 100;
}

export function buildPortfolioView(
  holdings: Holding[],
  prices: Record<string, PriceEntry>,
  ledger: Record<string, number>,
  fxRate: FxRate | null,
  today: string = todayDateString(),
): PortfolioView {
  const usdToTwd = fxRate?.usdToTwd ?? null;
  const jpyToTwd = fxRate?.jpyToTwd ?? null;

  const positions: Position[] = holdings.map((holding) => {
    const metrics = computeHoldingMetrics(holding, prices);
    const currency = currencyFor(holding);
    const changePercent = metrics.priceIsLive ? dayChangeFor(prices[holding.symbol], today) : undefined;
    const dayGain =
      changePercent === undefined ? null : metrics.marketValue - metrics.marketValue / (1 + changePercent / 100);
    return {
      ...metrics,
      id: holding.id,
      symbol: holding.symbol,
      label: holding.symbol || holding.name || '現金',
      assetClass: holding.assetClass,
      currency,
      changePercent,
      valueTwd: convertToTwd(metrics.marketValue, currency, usdToTwd),
      costTwd: convertToTwd(metrics.costValue, currency, usdToTwd),
      gainTwd: convertToTwd(metrics.gainLoss, currency, usdToTwd),
      dayGain,
      dayGainTwd: dayGain === null ? null : convertToTwd(dayGain, currency, usdToTwd),
      weight: 0,
    };
  });

  const cashBalances: CashBalance[] = Object.entries(ledger)
    .filter(([, amount]) => Math.abs(amount) >= 0.005)
    .sort(([a], [b]) => compareCashCurrencies(a, b))
    .map(([currency, amount]) => {
      const rate = twdRateForCashCurrency(currency, usdToTwd, jpyToTwd);
      return { currency, amount, valueTwd: rate === null ? null : amount * rate, weight: 0 };
    });
  const missingRates = cashBalances.filter((c) => c.valueTwd === null).map((c) => c.currency);
  const ledgerTwd = cashBalances.reduce((sum, c) => sum + (c.valueTwd ?? 0), 0);

  const holdingsTwd = sumOrNull(positions.map((p) => p.valueTwd));
  const holdingsCostTwd = sumOrNull(positions.map((p) => p.costTwd));
  const totalTwd = holdingsTwd === null ? null : holdingsTwd + ledgerTwd;
  const costTwd = holdingsCostTwd === null ? null : holdingsCostTwd + ledgerTwd;
  const gainTwd = totalTwd === null || costTwd === null ? null : totalTwd - costTwd;
  const dayGainTwd = sumKnown(positions.map((p) => p.dayGainTwd));

  for (const p of positions) p.weight = pctOf(p.valueTwd, totalTwd) ?? 0;
  for (const c of cashBalances) c.weight = pctOf(c.valueTwd, totalTwd) ?? 0;

  const classes = ASSET_CLASSES.flatMap((assetClass): ClassView[] => {
    const own = positions.filter((p) => p.assetClass === assetClass);
    const hasLedger = assetClass === 'cash' && cashBalances.length > 0;
    if (own.length === 0 && !hasLedger) return [];
    const extra = hasLedger ? ledgerTwd : 0;
    const add = (v: number | null) => (v === null ? null : v + extra);
    const valueTwd = add(sumOrNull(own.map((p) => p.valueTwd)));
    const classCostTwd = add(sumOrNull(own.map((p) => p.costTwd)));
    const classGainTwd = sumOrNull(own.map((p) => p.gainTwd));
    const classDayGainTwd = sumKnown(own.map((p) => p.dayGainTwd));
    return [
      {
        assetClass,
        currency: CURRENCY_FOR_ASSET_CLASS[assetClass],
        value: assetClass === 'cash' ? valueTwd : own.reduce((sum, p) => sum + p.marketValue, 0),
        valueTwd,
        costTwd: classCostTwd,
        gainTwd: classGainTwd,
        gainPct: pctOf(classGainTwd, classCostTwd),
        dayGainTwd: classDayGainTwd,
        dayPct: dayPctOf(classDayGainTwd, valueTwd),
        weight: pctOf(valueTwd, totalTwd) ?? 0,
      },
    ];
  });

  const usdTwd =
    positions.filter((p) => p.currency === 'USD').reduce((sum, p) => sum + (p.valueTwd ?? 0), 0) +
    cashBalances.filter((c) => c.currency === 'USD' || c.currency === 'USDT').reduce((sum, c) => sum + (c.valueTwd ?? 0), 0);

  return {
    positions,
    cashBalances,
    classes,
    totalTwd,
    costTwd,
    gainTwd,
    gainPct: pctOf(gainTwd, costTwd),
    dayGainTwd,
    dayPct: dayPctOf(dayGainTwd, totalTwd),
    usdExposure: pctOf(usdTwd, totalTwd) ?? 0,
    missingRates,
  };
}

// Today's point for the history charts. Null until the total can be expressed
// in TWD, or while there's nothing to record.
export function snapshotFromView(view: PortfolioView, usdToTwd: number | null, date: string): Snapshot | null {
  if (view.totalTwd === null || view.costTwd === null) return null;
  if (view.positions.length === 0 && view.cashBalances.length === 0) return null;
  // The rate only matters when there are USD holdings, and then it's known.
  const totals = computeSnapshotTotals(view.positions, usdToTwd ?? 1);
  const cash = view.classes.find((c) => c.assetClass === 'cash');
  return {
    date,
    totalValue: view.totalTwd,
    totalCost: view.costTwd,
    classValues: cash ? { ...totals.classValues, cash: cash.valueTwd ?? 0 } : totals.classValues,
    classCostValues: cash ? { ...totals.classCostValues, cash: cash.costTwd ?? 0 } : totals.classCostValues,
  };
}
