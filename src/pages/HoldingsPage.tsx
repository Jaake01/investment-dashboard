import { useMemo, useState } from 'react';
import { Download, Newspaper, Plus, Search } from 'lucide-react';
import { HoldingForm } from '../components/HoldingForm';
import { compareValues, SortHeader, type SortState } from '../components/SortHeader';
import { Card, Delta, EmptyState, SymbolIcon } from '../components/ui';
import { useDataSync } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { useAmounts, useUi } from '../context/UiContext';
import { downloadFile, toCsv } from '../lib/backup';
import { isCurrencyCode } from '../lib/chartQuotes';
import { classColor } from '../lib/classColor';
import { todayDateString } from '../lib/dates';
import { formatPrice, toneOf, usMarketNewsUrl } from '../lib/format';
import type { CashBalance, Position } from '../lib/portfolioView';
import { ASSET_CLASS_LABELS, type AssetClass } from '../types';

type SortKey = 'label' | 'price' | 'change' | 'shares' | 'value' | 'weight' | 'gain' | 'gainPct';
type Tab = AssetClass | 'all';

function sortValue(p: Position, key: SortKey): string | number | null | undefined {
  switch (key) {
    case 'label':
      return p.label;
    case 'price':
      return p.currentPrice;
    case 'change':
      return p.changePercent;
    case 'shares':
      return p.holding.shares;
    // In TWD: rows can be in different currencies.
    case 'value':
    case 'weight':
      return p.valueTwd ?? p.marketValue;
    case 'gain':
      return p.gainTwd ?? p.gainLoss;
    case 'gainPct':
      return p.gainLossPct;
  }
}

function CostBadge({ position }: { position: Position }) {
  const { missingQuotes } = useDataSync();
  if (position.priceIsLive || !position.symbol || isCurrencyCode(position.symbol)) return null;
  return (
    <span className="badge" title="沒有取得報價，暫以平均成本計算市值">
      {missingQuotes.includes(position.symbol) ? '查無報價' : '未更新'}
    </span>
  );
}

function PositionRow({ p }: { p: Position }) {
  const { money, shares } = useAmounts();
  const { openDetail } = useUi();
  return (
    <tr className="clickable-row" onClick={() => openDetail(p.id)}>
      <td>
        <button
          type="button"
          className="symbol-cell"
          onClick={(e) => {
            e.stopPropagation();
            openDetail(p.id);
          }}
        >
          <SymbolIcon symbol={p.label} assetClass={p.assetClass} />
          <span className="row-main">
            <strong>
              {p.label} <CostBadge position={p} />
            </strong>
            <small>{p.holding.name && p.holding.name !== p.label ? p.holding.name : ASSET_CLASS_LABELS[p.assetClass]}</small>
          </span>
        </button>
      </td>
      <td className="num right">{formatPrice(p.currentPrice, p.currency)}</td>
      <td className="right">
        <Delta value={p.changePercent} />
      </td>
      <td className="num right">
        {shares(p.holding.shares, p.assetClass)}
        <small>均價 {formatPrice(p.holding.avgCost, p.currency)}</small>
      </td>
      <td className="num right">
        {money(p.marketValue, p.currency)}
        {p.currency !== 'TWD' && <small>{money(p.valueTwd, 'TWD')}</small>}
      </td>
      <td className="num right">{p.weight.toFixed(1)}%</td>
      <td className={`num right ${toneOf(p.gainLoss, 0)}`}>{money(p.gainLoss, p.currency, { signed: true })}</td>
      <td className="right">
        <Delta value={p.gainLossPct} digits={1} />
      </td>
    </tr>
  );
}

function CashRow({ c }: { c: CashBalance }) {
  const { money } = useAmounts();
  return (
    <tr>
      <td>
        <span className="symbol-cell">
          <SymbolIcon symbol={c.currency} assetClass="cash" />
          <span className="row-main">
            <strong>{c.currency}</strong>
            <small>現金帳戶</small>
          </span>
        </span>
      </td>
      <td className="right muted">—</td>
      <td className="right muted">—</td>
      <td className="right muted">—</td>
      <td className="num right">
        {money(c.amount, c.currency)}
        {c.currency !== 'TWD' && <small>{c.valueTwd === null ? '匯率未取得' : money(c.valueTwd, 'TWD')}</small>}
      </td>
      <td className="num right">{c.weight.toFixed(1)}%</td>
      <td className="right muted">—</td>
      <td className="right muted">—</td>
    </tr>
  );
}

