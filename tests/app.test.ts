import { afterEach, describe, expect, it, vi } from 'vitest';
import { packCircles, squarify } from '../src/components/charts/layout';
import { niceScale } from '../src/components/charts/scale';
import { createBackup, parseBackup, toCsv } from '../src/lib/backup';
import { toQuote } from '../src/lib/chartQuotes';
import { createDemoData } from '../src/lib/demo';
import { formatCompact, formatMoney, formatPercent, formatPrice, formatShares, toneOf } from '../src/lib/format';
import { buildPortfolioView } from '../src/lib/portfolioView';
import { nextFxRate, quoteItemsFor, refreshQuotes } from '../src/lib/quoteRefresh';
import { DEFAULT_SETTINGS, hasRemovedSettings, normalizeSettings } from '../src/lib/settings';
import { FX, holding } from './helpers';

describe('formatting', () => {
  it('writes amounts with a sign that is not lost to rounding', () => {
    expect(formatMoney(1234.5, 'TWD')).toBe('NT$1,235');
    expect(formatMoney(-56, 'USD', { signed: true })).toBe('−US$56');
    expect(formatMoney(-0.2, 'USD', { signed: true })).toBe('US$0');
  });
  it('keeps the digits a price needs', () => {
    expect(formatPrice(0.012345, 'USD')).toBe('US$0.01235');
    expect(formatPrice(1.105, 'USD')).toBe('US$1.105');
    expect(formatPrice(182, 'USD')).toBe('US$182.00');
    expect(formatPrice(2178.83, 'TWD')).toBe('NT$2,178.8');
    expect(formatPrice(87639.9, 'USD')).toBe('US$87,640');
  });
  it('uses 萬 and 億', () => {
    expect(formatCompact(5_021_000)).toBe('502.1萬');
    expect(formatCompact(-120_000_000)).toBe('−1.2億');
  });
  it('never colours a rounded zero', () => {
    expect(formatPercent(0.04, 1)).toBe('0.0%');
    expect(toneOf(0.04, 1)).toBe('flat');
    expect(toneOf(-0.06, 1)).toBe('down');
  });
  it('shows small crypto amounts', () => expect(formatShares(0.00012345, 'crypto')).toBe('0.00012345'));
});

describe('settings', () => {
  it('fills in what an older version did not have, and drops what it no longer uses', () => {
    const stored = { sheetUrl: 'https://x', theme: 'dark' as const, snapshotsUrl: 'https://y' };
    const settings = normalizeSettings(stored);
    expect(settings).toMatchObject({ sheetUrl: 'https://x', theme: 'dark', upColor: 'red' });
    expect(settings).not.toHaveProperty('snapshotsUrl');
  });
  it('starts a new install empty', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.sheetUrl).toBe('');
  });
  it('drops API keys saved by older versions', () => {
    const stored = { sheetUrl: 'https://x', priceProvider: 'finnhub', apiKey: 'a', finnhubApiKey: 'b', twelveDataApiKey: 'c' };
    expect(hasRemovedSettings(stored)).toBe(true);
    expect(normalizeSettings(stored)).toEqual({ ...DEFAULT_SETTINGS, sheetUrl: 'https://x' });
  });
});

describe('backup', () => {
  const settings = { ...DEFAULT_SETTINGS, goalTwd: 5 };
  const text = createBackup([holding('A', 'us_stock', 1, 2)], settings, [{ date: '2026-01-01', totalValue: 1 }]);
  it('round-trips, dropping API keys from an older file', () => {
    expect(parseBackup(text.replace('"goalTwd"', '"finnhubApiKey": "secret", "goalTwd"')).settings).not.toHaveProperty('finnhubApiKey');
    const backup = parseBackup(text);
    expect(backup.holdings).toEqual([holding('A', 'us_stock', 1, 2)]);
    expect(backup.settings.goalTwd).toBe(5);
    expect(backup.localHistory).toHaveLength(1);
  });
  it('refuses anything else', () => {
    expect(() => parseBackup('nope')).toThrow('JSON');
    expect(() => parseBackup('{}')).toThrow('備份檔');
    expect(() => parseBackup(text.replace('"shares": 1', '"shares": "x"'))).toThrow('不完整');
  });
  it('escapes CSV cells and disarms formulas', () => {
    expect(toCsv([['a,b', '"q"', '=1+1', -5, null]])).toBe('"a,b","""q""",\'=1+1,-5,');
  });
});

