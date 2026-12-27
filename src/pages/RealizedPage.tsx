import { useMemo, useState } from 'react';
import { Download, ReceiptText, Search, TriangleAlert } from 'lucide-react';
import { BarChart } from '../components/charts/BarChart';
import { compareValues, SortHeader, type SortState } from '../components/SortHeader';
import { Card, Delta, EmptyState, Segmented, Stat } from '../components/ui';
import { usePortfolio } from '../context/PortfolioContext';
import { useAmounts } from '../context/UiContext';
import { hrefFor } from '../hooks/useRoute';
import { computeMonthlyRealized, computeRealizedStats, sumRealizedCostTwd, sumRealizedTwd } from '../lib/analytics';
import { downloadFile, toCsv } from '../lib/backup';
import { formatShortMonth, todayDateString } from '../lib/dates';
import { formatNumber, formatPrice, formatShares, toneOf } from '../lib/format';
import { ASSET_CLASS_LABELS, ASSET_CLASSES, CURRENCY_FOR_ASSET_CLASS, type AssetClass, type RealizedGain, type Transaction } from '../types';

type RecordType = 'gains' | 'transactions';
type Preset = 'all' | 'month' | 'year' | 'lastYear' | 'custom';
type SortKey = 'sellDate' | 'symbol' | 'shares' | 'avgBuyPrice' | 'sellPrice' | 'realizedPnl' | 'returnPct' | 'holdingDays';

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '今年' },
  { value: 'lastYear', label: '去年' },
  { value: 'custom', label: '自訂' },
];

interface DateRange {
  from: string; // '' = open
  to: string;
}

function presetRange(preset: Preset, today: string, custom: DateRange): DateRange {
  const year = Number(today.slice(0, 4));
  if (preset === 'month') return { from: `${today.slice(0, 7)}-01`, to: '' };
  if (preset === 'year') return { from: `${year}-01-01`, to: '' };
  if (preset === 'lastYear') return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  return preset === 'custom' ? custom : { from: '', to: '' };
}

