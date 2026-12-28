import { useEffect } from 'react';
import { ChartNoAxesCombined, Eye, EyeOff, LayoutDashboard, List, ReceiptText, RefreshCw, Settings as SettingsIcon, TriangleAlert, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDataSync } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { useUi } from '../context/UiContext';
import { hrefFor, useRoute, type Page } from '../hooks/useRoute';
import { isDemo, leaveDemo } from '../lib/demo';
import { formatTime } from '../lib/format';
import { AnalysisPage } from '../pages/AnalysisPage';
import { HoldingsPage } from '../pages/HoldingsPage';
import { OverviewPage } from '../pages/OverviewPage';
import { RealizedPage } from '../pages/RealizedPage';
import { SettingsPage } from '../pages/SettingsPage';
import { WelcomePage } from '../pages/WelcomePage';
import { HoldingDetail } from './HoldingDetail';

const NAV: { page: Page; label: string; Icon: typeof List }[] = [
  { page: 'overview', label: '總覽', Icon: LayoutDashboard },
  { page: 'holdings', label: '持股', Icon: List },
  { page: 'analysis', label: '分析', Icon: ChartNoAxesCombined },
  { page: 'realized', label: '損益', Icon: ReceiptText },
  { page: 'settings', label: '設定', Icon: SettingsIcon },
];
const TITLES: Record<Page, string> = { overview: '總覽', holdings: '持股清單', analysis: '分析', realized: '已實現損益', settings: '設定' };

function Nav({ current }: { current: Page }) {
  return (
    <nav className="nav" aria-label="主選單">
      <a className="brand" href={hrefFor('overview')}>
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
        投資儀表板
      </a>
      {NAV.map(({ page, label, Icon }) => (
        <a key={page} className="nav-link" href={hrefFor(page)} aria-current={page === current ? 'page' : undefined}>
          <Icon size={20} aria-hidden="true" />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

function TopActions() {
  const { isRefreshing, refreshAll, status } = useDataSync();
  const { hideAmounts, toggleHideAmounts, showToast } = useUi();
  const { fxRate } = usePortfolio();
  const updatedAt = status.quotes.updatedAt ?? fxRate?.updatedAt ?? null;
  const failed = status.quotes.state === 'error';

  const refresh = async () => {
    const errors = await refreshAll();
    if (errors.length > 0) showToast(errors.join('；'), { tone: 'error' });
    else showToast('已更新到最新資料');
  };

  return (
    <div className="top-actions">
      {!isDemo && updatedAt && (
        <span className={`live ${failed ? 'live-failed' : ''}`} title={failed ? status.quotes.error : '每分鐘自動更新'}>
          <i aria-hidden="true" />
          {formatTime(updatedAt)} <span className="live-suffix">{failed ? '更新失敗，稍後重試' : '更新'}</span>
        </span>
      )}
      <button type="button" className="icon-btn" aria-pressed={hideAmounts} aria-label={hideAmounts ? '顯示金額' : '隱藏金額'} title={hideAmounts ? '顯示金額' : '隱藏金額'} onClick={toggleHideAmounts}>
        {hideAmounts ? <EyeOff size={19} /> : <Eye size={19} />}
      </button>
      {!isDemo && (
        <button type="button" className="icon-btn" aria-label="重新整理全部資料" title="重新整理全部資料" disabled={isRefreshing} onClick={refresh}>
          <RefreshCw size={18} className={isRefreshing ? 'spinning' : ''} />
        </button>
      )}
    </div>
  );
}

// Sheet problems would otherwise only show on the settings page, while the
// numbers everywhere else quietly go stale.
function SyncErrors({ page }: { page: Page }) {
  const { status } = useDataSync();
  const errors = (['holdings', 'cash', 'history'] as const).filter((id) => status[id].state === 'error').map((id) => status[id].error);
  if (errors.length === 0) return null;
  return (
    <div className="banner banner-warning" role="status">
      <TriangleAlert size={18} />
      <div>
        <strong>有資料沒有同步成功，目前顯示的是上次的結果</strong>
        <p>{errors.join('；')}</p>
      </div>
      {page !== 'settings' && (
        <a className="btn" href={hrefFor('settings')}>
          檢查設定
        </a>
      )}
    </div>
  );
}

function Toasts() {
  const { toasts, dismissToast } = useUi();
  return (
    <div className="toasts" role="status">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          <span>{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button type="button" className="toast-close" aria-label="關閉通知" onClick={() => dismissToast(t.id)}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function AppShell() {
  const page = useRoute();
  const { settings, view, transactions } = usePortfolio();
  const { user } = useAuth();
  const { detailId, openDetail } = useUi();

  // 'system' leaves data-theme off, so the media query in index.css decides.
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
    root.dataset.up = settings.upColor;
  }, [settings.theme, settings.upColor]);

  useEffect(() => {
    document.title = page === 'overview' ? '投資儀表板' : `${TITLES[page]}｜投資儀表板`;
  }, [page]);

  const isEmpty = view.positions.length === 0 && view.cashBalances.length === 0 && transactions.length === 0;
  const showWelcome = isEmpty && !user && page !== 'settings';

  return (
    <div className="shell">
      <Nav current={page} />
      <div className="content">
        {isDemo && (
          <div className="demo-bar">
            <span>虛構的示範資料，變更不會儲存。</span>
            <button type="button" className="btn" onClick={leaveDemo}>
              離開示範
            </button>
          </div>
        )}
        <main>
          {showWelcome ? (
            <WelcomePage />
          ) : (
            <>
              <header className="page-header">
                <h1>{TITLES[page]}</h1>
                <TopActions />
              </header>
              <SyncErrors page={page} />
              {page === 'overview' && <OverviewPage />}
              {page === 'holdings' && <HoldingsPage />}
              {page === 'analysis' && <AnalysisPage />}
              {page === 'realized' && <RealizedPage />}
              {page === 'settings' && <SettingsPage />}
            </>
          )}
        </main>
      </div>
      {detailId && <HoldingDetail key={detailId} id={detailId} onClose={() => openDetail(null)} />}
      <Toasts />
    </div>
  );
}