describe('quotes', () => {
  afterEach(() => vi.unstubAllGlobals());
  describe('without a recent trade', () => {
    const items = [{ symbol: '020020', assetClass: 'cash' as const }];
    const last = { '020020': { symbol: '020020', price: 23.26, previousClose: 23, updatedAt: '2026-01-01T00:00:00Z' } };
    const refresh = (answer: object, prices = {}) => {
      vi.stubGlobal('fetch', async (url: string) =>
        Response.json(
          url.includes('020020') ? { '020020.TW': answer } : url.includes('TWD') ? { 'TWD=X': { bars: [{ t: 0, c: 30 }] } } : {},
        ),
      );
      return refreshQuotes(items, DEFAULT_SETTINGS, prices, { withFallbacks: false });
    };
    const idle = { bars: [], time: Date.now() - 6 * 86_400_000 };

    it('keeps the last known price, unchanged today', async () => {
      const result = await refresh(idle, last);
      expect(result).toMatchObject({ complete: true, errors: [], missing: [] });
      expect(result.entries).toMatchObject([{ price: 23.26, previousClose: 23.26 }]);
    });
    it('says which symbol has no price at all, and is not complete', async () => {
      const result = await refresh(idle);
      expect(result.complete).toBe(false);
      expect(result.errors).toEqual(['020020：近期無成交，也沒有先前的報價']);
    });
    it('is not confused with a failure', async () => {
      expect(await refresh({ bars: [], time: Date.now() }, last)).toMatchObject({ complete: false, entries: [] });
    });
  });
  it('compares with the previous close, which on a day without trading is the price itself', () => {
    const bars = [{ t: Date.parse('2026-01-08T01:00:00Z'), c: 100 }, { t: Date.parse('2026-01-09T01:00:00Z'), c: 110 }];
    expect(toQuote(bars, undefined, '2026-01-09')).toMatchObject({ price: 110, previousClose: 100 });
    expect(toQuote(bars, undefined, '2026-01-10')).toMatchObject({ price: 110, previousClose: 110 });
  });
  it('asks once per symbol and never for a currency', () => {
    const items = quoteItemsFor([holding('A', 'us_stock', 1, 1), holding('A', 'us_stock', 2, 1, { id: 'b' }), holding('USD', 'cash', 1, 1), holding('', 'cash', 1, 1)]);
    expect(items.map((i) => i.symbol)).toEqual(['A']);
  });
  it('keeps the last known rate', () => {
    const result = { entries: [], missing: [], complete: false, errors: [] };
    expect(nextFxRate(FX, result)).toBe(FX);
    expect(nextFxRate(FX, { ...result, usdToTwd: 31 })).toMatchObject({ usdToTwd: 31, jpyToTwd: 0.2 });
    expect(nextFxRate(null, { ...result, jpyToTwd: 0.2 })).toBeNull();
  });
});

describe('charts', () => {
  it('picks round ticks covering the data', () => {
    expect(niceScale([3, 97], 4)).toMatchObject({ min: 0, max: 100, ticks: [0, 25, 50, 75, 100] });
    expect(niceScale([-5, -20], 4, true).max).toBe(0);
    expect(niceScale([], 4).ticks).toHaveLength(2);
  });
  it('fills the treemap in proportion', () => {
    const rects = squarify([50, 30, 20], { x: 0, y: 0, w: 200, h: 100 });
    expect(rects.map((r) => Math.round(r.w * r.h))).toEqual([10_000, 6_000, 4_000]);
  });
  it('packs bubbles without overlap, inside the box', () => {
    const values = [400, 300, 120, 80, 60, 40, 20, 10, 5, 1];
    const circles = packCircles(values, values.map((_, i) => i % 3), 3, 358, 340);
    for (const [i, a] of circles.entries()) {
      expect(a.x - a.r).toBeGreaterThanOrEqual(-0.01);
      expect(a.x + a.r).toBeLessThanOrEqual(358.01);
      expect(a.y - a.r).toBeGreaterThanOrEqual(-0.01);
      expect(a.y + a.r).toBeLessThanOrEqual(340.01);
      for (const b of circles.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    }
  });
});

it('demo data is consistent with itself', () => {
  const demo = createDemoData();
  const view = buildPortfolioView(demo.holdings, demo.prices, demo.cashBalances, demo.fxRate);
  expect(view.positions.every((p) => p.priceIsLive)).toBe(true);
  // Yesterday's point plus today's gain is today's total.
  expect(demo.history.at(-1)!.totalValue + view.dayGainTwd!).toBeCloseTo(view.totalTwd!, -1);
});
