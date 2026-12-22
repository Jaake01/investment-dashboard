import { useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { fetchChartFxRates } from '../lib/chartQuotes';
import { fetchTwelveDataQuote } from '../lib/priceProviders/twelvedata';
import { PriceFetchError } from '../lib/priceProviders/errors';
import { activeApiKeyFor } from '../types';

// Manual-only, like usePrices.ts: the FX rate is fetched solely by the
// 「立即刷新報價」 button (RefreshControl), alongside prices. Comes from
// my-chart's quote worker; Twelve Data (if a key is set) is the fallback.
export function useFxRate() {
  const { settings, fxRate, setFxRate } = usePortfolio();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');

  const hasTwelveData = settings.priceProvider === 'twelvedata' && activeApiKeyFor(settings).trim().length > 0;

  // USD/TWD and JPY/TWD succeed or fail independently — one failing shouldn't
  // block the other. A rate that
  // fails to fetch keeps its last known value rather than being cleared.
  const refreshFxRate = async () => {
    setIsRefreshing(true);
    const apiKey = activeApiKeyFor(settings);
    const errors: string[] = [];
    let usdToTwd = fxRate?.usdToTwd;
    let jpyToTwd = fxRate?.jpyToTwd;

    const live = await fetchChartFxRates().catch((): Awaited<ReturnType<typeof fetchChartFxRates>> => ({}));
    const resolveRate = async (pair: string, liveRate: number | undefined): Promise<number | undefined> => {
      if (liveRate !== undefined) return liveRate;
      try {
        if (hasTwelveData) return (await fetchTwelveDataQuote(pair, apiKey)).price;
        errors.push(`${pair} 匯率刷新失敗`);
      } catch (err) {
        errors.push(err instanceof PriceFetchError ? err.message : `${pair} 匯率刷新失敗`);
      }
      return undefined;
    };
    const newUsdToTwd = await resolveRate('USD/TWD', live.usdToTwd);
    const newJpyToTwd = await resolveRate('JPY/TWD', live.jpyToTwd);
    usdToTwd = newUsdToTwd ?? usdToTwd;
    jpyToTwd = newJpyToTwd ?? jpyToTwd;

    // Only when something was actually fetched, so a total failure doesn't
    // stamp the old rates with a new time.
    if (usdToTwd !== undefined && (newUsdToTwd !== undefined || newJpyToTwd !== undefined)) {
      setFxRate({ usdToTwd, jpyToTwd, updatedAt: new Date().toISOString(), source: 'auto' });
    }
    // Deduped — a flat-rate-limit failure (see twelvedata.ts's 429 handling)
    // throws the exact same message for both pairs, which would otherwise
    // join into one confusing "msg；msg" string instead of showing once.
    setError(Array.from(new Set(errors)).join('；'));
    setIsRefreshing(false);
  };

  const effectiveUsdToTwd = fxRate?.usdToTwd ?? null;
  const effectiveJpyToTwd = fxRate?.jpyToTwd ?? null;
  const updatedAt = fxRate?.updatedAt ?? null;

  return { refreshFxRate, isRefreshing, error, effectiveUsdToTwd, effectiveJpyToTwd, updatedAt };
}
