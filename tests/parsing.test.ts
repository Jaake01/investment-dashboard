import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeCashBalances, parseCashLedgerCsv } from '../src/lib/cashLedger';
import { fetchAndParseSheet, parseDailyAssetCsv, parseHoldingsCsv, parseTransactionsCsv } from '../src/lib/csv';
import { addDays, daysBetween, normalizeDate } from '../src/lib/dates';
import { guessAssetClassFromSymbol, looksLikeTwSymbol } from '../src/lib/symbolClass';

const LEDGER_HEADER = '交易日期,類別,代號,動作,成交價格,成交金額,幣別';

describe('normalizeDate', () => {
  it.each([
    ['2026-08-06', '2026-08-06'],
    ['2026/8/6', '2026-08-06'],
    ['2026.08.06', '2026-08-06'],
    ['20260806', '2026-08-06'],
    ['2026-08-06 09:30', '2026-08-06'],
  ])('reads %s', (raw, expected) => expect(normalizeDate(raw)).toBe(expected));

  it.each(['', '8/6/2026', '2026-02-30', '2026-13-01', 'abc', undefined])('rejects %s', (raw) => expect(normalizeDate(raw)).toBeNull());

  it('does calendar arithmetic across month and year ends', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2);
  });
});

describe('symbol classes', () => {
  it.each(['2330', '0050', '020020', '00937B', '00631L', '2881A'])('%s is Taiwanese', (s) => {
    expect(looksLikeTwSymbol(s)).toBe(true);
    expect(guessAssetClassFromSymbol(s)).toBe('tw_stock');
  });
  it('tells crypto and US stocks apart', () => {
    expect(guessAssetClassFromSymbol('btc')).toBe('crypto');
    expect(guessAssetClassFromSymbol('BRK.B')).toBe('us_stock');
  });
});

describe('transaction ledger', () => {
  it('parses the published format, thousands separators and blank rows included', () => {
    const rows = parseTransactionsCsv(`${LEDGER_HEADER}\n2026/1/5,美股,aapl,買入,$180,"1,800",USD\n,,,,,,\n2026-01-06,台股,2330,賣出,1000,5000,TWD\n`);
    expect(rows).toEqual([
      { date: '2026-01-05', assetClass: 'us_stock', symbol: 'AAPL', name: undefined, action: 'buy', price: 180, amount: 1800 },
      { date: '2026-01-06', assetClass: 'tw_stock', symbol: '2330', name: undefined, action: 'sell', price: 1000, amount: 5000 },
    ]);
  });
  it('names the Sheet row that is wrong', () => {
    expect(() => parseTransactionsCsv(`${LEDGER_HEADER}\n2026-01-05,美股,AAPL,持有,1,1,USD`)).toThrow('第 2 列的「動作」');
    expect(() => parseTransactionsCsv(`${LEDGER_HEADER}\n昨天,美股,AAPL,買入,1,1,USD`)).toThrow('不是有效日期');
    expect(() => parseTransactionsCsv(`${LEDGER_HEADER}\n2026-01-05,美股,AAPL,買入,一百,1,USD`)).toThrow('不是有效數字');
  });
  it('requires its columns', () => expect(() => parseTransactionsCsv('代號,動作\nAAPL,買入')).toThrow('欄位不完整'));
});

describe('other Sheets', () => {
  it('reads a holdings snapshot, guessing missing classes', () => {
    expect(parseHoldingsCsv('Symbol,Shares,Avg Cost\n2330,100,900\nBTC,0.5,60000').map((h) => [h.symbol, h.assetClass, h.avgCost])).toEqual([
      ['2330', 'tw_stock', 900],
      ['BTC', 'crypto', 60000],
    ]);
  });
  it('adds up the cash ledger by currency', () => {
    const entries = parseCashLedgerCsv('日期,幣別,類型,金額\n2026-01-01,TWD,初始餘額,"10,000"\n2026-01-02,twd,買入扣款,-2500\n2026-01-02,USD,入帳,50\n2026-01-03,USD,入帳,待確認');
    expect(computeCashBalances(entries)).toEqual({ TWD: 7500, USD: 50 });
  });
  it('reads daily assets, and says so when it is the wrong tab', () => {
    const [day] = parseDailyAssetCsv('日期,總市值(TWD),總成本(TWD),美股市值(USD),美股成本(USD)\n2026/1/2,"1,000",800,10,8');
    expect(day).toMatchObject({ date: '2026-01-02', totalValue: 1000, totalCost: 800, classValues: { us_stock: 10 }, classCostValues: { us_stock: 8 } });
    expect(() => parseDailyAssetCsv('代號,動作\nA,買入')).toThrow('每日資產數據');
  });
});

describe('fetchAndParseSheet', () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (body: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }));

  it('derives holdings from a ledger', async () => {
    respond(`${LEDGER_HEADER}\n2026-01-05,美股,AAPL,買入,100,1000,USD\n2026-01-06,美股,AAPL,賣出,120,240,USD`);
    const { rows, transactions } = await fetchAndParseSheet('https://example.com');
    expect(transactions).toHaveLength(2);
    expect(rows[0]).toMatchObject({ symbol: 'AAPL', shares: 8, avgCost: 100 });
  });
  it('recognizes a web page and an HTTP error', async () => {
    respond('<!doctype html><html></html>');
    await expect(fetchAndParseSheet('https://example.com')).rejects.toThrow('不是 CSV');
    respond('', 404);
    await expect(fetchAndParseSheet('https://example.com')).rejects.toThrow('HTTP 404');
  });
});
