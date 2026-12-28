import { useState } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { fetchChartFxRates } from '../lib/chartQuotes';

// Fetched by the 「立即刷新報價」 button (RefreshControl) and once a minute by
// useQuoteAutoRefresh. Comes from my-chart's quote worker.
export function useFxRate() {
  const { fxRate, setFxRate } = usePortfolio();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');

  // USD/TWD and JPY/TWD succeed or fail independently — one failing shouldn't
  // block the other. A rate that
  // fails to fetch keeps its last known value rather than being cleared.
  const refreshFxRate = async () => {
    setIsRefreshing(true);
    const errors: string[] = [];
    let usdToTwd = fxRate?.usdToTwd;
    let jpyToTwd = fxRate?.jpyToTwd;

    const live = await fetchChartFxRates().catch((): Awaited<ReturnType<typeof fetchChartFxRates>> => ({}));
    const newUsdToTwd = live.usdToTwd;
    const newJpyToTwd = live.jpyToTwd;
    if (newUsdToTwd === undefined) errors.push('USD/TWD 匯率刷新失敗');
    if (newJpyToTwd === undefined) errors.push('JPY/TWD 匯率刷新失敗');
    usdToTwd = newUsdToTwd ?? usdToTwd;
    jpyToTwd = newJpyToTwd ?? jpyToTwd;

    // Only when something was actually fetched, so a total failure doesn't
    // stamp the old rates with a new time.
    if (usdToTwd !== undefined && (newUsdToTwd !== undefined || newJpyToTwd !== undefined)) {
      setFxRate({ usdToTwd, jpyToTwd, updatedAt: new Date().toISOString(), source: 'auto' });
    }
    setError(errors.join('；'));
    setIsRefreshing(false);
  };

  const effectiveUsdToTwd = fxRate?.usdToTwd ?? null;
  const effectiveJpyToTwd = fxRate?.jpyToTwd ?? null;
  const updatedAt = fxRate?.updatedAt ?? null;

  return { refreshFxRate, isRefreshing, error, effectiveUsdToTwd, effectiveJpyToTwd, updatedAt };
}
