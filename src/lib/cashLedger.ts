import Papa from 'papaparse';
import { CsvImportError, fetchCsvText, normalizeHeader } from './csv';

// Preferred display order for cash-ledger currencies; anything else (a 5th
// currency someone starts using in the sheet) sorts alphabetically after.
const CASH_CURRENCY_ORDER = ['TWD', 'USD', 'USDT', 'JPY'];

export function compareCashCurrencies(a: string, b: string): number {
  const rank = (c: string) => (CASH_CURRENCY_ORDER.includes(c) ? CASH_CURRENCY_ORDER.indexOf(c) : CASH_CURRENCY_ORDER.length);
  return rank(a) - rank(b) || a.localeCompare(b);
}

// USDT is treated 1:1 with USD for TWD conversion, same as crypto
// is priced in USD elsewhere in this app (see CURRENCY_FOR_ASSET_CLASS).
// Returns null when the currency needs a rate that hasn't been fetched yet.
export function twdRateForCashCurrency(currency: string, usdToTwd: number | null, jpyToTwd: number | null): number | null {
  if (currency === 'TWD') return 1;
  if (currency === 'USD' || currency === 'USDT') return usdToTwd;
  if (currency === 'JPY') return jpyToTwd;
  return null;
}

export interface CashLedgerEntry {
  date: string;
  currency: string;
  amount: number;
}

// Reads the append-only "現金帳戶" ledger tab (date/currency/type/amount/note)
// kept in sync with 交易紀錄 via an Apps Script trigger — 買入扣款 rows are
// negative, 賣出入帳/初始餘額 rows are positive, so summing D by currency
// (B) directly yields the current balance per currency. Rows missing a
// currency or a parseable amount are skipped rather than failing the whole
// import, matching fetchPriceHistorySheet's leniency for this kind of read-only
// informational sheet.
export function parseCashLedgerCsv(csvText: string): CashLedgerEntry[] {
  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });
  if (result.errors.length > 0) {
    throw new CsvImportError(`現金帳戶 Sheet 解析失敗：${result.errors[0].message}`);
  }

  const rows = result.data;
  if (rows.length === 0) return [];

  const dateKey = ['date', '日期'].find((k) => k in rows[0]);
  const currencyKey = ['currency', '幣別'].find((k) => k in rows[0]);
  const amountKey = ['amount', '金額'].find((k) => k in rows[0]);
  if (!currencyKey || !amountKey) {
    throw new CsvImportError('現金帳戶 Sheet 需要有「幣別」和「金額」兩個欄位（標題列）');
  }

  const entries: CashLedgerEntry[] = [];
  for (const row of rows) {
    const currency = (row[currencyKey] ?? '').trim().toUpperCase();
    const amount = Number((row[amountKey] ?? '').replace(/[,$\s]/g, ''));
    if (!currency || !Number.isFinite(amount)) continue;
    entries.push({ date: dateKey ? (row[dateKey] ?? '').trim() : '', currency, amount });
  }
  return entries;
}

export function computeCashBalances(entries: CashLedgerEntry[]): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const entry of entries) {
    balances[entry.currency] = (balances[entry.currency] ?? 0) + entry.amount;
  }
  return balances;
}

export async function fetchCashLedgerSheet(url: string): Promise<Record<string, number>> {
  if (!url.trim()) return {};

  return computeCashBalances(parseCashLedgerCsv(await fetchCsvText(url, '現金帳戶 Sheet')));
}
