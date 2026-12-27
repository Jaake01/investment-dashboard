import { useMemo, useState } from 'react';
import { ChartLine, TriangleAlert } from 'lucide-react';
import { Card, Delta, EmptyState, Segmented, Stat } from '../components/ui';
import { TimeSeriesChart } from '../components/charts/TimeSeriesChart';
import { useDataSync } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { useAmounts } from '../context/UiContext';
import { computeDailyReturns, computePerformance, computeRebalance } from '../lib/analytics';
import { classColor } from '../lib/classColor';
import { formatPercent, MINUS } from '../lib/format';
import { DEFAULT_RANGE, historySeries, inRange, RANGE_OPTIONS, type RangeDays, type Series } from '../lib/historySeries';
import { ASSET_CLASS_LABELS, ASSET_CLASSES, CURRENCY_FOR_ASSET_CLASS, type AssetClass } from '../types';

function TrendCard({ range, setRange }: { range: RangeDays; setRange: (range: RangeDays) => void }) {
  const { snapshots, view } = usePortfolio();
  const { status } = useDataSync();
  const { money, compact } = useAmounts();
  const [series, setSeries] = useState<Series>('total');
  const { values, gains } = useMemo(() => historySeries(snapshots, series, range), [snapshots, series, range]);
  const currency = series === 'total' ? 'TWD' : CURRENCY_FOR_ASSET_CLASS[series];
  const name = series === 'total' ? '總資產' : ASSET_CLASS_LABELS[series];
  const enough = (points: { value: number | null }[]) => points.filter((p) => p.value !== null).length >= 2;

  return (
    <Card
      title="歷史趨勢"
      actions={
        <>
          <select aria-label="資料項目" value={series} onChange={(e) => setSeries(e.target.value as Series)}>
            <option value="total">總資產（TWD）</option>
            {view.classes.map(({ assetClass }) => (
              <option key={assetClass} value={assetClass}>
                {ASSET_CLASS_LABELS[assetClass]}（{CURRENCY_FOR_ASSET_CLASS[assetClass]}）
              </option>
            ))}
          </select>
          <Segmented label="時間範圍" options={RANGE_OPTIONS} value={range} onChange={setRange} />
        </>
      }
    >
      {enough(values) ? (
        <>
          <TimeSeriesChart label={name} points={values} height={240} formatValue={(v) => money(v, currency)} formatTick={(v) => compact(v, undefined, 2)} />
          {enough(gains) && (
            <>
              <h3 className="subchart-title">{name}未實現損益率</h3>
              <TimeSeriesChart signed label={`${name}未實現損益率`} points={gains} height={180} formatValue={(v) => formatPercent(v)} formatTick={(v) => `${v}%`.replace('-', MINUS)} />
            </>
          )}
        </>
      ) : (
        <EmptyState icon={<ChartLine size={28} />} title={status.history.state === 'loading' ? '讀取歷史資料…' : '這個項目還不到兩天的歷史資料'} />
      )}
    </Card>
  );
}

function PerformanceCard({ range }: { range: RangeDays }) {
  const { snapshots, processed, usdToTwd } = usePortfolio();
  const stats = useMemo(
    () => computePerformance(computeDailyReturns(inRange(snapshots, range), processed.realizedGains, usdToTwd)),
    [snapshots, range, processed, usdToTwd],
  );
  if (!stats) return null;
  const rangeLabel = RANGE_OPTIONS.find((o) => o.value === range)!.label;
  return (
    <Card title="績效指標" hint={`期間：${rangeLabel}。已排除存入與提領的影響，並計入已實現損益。`}>
      <div className="stat-grid">
        <Stat label="期間報酬" title="時間加權報酬率：每日報酬連乘，不受資金進出影響">
          <Delta value={stats.totalReturn} />
        </Stat>
        <Stat label="最大回撤" title="期間內從高點到後續低點的最大跌幅">
          <Delta value={stats.maxDrawdown} />
        </Stat>
        <Stat label="年化波動度" sub={stats.volatility === null ? '需要至少 20 個有漲跌的日子' : undefined} title="每日報酬標準差換算成一年">
          {stats.volatility === null ? '—' : `${stats.volatility.toFixed(1)}%`}
        </Stat>
        <Stat label="上漲天數比例">{stats.winDays.toFixed(0)}%</Stat>
        <Stat label="最佳單日" sub={stats.best.date}>
          <Delta value={stats.best.pct} />
        </Stat>
        <Stat label="最差單日" sub={stats.worst.date}>
          <Delta value={stats.worst.pct} />
        </Stat>
      </div>
    </Card>
  );
}

