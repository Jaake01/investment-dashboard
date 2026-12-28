import { useMemo, useState } from 'react';
import { ChartLine, Target } from 'lucide-react';
import { AllocationCard } from '../components/AllocationCard';
import { Card, Delta, EmptyState, Segmented, SymbolIcon } from '../components/ui';
import { TimeSeriesChart } from '../components/charts/TimeSeriesChart';
import { useDataSync } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { useAmounts, useUi } from '../context/UiContext';
import { hrefFor } from '../hooks/useRoute';
import { sumRealizedTwd } from '../lib/analytics';
import { classColor } from '../lib/classColor';
import { todayDateString } from '../lib/dates';
import { toneOf } from '../lib/format';
import { DEFAULT_RANGE, historySeries, RANGE_OPTIONS, type RangeDays } from '../lib/historySeries';
import { ASSET_CLASS_LABELS } from '../types';

const DAY_CHANGE_NOTE = '依每檔持股最新報價與前一個收盤價的差額計算；休市日為 0，加密貨幣從台灣時間早上 8 點起算。不含匯率變動。';
const GAIN_NOTE = '目前持股的市值減成本。外幣的市值與成本都以目前匯率換算，因此不含匯差。';

function Hero() {
  const { view, snapshots, processed, usdToTwd } = usePortfolio();
  const { status } = useDataSync();
  const { money, compact } = useAmounts();
  const [range, setRange] = useState<RangeDays>(DEFAULT_RANGE);
  const { values } = useMemo(() => historySeries(snapshots, 'total', range), [snapshots, range]);
  const year = todayDateString().slice(0, 4);
  const realizedThisYear = sumRealizedTwd(processed.realizedGains.filter((g) => g.sellDate.startsWith(year)), usdToTwd);
  const hasHistory = values.filter((p) => p.value !== null).length >= 2;

  return (
    <section className="card hero">
      <div className="hero-figures">
        <span className="stat-label">總資產</span>
        <span className="hero-value">{view.totalTwd === null ? <span className="muted">等待匯率…</span> : money(view.totalTwd, 'TWD')}</span>
        <p className="hero-day" title={DAY_CHANGE_NOTE}>
          <span className="muted">今日</span>
          <span className={`num ${toneOf(view.dayGainTwd, 0)}`}>{money(view.dayGainTwd, 'TWD', { signed: true })}</span>
          <Delta value={view.dayPct} className="pill" />
        </p>
        <dl className="hero-stats">
          <div title={GAIN_NOTE}>
            <dt>未實現損益</dt>
            <dd className={toneOf(view.gainTwd, 0)}>{money(view.gainTwd, 'TWD', { signed: true })}</dd>
          </div>
          <div>
            <dt>報酬率</dt>
            <dd>
              <Delta value={view.gainPct} digits={1} />
            </dd>
          </div>
          <div>
            <dt>總成本</dt>
            <dd>{money(view.costTwd, 'TWD')}</dd>
          </div>
          <div>
            <dt>今年已實現</dt>
            <dd className={toneOf(realizedThisYear, 0)}>{money(realizedThisYear, 'TWD', { signed: true })}</dd>
          </div>
        </dl>
        {view.missingRates.length > 0 && <p className="hint">尚未取得 {view.missingRates.join('、')} 匯率，暫未計入這些現金。</p>}
      </div>
      <div className="hero-chart">
        {hasHistory ? (
          <>
            <div className="hero-chart-header">
              <Segmented label="時間範圍" options={RANGE_OPTIONS} value={range} onChange={setRange} />
            </div>
            <TimeSeriesChart
              label="總資產"
              points={values}
              height={232}
              formatValue={(v) => money(v, 'TWD')}
              formatTick={(v) => compact(v, undefined, 2)}
            />
          </>
        ) : (
          <EmptyState
            icon={<ChartLine size={28} />}
            title={status.history.state === 'loading' ? '讀取歷史資料…' : status.history.state === 'error' ? '歷史資料讀取失敗，稍後會自動重試' : '累積兩天資料後就會出現走勢圖'}
          />
        )}
      </div>
    </section>
  );
}

function ClassCards() {
  const { view } = usePortfolio();
  const { money } = useAmounts();
  if (view.classes.length < 2) return null; // would repeat the total
  return (
    <div className="class-cards">
      {view.classes.map((c) => (
        <a key={c.assetClass} className="card class-card" href={hrefFor('holdings')}>
          <span className="class-card-title">
            <span className="swatch" style={{ background: classColor(c.assetClass) }} />
            {ASSET_CLASS_LABELS[c.assetClass]}
            <span className="num muted">{c.weight.toFixed(1)}%</span>
          </span>
          <strong className="class-card-value">{money(c.value, c.currency)}</strong>
          <span className="class-card-meta">
            <span>
              今日 <Delta value={c.dayPct} />
            </span>
            <span>
              損益 <Delta value={c.gainPct} digits={1} />
            </span>
          </span>
          <span className="weight-bar" aria-hidden="true">
            <i style={{ width: `${Math.min(100, c.weight)}%`, background: classColor(c.assetClass) }} />
          </span>
        </a>
      ))}
    </div>
  );
}

function Movers() {
  const { view } = usePortfolio();
  const { money } = useAmounts();
  const { openDetail } = useUi();
  const movers = view.positions
    .filter((p) => p.dayGainTwd !== null && Math.abs(p.dayGainTwd) >= 1)
    .sort((a, b) => Math.abs(b.dayGainTwd!) - Math.abs(a.dayGainTwd!))
    .slice(0, 6);
  return (
    <Card title="今日影響最大" hint="依對總資產的影響金額排序">
      {movers.length === 0 ? (
        <EmptyState title="目前沒有漲跌" />
      ) : (
        <ul className="movers">
          {movers.map((p) => (
            <li key={p.id}>
              <button type="button" className="row-btn" onClick={() => openDetail(p.id)}>
                <SymbolIcon symbol={p.label} assetClass={p.assetClass} />
                <span className="row-main">
                  <strong>{p.label}</strong>
                  <small>{p.holding.name ?? ASSET_CLASS_LABELS[p.assetClass]}</small>
                </span>
                <span className="row-figures">
                  <span className={`num ${toneOf(p.dayGainTwd, 0)}`}>{money(p.dayGainTwd, 'TWD', { signed: true })}</span>
                  <Delta value={p.changePercent} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function GoalCard() {
  const { view, settings } = usePortfolio();
  const { money } = useAmounts();
  if (settings.goalTwd <= 0 || view.totalTwd === null) return null;
  const progress = (view.totalTwd / settings.goalTwd) * 100;
  const remaining = settings.goalTwd - view.totalTwd;
  return (
    <Card
      title={
        <span className="with-icon">
          <Target size={18} /> 資產目標
        </span>
      }
      actions={<strong className="num">{progress.toFixed(1)}%</strong>}
    >
      <div className="meter" role="progressbar" aria-label="資產目標進度" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
      </div>
      <p className="goal-meta">
        <span>{remaining > 0 ? `還差 ${money(remaining, 'TWD')}` : '已達成目標'}</span>
        <span className="muted">目標 {money(settings.goalTwd, 'TWD')}</span>
      </p>
    </Card>
  );
}

export function OverviewPage() {
  return (
    <>
      <Hero />
      <ClassCards />
      <div className="split">
        <AllocationCard />
        <div className="stack">
          <Movers />
          <GoalCard />
        </div>
      </div>
    </>
  );
}