function GainsTable({ gains }: { gains: RealizedGain[] }) {
  const { usdToTwd } = usePortfolio();
  const { money } = useAmounts();
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'sellDate', dir: 'desc' });
  const sorted = useMemo(() => {
    // Compare amounts in one currency.
    const valueOf = (g: RealizedGain) =>
      sort.key === 'realizedPnl' ? (sumRealizedTwd([g], usdToTwd) ?? g.realizedPnl) : g[sort.key];
    return [...gains].sort((a, b) => compareValues(valueOf(a), valueOf(b), sort.dir));
  }, [gains, sort, usdToTwd]);
  const headers: [SortKey, string][] = [
    ['shares', '數量'],
    ['avgBuyPrice', '買入均價'],
    ['sellPrice', '賣出價'],
    ['realizedPnl', '已實現損益'],
    ['returnPct', '報酬率'],
    ['holdingDays', '持有天數'],
  ];
  return (
    <>
      <div className="table-scroll table-tall desktop-only">
        <table>
          <thead>
            <tr>
              <SortHeader label="賣出日期" sortKey="sellDate" sort={sort} onSort={setSort} align="left" />
              <SortHeader label="標的" sortKey="symbol" sort={sort} onSort={setSort} align="left" />
              {headers.map(([key, label]) => (
                <SortHeader key={key} label={label} sortKey={key} sort={sort} onSort={setSort} />
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((g) => (
              <tr key={g.id}>
                <td className="num">{g.sellDate}</td>
                <td>
                  <strong>{g.symbol}</strong> <small className="inline">{g.name ?? ASSET_CLASS_LABELS[g.assetClass]}</small>
                </td>
                <td className="num right">{formatShares(g.shares, g.assetClass)}</td>
                <td className="num right">{formatPrice(g.avgBuyPrice, g.currency)}</td>
                <td className="num right">{formatPrice(g.sellPrice, g.currency)}</td>
                <td className={`num right ${toneOf(g.realizedPnl, 0)}`}>{money(g.realizedPnl, g.currency, { signed: true })}</td>
                <td className="right">
                  <Delta value={g.returnPct} digits={1} />
                </td>
                <td className="num right">{g.holdingDays === null ? '—' : `${g.holdingDays} 天`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mobile-list">
        {sorted.map((g) => (
          <li key={g.id} className="row-btn">
            <span className="row-main">
              <strong>{g.symbol}</strong>
              <small className="num">{g.sellDate}{g.holdingDays === null ? '' : `・持有 ${g.holdingDays} 天`}</small>
              <small className="num">
                {formatPrice(g.avgBuyPrice, g.currency)} → {formatPrice(g.sellPrice, g.currency)}
              </small>
            </span>
            <span className="row-figures">
              <strong className={`num ${toneOf(g.realizedPnl, 0)}`}>{money(g.realizedPnl, g.currency, { signed: true })}</strong>
              <small>
                <Delta value={g.returnPct} digits={1} />
              </small>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function TransactionsTable({ transactions }: { transactions: Transaction[] }) {
  const { money } = useAmounts();
  const rows = useMemo(() => [...transactions].reverse().sort((a, b) => b.date.localeCompare(a.date)), [transactions]);
  return (
    <div className="table-scroll table-tall">
      <table>
        <thead>
          <tr>
            <th>日期</th>
            <th>標的</th>
            <th>動作</th>
            <th className="right">成交價</th>
            <th className="right">金額</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t, i) => {
            const currency = CURRENCY_FOR_ASSET_CLASS[t.assetClass];
            return (
              <tr key={i}>
                <td className="num">{t.date}</td>
                <td>
                  <strong>{t.symbol}</strong> <small className="inline desktop-only">{t.name ?? ASSET_CLASS_LABELS[t.assetClass]}</small>
                </td>
                <td>
                  <span className={`trade-tag trade-tag-${t.action}`}>{t.action === 'buy' ? '買入' : '賣出'}</span>
                </td>
                <td className="num right">{formatPrice(t.price, currency)}</td>
                <td className="num right">{money(t.amount, currency)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RealizedPage() {
  const { transactions, processed, usdToTwd } = usePortfolio();
  const { money, compact } = useAmounts();
  const { realizedGains, oversold } = processed;
  const today = todayDateString();

  const [recordType, setRecordType] = useState<RecordType>('gains');
  const [preset, setPreset] = useState<Preset>('all');
  const [custom, setCustom] = useState<DateRange>({ from: '', to: '' });
  const [assetClass, setAssetClass] = useState<AssetClass | 'all'>('all');
  const [query, setQuery] = useState('');

  const monthly = useMemo(() => computeMonthlyRealized(realizedGains, usdToTwd, today), [realizedGains, usdToTwd, today]);

  if (transactions.length === 0) {
    return (
      <Card>
        <EmptyState icon={<ReceiptText size={32} />} title="還沒有交易紀錄">
          <p>連接「交易紀錄」格式的 Google Sheet 後，這裡會自動算出每筆賣出的損益、勝率與每月績效。</p>
          <a className="btn btn-primary" href={hrefFor('settings')}>
            前往設定
          </a>
        </EmptyState>
      </Card>
    );
  }

  const { from, to } = presetRange(preset, today, custom);
  const q = query.trim().toLowerCase();
  const matches = (date: string, r: { symbol: string; name?: string; assetClass: AssetClass }) =>
    (!from || date >= from) &&
    (!to || date <= to) &&
    (assetClass === 'all' || r.assetClass === assetClass) &&
    (!q || r.symbol.toLowerCase().includes(q) || (r.name ?? '').toLowerCase().includes(q));
  const gains = realizedGains.filter((g) => matches(g.sellDate, g));
  const shownTransactions = transactions.filter((t) => matches(t.date, t));

  const stats = computeRealizedStats(gains, usdToTwd);
  const pnl = sumRealizedTwd(gains, usdToTwd);
  const cost = sumRealizedCostTwd(gains, usdToTwd);
  const classes = ASSET_CLASSES.filter((c) => transactions.some((t) => t.assetClass === c));

  const exportCsv = () => {
    const rows =
      recordType === 'gains'
        ? [
            ['賣出日期', '代號', '名稱', '類別', '幣別', '數量', '買入均價', '賣出價', '已實現損益', '報酬率(%)', '持有天數'],
            ...gains.map((g) => [
              g.sellDate,
              g.symbol,
              g.name,
              ASSET_CLASS_LABELS[g.assetClass],
              g.currency,
              g.shares,
              g.avgBuyPrice,
              g.sellPrice,
              g.realizedPnl,
              g.returnPct,
              g.holdingDays,
            ]),
          ]
        : [
            ['日期', '代號', '名稱', '類別', '動作', '成交價', '金額', '幣別'],
            ...shownTransactions.map((t) => [
              t.date,
              t.symbol,
              t.name,
              ASSET_CLASS_LABELS[t.assetClass],
              t.action === 'buy' ? '買入' : '賣出',
              t.price,
              t.amount,
              CURRENCY_FOR_ASSET_CLASS[t.assetClass],
            ]),
          ];
    downloadFile(`${recordType === 'gains' ? '已實現損益' : '交易紀錄'}-${today}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  };

  return (
    <>
      {oversold.length > 0 && (
        <div className="banner banner-warning">
          <TriangleAlert size={18} />
          <div>
            <strong>交易紀錄可能少了買入</strong>
            <p>
              以下賣出的數量超過當時持有的數量，超出的部分沒有計入損益：
              {oversold
                .slice(0, 3)
                .map((o) => `${o.date} ${o.symbol} 多賣 ${formatNumber(o.missingShares)}`)
                .join('；')}
              {oversold.length > 3 && `，另有 ${oversold.length - 3} 筆`}
            </p>
          </div>
        </div>
      )}

      {/* One row of filters; everything below follows it. */}
      <div className="filter-bar">
        <Segmented label="期間" options={PRESETS} value={preset} onChange={setPreset} />
        {preset === 'custom' && (
          <span className="date-range">
            <input type="date" aria-label="起始日期" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <span>至</span>
            <input type="date" aria-label="結束日期" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </span>
        )}
        <select aria-label="資產類別" value={assetClass} onChange={(e) => setAssetClass(e.target.value as AssetClass | 'all')}>
          <option value="all">全部類別</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {ASSET_CLASS_LABELS[c]}
            </option>
          ))}
        </select>
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="搜尋標的" aria-label="搜尋代號或名稱" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <Card>
        <div className="stat-grid">
          <Stat label="已實現損益" sub={<Delta value={pnl !== null && cost ? (pnl / cost) * 100 : null} digits={1} />} title="外幣以目前匯率換算；依紀錄的成交金額計算，不含未記錄的手續費與稅">
            <span className={toneOf(pnl, 0)}>{money(pnl, 'TWD', { signed: true })}</span>
          </Stat>
          <Stat label="勝率" sub={stats ? `共 ${stats.count} 筆賣出` : undefined}>
            {stats ? `${stats.winRate.toFixed(1)}%` : '—'}
          </Stat>
          <Stat label="賺賠比" sub="平均獲利 ÷ 平均虧損">
            {stats?.payoffRatio ? stats.payoffRatio.toFixed(2) : '—'}
          </Stat>
          <Stat label="平均持有">{stats?.avgHoldingDays == null ? '—' : `${stats.avgHoldingDays.toFixed(0)} 天`}</Stat>
        </div>
      </Card>

      {realizedGains.length > 0 && (
        <Card title="每月已實現損益" hint="近 12 個月、全部類別，換算台幣">
          <BarChart
            label="每月已實現損益"
            bars={monthly.map((m) => ({ key: m.month, label: formatShortMonth(m.month), value: m.value }))}
            height={220}
            formatValue={(v) => money(v, 'TWD', { signed: true })}
            formatTick={(v) => compact(v)}
          />
        </Card>
      )}

      <Card
        title={
          <Segmented
            label="紀錄類型"
            options={[
              { value: 'gains', label: `已實現 ${gains.length}` },
              { value: 'transactions', label: `全部交易 ${shownTransactions.length}` },
            ]}
            value={recordType}
            onChange={setRecordType}
          />
        }
        actions={
          <button type="button" className="icon-btn" title="匯出 CSV" aria-label="匯出 CSV" onClick={exportCsv}>
            <Download size={18} />
          </button>
        }
      >
        {(recordType === 'gains' ? gains : shownTransactions).length === 0 ? (
          <EmptyState title="沒有符合條件的紀錄" />
        ) : recordType === 'gains' ? (
          <GainsTable gains={gains} />
        ) : (
          <TransactionsTable transactions={shownTransactions} />
        )}
      </Card>
    </>
  );
}