function RebalanceCard() {
  const { view, settings, setSettings } = usePortfolio();
  const { money } = useAmounts();
  const targets = settings.targetAllocation;
  const classes = ASSET_CLASSES.filter((c) => c !== 'other' || view.classes.some((v) => v.assetClass === 'other') || targets.other);
  const weights = Object.fromEntries(view.classes.map((c) => [c.assetClass, c.weight])) as Partial<Record<AssetClass, number>>;
  const sum = classes.reduce((total, c) => total + (targets[c] ?? 0), 0);
  const isValid = Math.abs(sum - 100) < 0.05;
  const rows = computeRebalance(weights, targets, view.totalTwd ?? 0, classes);

  const setTarget = (assetClass: AssetClass, raw: string) => {
    const value = Math.max(0, Math.min(100, Number(raw) || 0));
    setSettings({ targetAllocation: { ...targets, [assetClass]: value } });
  };

  return (
    <Card
      title="再平衡"
      hint="設定各類別的目標占比，換算出要調整的金額。僅為數學計算，不是投資建議。"
      actions={
        sum === 0 ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              // Whole numbers that still add up to 100.
              const next = Object.fromEntries(classes.map((c) => [c, Math.round(weights[c] ?? 0)])) as Partial<Record<AssetClass, number>>;
              const largest = classes.reduce((a, b) => ((next[b] ?? 0) > (next[a] ?? 0) ? b : a));
              next[largest]! += 100 - classes.reduce((total, c) => total + next[c]!, 0);
              setSettings({ targetAllocation: next });
            }}
          >
            以目前占比開始
          </button>
        ) : (
          <button type="button" className="btn btn-quiet" onClick={() => setSettings({ targetAllocation: {} })}>
            清除目標
          </button>
        )
      }
    >
      <ul className="rebalance">
        {rows.map((r) => (
          <li key={r.assetClass}>
            <span className="rebalance-name">
              <span className="swatch" style={{ background: classColor(r.assetClass) }} />
              {ASSET_CLASS_LABELS[r.assetClass]}
            </span>
            <span className="rebalance-bar" aria-hidden="true">
              <i style={{ width: `${Math.min(100, r.current)}%`, background: classColor(r.assetClass) }} />
              {sum > 0 && <b style={{ left: `${Math.min(100, r.target)}%` }} />}
            </span>
            <span className="num rebalance-current">{r.current.toFixed(1)}%</span>
            <label className="percent-input">
              <span className="sr-only">{ASSET_CLASS_LABELS[r.assetClass]}目標占比</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                value={targets[r.assetClass] ?? ''}
                placeholder="目標"
                onChange={(e) => setTarget(r.assetClass, e.target.value)}
              />
              %
            </label>
            <span className="num rebalance-amount">
              {!isValid || view.totalTwd === null ? '' : Math.abs(r.drift) < 0.5 ? <span className="muted">已接近目標</span> : `${r.amountTwd > 0 ? '增加' : '減少'} ${money(Math.abs(r.amountTwd), 'TWD')}`}
            </span>
          </li>
        ))}
      </ul>
      {sum > 0 && !isValid && (
        <p className="warning-text">
          <TriangleAlert size={16} /> 目標合計 {sum.toFixed(1).replace(/\.0$/, '')}%，需要等於 100% 才能計算調整金額。
        </p>
      )}
    </Card>
  );
}

function ExposureCard() {
  const { view } = usePortfolio();
  const sorted = [...view.positions].sort((a, b) => b.weight - a.weight);
  const top = sorted[0];
  const top5 = sorted.slice(0, 5).reduce((sum, p) => sum + p.weight, 0);
  if (!top || view.totalTwd === null) return null;
  const nonUsd = Math.max(0, 100 - view.usdExposure);
  return (
    <Card title="集中度與匯率曝險">
      <div className="stat-grid">
        <Stat label="最大單一持股" sub={top.label}>
          {top.weight.toFixed(1)}%
        </Stat>
        <Stat label={`前 ${Math.min(5, sorted.length)} 大合計`} sub={`共 ${sorted.length} 檔`}>
          {top5.toFixed(1)}%
        </Stat>
        <Stat label="美元計價" sub="含加密貨幣" title="美元兌台幣每變動 1%，總資產約變動這個比例的 1%">
          {view.usdExposure.toFixed(1)}%
        </Stat>
      </div>
      <div className="exposure-bar" role="img" aria-label={`美元計價 ${view.usdExposure.toFixed(1)}%，台幣與其他 ${nonUsd.toFixed(1)}%`}>
        <i style={{ flexGrow: view.usdExposure, background: 'var(--class-us-stock)' }} />
        <i style={{ flexGrow: nonUsd, background: 'var(--border-strong)' }} />
      </div>
      <p className="hint">
        美元匯率每變動 1%，總資產約變動 {(view.usdExposure / 100).toFixed(2)}%。
      </p>
    </Card>
  );
}

export function AnalysisPage() {
  const [range, setRange] = useState<RangeDays>(DEFAULT_RANGE);
  return (
    <>
      <TrendCard range={range} setRange={setRange} />
      <PerformanceCard range={range} />
      <RebalanceCard />
      <ExposureCard />
    </>
  );
}