// The same rows as cards: eight columns don't fit a phone.
function MobileList({ positions, cash }: { positions: Position[]; cash: CashBalance[] }) {
  const { money, shares } = useAmounts();
  const { openDetail } = useUi();
  return (
    <ul className="mobile-list">
      {positions.map((p) => (
        <li key={p.id}>
          <button type="button" className="row-btn" onClick={() => openDetail(p.id)}>
            <SymbolIcon symbol={p.label} assetClass={p.assetClass} />
            <span className="row-main">
              <strong>
                {p.label} <CostBadge position={p} />
              </strong>
              <small className="num">
                {formatPrice(p.currentPrice, p.currency)} <Delta value={p.changePercent} />
              </small>
              <small className="num">
                {shares(p.holding.shares, p.assetClass)} @ {formatPrice(p.holding.avgCost, p.currency)}
              </small>
            </span>
            <span className="row-figures">
              <strong className="num">{money(p.marketValue, p.currency)}</strong>
              <small className={`num ${toneOf(p.gainLoss, 0)}`}>{money(p.gainLoss, p.currency, { signed: true })}</small>
              <small>
                <Delta value={p.gainLossPct} digits={1} />
              </small>
            </span>
          </button>
        </li>
      ))}
      {cash.map((c) => (
        <li key={c.currency}>
          <div className="row-btn">
            <SymbolIcon symbol={c.currency} assetClass="cash" />
            <span className="row-main">
              <strong>{c.currency}</strong>
              <small>現金帳戶</small>
            </span>
            <span className="row-figures">
              <strong className="num">{money(c.amount, c.currency)}</strong>
              {c.currency !== 'TWD' && <small className="num">{money(c.valueTwd, 'TWD')}</small>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function HoldingsPage() {
  const { view } = usePortfolio();
  const { money } = useAmounts();
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'value', dir: 'desc' });
  const [isAdding, setIsAdding] = useState(false);

  // The selected class can disappear, e.g. when its last holding is deleted.
  const activeTab: Tab = tab === 'all' || view.classes.some((c) => c.assetClass === tab) ? tab : 'all';
  const q = query.trim().toLowerCase();
  const positions = useMemo(
    () =>
      view.positions
        .filter((p) => activeTab === 'all' || p.assetClass === activeTab)
        .filter((p) => !q || p.label.toLowerCase().includes(q) || (p.holding.name ?? '').toLowerCase().includes(q))
        .sort((a, b) => compareValues(sortValue(a, sort.key), sortValue(b, sort.key), sort.dir)),
    [view.positions, activeTab, q, sort],
  );
  const cash = activeTab === 'all' || activeTab === 'cash' ? view.cashBalances.filter((c) => !q || c.currency.toLowerCase().includes(q)) : [];

  const known = (values: (number | null)[]) => values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const hasRates = view.totalTwd !== null;
  const totalTwd = hasRates ? known([...positions.map((p) => p.valueTwd), ...cash.map((c) => c.valueTwd)]) : null;
  const gainTwd = hasRates ? known(positions.map((p) => p.gainTwd)) : null;
  const costTwd = hasRates ? known([...positions.map((p) => p.costTwd), ...cash.map((c) => c.valueTwd)]) : null;
  const gainPct = gainTwd !== null && costTwd ? (gainTwd / costTwd) * 100 : null;

  const exportCsv = () =>
    downloadFile(
      `持股清單-${todayDateString()}.csv`,
      toCsv([
        ['代號', '名稱', '類別', '幣別', '數量', '平均成本', '現價', '市值', '市值(TWD)', '未實現損益', '損益率(%)', '占比(%)'],
        ...positions.map((p) => [
          p.symbol,
          p.holding.name,
          ASSET_CLASS_LABELS[p.assetClass],
          p.currency,
          p.holding.shares,
          p.holding.avgCost,
          p.currentPrice,
          p.marketValue,
          p.valueTwd,
          p.gainLoss,
          p.gainLossPct,
          p.weight,
        ]),
        ...cash.map((c) => ['', '現金帳戶', '現金', c.currency, c.amount, '', '', c.amount, c.valueTwd, '', '', c.weight]),
      ]),
      'text/csv;charset=utf-8',
    );

  const headers: [SortKey, string][] = [
    ['price', '現價'],
    ['change', '今日'],
    ['shares', '數量／均價'],
    ['value', '市值'],
    ['weight', '占比'],
    ['gain', '未實現損益'],
    ['gainPct', '報酬率'],
  ];

  return (
    <Card className="holdings-card">
      <div className="toolbar">
        <div className="chips" role="group" aria-label="資產類別">
          <button type="button" className="chip" aria-pressed={activeTab === 'all'} onClick={() => setTab('all')}>
            全部
          </button>
          {view.classes.map((c) => (
            <button key={c.assetClass} type="button" className="chip" aria-pressed={activeTab === c.assetClass} onClick={() => setTab(c.assetClass)}>
              <span className="swatch" style={{ background: classColor(c.assetClass) }} />
              {ASSET_CLASS_LABELS[c.assetClass]}
            </button>
          ))}
        </div>
        <div className="toolbar-actions">
          <label className="search">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="搜尋標的" aria-label="搜尋代號或名稱" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <a className="icon-btn" href={usMarketNewsUrl()} target="_blank" rel="noreferrer" title="美股新聞（近 24 小時）" aria-label="美股新聞（近 24 小時）">
            <Newspaper size={18} />
          </a>
          <button type="button" className="icon-btn" title="匯出 CSV" aria-label="匯出 CSV" onClick={exportCsv}>
            <Download size={18} />
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setIsAdding(true)}>
            <Plus size={16} /> 新增
          </button>
        </div>
      </div>

      {positions.length + cash.length === 0 ? (
        <EmptyState title={q ? `找不到「${query.trim()}」` : '目前沒有持股'} />
      ) : (
        <>
          <div className="list-summary">
            <span>
              {positions.length + cash.length} 項，共 <strong className="num">{money(totalTwd, 'TWD')}</strong>
            </span>
            <span>
              損益 <strong className={`num ${toneOf(gainTwd, 0)}`}>{money(gainTwd, 'TWD', { signed: true })}</strong> <Delta value={gainPct} digits={1} />
            </span>
          </div>
          <div className="table-scroll desktop-only">
            <table className="holdings-table">
              <thead>
                <tr>
                  <SortHeader label="標的" sortKey="label" sort={sort} onSort={setSort} align="left" />
                  {headers.map(([key, label]) => (
                    <SortHeader key={key} label={label} sortKey={key} sort={sort} onSort={setSort} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => (
                  <PositionRow key={p.id} p={p} />
                ))}
                {cash.map((c) => (
                  <CashRow key={c.currency} c={c} />
                ))}
              </tbody>
            </table>
          </div>
          <MobileList positions={positions} cash={cash} />
        </>
      )}
      {isAdding && <HoldingForm holding={null} onClose={() => setIsAdding(false)} />}
    </Card>
  );
}
