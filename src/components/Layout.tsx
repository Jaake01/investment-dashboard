import { useEffect, useState } from 'react';
import { PortfolioSummary } from './PortfolioSummary';
import { CurrencyBreakdown } from './CurrencyBreakdown';
import { CashLedgerCard } from './CashLedgerCard';
import { AllocationBubbleChart } from './AllocationBubbleChart';
import { HoldingsTable } from './HoldingsTable';
import { TrendChart } from './TrendChart';
import { RealizedGains } from './RealizedGains';
import { RefreshControl } from './RefreshControl';
import { SettingsPanel } from './SettingsPanel';
import { useAutoSync } from '../hooks/useAutoSync';
import { useCashLedger } from '../hooks/useCashLedger';
import { useRemoteSnapshots } from '../hooks/useRemoteSnapshots';
import { useCryptoLivePrices } from '../hooks/useCryptoLivePrices';
import { useUsStockAutoRefresh } from '../hooks/useUsStockAutoRefresh';
import { usePortfolio } from '../context/PortfolioContext';

type Page = 'overview' | 'realized' | 'settings';

export function Layout() {
  const [page, setPage] = useState<Page>('overview');
  const { settings } = usePortfolio();

  // Mounted here (not just inside SettingsPanel) so Sheet auto-sync, the
  // cash-ledger refresh and the remote daily-snapshot merge all run as soon as
  // the app loads, regardless of which tab is open — Layout is always
  // mounted, SettingsPanel isn't. Each hook dedupes its own background
  // behavior across multiple mounted instances, so SettingsPanel can still
  // call these itself for its status display. Prices/FX are manual-only
  // (RefreshControl), so usePrices isn't mounted here — except crypto, which
  // streams live from Binance (no API key, no Twelve Data credits).
  useAutoSync();
  useCashLedger();
  useRemoteSnapshots();
  const cryptoStreamStatus = useCryptoLivePrices();
  // US stocks: once a minute via Finnhub while the market is open.
  const usStockRefresh = useUsStockAutoRefresh();

  // 'system' leaves no data-theme attribute set, so the OS-driven
  // prefers-color-scheme media query in index.css takes over naturally.
  // The toggle itself lives in SettingsPanel; this just needs to run
  // regardless of which tab is active, hence it's here rather than there.
  useEffect(() => {
    if (settings.theme === 'system') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.dataset.theme = settings.theme;
    }
  }, [settings.theme]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>投資儀表板</h1>
        <div className="app-header-row">
          <nav className="tab-bar app-header-tabs">
            <button
              className={`tab-button ${page === 'overview' ? 'active' : ''}`}
              onClick={() => setPage('overview')}
            >
              總覽
            </button>
            <button
              className={`tab-button ${page === 'realized' ? 'active' : ''}`}
              onClick={() => setPage('realized')}
            >
              已實現損益
            </button>
            <button
              className={`tab-button ${page === 'settings' ? 'active' : ''}`}
              onClick={() => setPage('settings')}
            >
              設定
            </button>
          </nav>
          {/* Same row as the tab buttons (not the title above) — visible on
              every page, not just 總覽, since refreshing isn't tab-specific. */}
          <RefreshControl cryptoStreamStatus={cryptoStreamStatus} usStockRefresh={usStockRefresh} />
        </div>
      </header>
      <main className="app-main">
        {page === 'overview' && (
          <>
            <PortfolioSummary />
            <CurrencyBreakdown />
            <CashLedgerCard />
            <AllocationBubbleChart />
            <TrendChart />
            <HoldingsTable />
          </>
        )}
        {page === 'realized' && <RealizedGains />}
        {page === 'settings' && <SettingsPanel />}
      </main>
    </div>
  );
}
