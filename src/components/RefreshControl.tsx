import { usePrices } from '../hooks/usePrices';
import { useFxRate } from '../hooks/useFxRate';
import { useCashLedger } from '../hooks/useCashLedger';
import { usePortfolio } from '../context/PortfolioContext';
import type { QuoteAutoRefreshState } from '../hooks/useQuoteAutoRefresh';

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
}

// Lives in Layout's app-header (top-right, visible on every page) rather
// than inside any one card — refreshing prices isn't specific to 總覽, and
// this way it's reachable without switching tabs. Used to live inline in
// SettingsPanel; moved out so it doesn't require opening 設定 first.
export function RefreshControl({ autoRefresh, historyError }: { autoRefresh: QuoteAutoRefreshState; historyError: string }) {
  const { prices } = usePortfolio();
  const {
    refreshFxRate,
    updatedAt: fxUpdatedAt,
    isRefreshing: isFxRefreshing,
    error: fxError,
  } = useFxRate();
  const { refreshPrices, isRefreshing, errors: priceErrors } = usePrices();
  const { refreshCashLedger, isRefreshing: isCashLedgerRefreshing, error: cashLedgerError } = useCashLedger();

  const isAnyRefreshing = isRefreshing || isFxRefreshing || isCashLedgerRefreshing;
  // Surfaced here too (not just in SettingsPanel's status section) — this
  // button moved out of 設定 into the global header, so a failure needs to be
  // visible without switching tabs, otherwise a failed refresh looks
  // identical to a successful one that just returned unchanged prices.
  // Deduped — a flat-rate-limit failure (see twelvedata.ts's 429 handling)
  // throws the exact same message for both the price loop and the FX rate
  // (both hit Twelve Data), which would otherwise double up here even
  // though priceErrors is already deduped within itself.
  const refreshErrors = Array.from(new Set([...priceErrors, fxError, cashLedgerError, autoRefresh.error, historyError].filter((e): e is string => Boolean(e))));

  const handleRefreshAll = async () => {
    await Promise.all([refreshPrices(), refreshFxRate(), refreshCashLedger()]);
  };

  // "最後刷新時間" — the most recent of any price entry's own timestamp
  // (see usePrices.ts's applyPriceUpdates) and the FX rate's, rather than a
  // separate tracked field: (unlike a timestamp set only here) survives a page reload since prices/
  // fxRate are themselves persisted to localStorage.
  // Only shown before the once-a-minute refresh has something to say.
  const priceTimestamps = Object.values(prices)
    .map((p) => new Date(p.updatedAt).getTime())
    .filter((t) => Number.isFinite(t));
  const lastRefreshedMs = Math.max(...priceTimestamps, fxUpdatedAt ? new Date(fxUpdatedAt).getTime() : -Infinity);
  const lastRefreshedLabel = Number.isFinite(lastRefreshedMs) ? new Date(lastRefreshedMs).toLocaleString('zh-TW') : null;

  return (
    <div className="refresh-control">
      <button className="btn btn-primary" onClick={handleRefreshAll} disabled={isAnyRefreshing}>
        {isAnyRefreshing ? '刷新中…' : '立即刷新報價'}
      </button>
      {!autoRefresh.lastUpdatedAt && (
        <span className="last-refreshed-label">{lastRefreshedLabel ? `最後刷新：${lastRefreshedLabel}` : '尚未刷新過'}</span>
      )}
      {autoRefresh.enabled && (
        <span className={`live-stream-label ${autoRefresh.lastUpdatedAt && !autoRefresh.error ? 'live-stream-live' : ''}`}>
          <span className="live-stream-dot" aria-hidden="true" />
          {autoRefresh.lastUpdatedAt
            ? `每分鐘自動更新：${formatTime(autoRefresh.lastUpdatedAt)}`
            : '每分鐘自動更新：讀取中…'}
        </span>
      )}
      {refreshErrors.length > 0 && (
        <span className="refresh-error-label">刷新失敗：{refreshErrors.join('；')}</span>
      )}
    </div>
  );
}
