import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Newspaper, Pencil, Trash2 } from 'lucide-react';
import { useDataSync } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { useAmounts, useUi } from '../context/UiContext';
import { fetchBinanceDailyBars } from '../lib/binanceQuotes';
import { fetchDailyBarsFor, isCurrencyCode, yahooCandidates, type DailyBar } from '../lib/chartQuotes';
import { daysBetween, todayDateString } from '../lib/dates';
import { isDemo } from '../lib/demo';
import { formatPrice, googleNewsUrlFor, toneOf } from '../lib/format';
import { ASSET_CLASS_LABELS, type AssetClass } from '../types';
import { TimeSeriesChart } from './charts/TimeSeriesChart';
import { HoldingForm } from './HoldingForm';
import { Delta, Modal, Segmented, Stat, SymbolIcon } from './ui';

const RANGES = [
  { value: 90, label: '3月' },
  { value: 180, label: '6月' },
  { value: 365, label: '1年' },
];

async function fetchPriceHistory(symbol: string, assetClass: AssetClass): Promise<DailyBar[]> {
  if (assetClass === 'crypto') {
    const bars = await fetchBinanceDailyBars(symbol, 365).catch(() => []);
    if (bars.length > 0) return bars;
  }
  return fetchDailyBarsFor(symbol, assetClass);
}

// null = loading; [] = none available.
function usePriceHistory(symbol: string, assetClass: AssetClass): DailyBar[] | null {
  const hasHistory = !isDemo && Boolean(symbol) && !isCurrencyCode(symbol);
  const [bars, setBars] = useState<DailyBar[] | null>(hasHistory ? null : []);
  useEffect(() => {
    if (!hasHistory) return;
    let cancelled = false;
    fetchPriceHistory(symbol, assetClass)
      .catch(() => [])
      .then((result) => {
        if (!cancelled) setBars(result);
      });
    return () => {
      cancelled = true;
    };
  }, [hasHistory, symbol, assetClass]);
  return bars;
}

function quotePageUrl(symbol: string, assetClass: AssetClass): string {
  if (assetClass === 'crypto') return `https://www.tradingview.com/symbols/${symbol.split('/')[0]}USD/`;
  return `https://finance.yahoo.com/quote/${encodeURIComponent(yahooCandidates(symbol, assetClass)[0] ?? symbol)}`;
}

export function HoldingDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { view, settings, transactions, processed, deleteHolding, restoreHolding } = usePortfolio();
  const { missingQuotes } = useDataSync();
  const { showToast } = useUi();
  const { money, shares } = useAmounts();
  const [range, setRange] = useState(180);
  const [isEditing, setIsEditing] = useState(false);
  const position = view.positions.find((p) => p.id === id);
  const bars = usePriceHistory(position?.symbol ?? '', position?.assetClass ?? 'other');

  const trades = useMemo(() => transactions.filter((t) => t.symbol === position?.symbol).reverse(), [transactions, position?.symbol]);
  // Removed elsewhere (another device, or a Sheet sync) while open.
  if (!position) return null;
  if (isEditing) return <HoldingForm holding={position.holding} onClose={onClose} />;

  const { symbol, assetClass, currency, holding } = position;
  // The next sync would undo any change to these.
  const isSynced = holding.source === 'import' && settings.sheetUrl.trim() !== '';
  const today = todayDateString();
  const points = (bars ?? [])
    .map((b) => ({ date: new Date(b.t).toISOString().slice(0, 10), value: b.c }))
    .filter((p) => daysBetween(p.date, today) <= range);
  const realized = processed.realizedGains.filter((g) => g.symbol === symbol).reduce((sum, g) => sum + g.realizedPnl, 0);

  const remove = () => {
    deleteHolding(id);
    onClose();
    showToast(`已刪除 ${position.label}`, { action: { label: '復原', run: () => restoreHolding(holding) } });
  };

  return (
    <Modal
      wide
      onClose={onClose}
      title={
        <span className="detail-title">
          <SymbolIcon symbol={position.label} assetClass={assetClass} size={40} />
          <span>
            {position.label}
            <small>{holding.name && holding.name !== position.label ? `${holding.name}・` : ''}{ASSET_CLASS_LABELS[assetClass]}</small>
          </span>
        </span>
      }
    >
      <div className="detail-price">
        <strong>{formatPrice(position.currentPrice, currency)}</strong>
        <Delta value={position.changePercent} />
        {!position.priceIsLive && symbol && !isCurrencyCode(symbol) && (
          <span className="badge">{missingQuotes.includes(symbol) ? '查無報價，以成本計算' : '尚未取得報價，以成本計算'}</span>
        )}
      </div>

      {points.length >= 2 && (
        <section>
          <div className="detail-section-header">
            <h3>股價走勢</h3>
            <Segmented label="時間範圍" options={RANGES} value={range} onChange={setRange} />
          </div>
          <TimeSeriesChart
            label={`${position.label} 收盤價`}
            points={points}
            height={200}
            formatValue={(v) => formatPrice(v, currency)}
            formatTick={(v) => formatPrice(v, '').replace(/\.0+$/, '')}
            reference={{ value: holding.avgCost, label: `平均成本 ${formatPrice(holding.avgCost, currency)}` }}
            markers={trades.map((t) => ({
              date: t.date,
              action: t.action,
              text: `${t.action === 'buy' ? '買入' : '賣出'} @ ${formatPrice(t.price, currency)}`,
            }))}
          />
        </section>
      )}
      {bars === null && <div className="chart-loading" style={{ height: 200 }}>載入股價走勢…</div>}

      <div className="stat-grid">
        <Stat label="市值" sub={currency === 'TWD' ? undefined : `約 ${money(position.valueTwd, 'TWD')}`}>
          {money(position.marketValue, currency)}
        </Stat>
        <Stat label="未實現損益" sub={<Delta value={position.gainLossPct} digits={1} />}>
          <span className={toneOf(position.gainLoss, 0)}>{money(position.gainLoss, currency, { signed: true })}</span>
        </Stat>
        <Stat label="今日損益">
          <span className={toneOf(position.dayGain, 0)}>{money(position.dayGain, currency, { signed: true })}</span>
        </Stat>
        <Stat label="占總資產">{position.weight.toFixed(1)}%</Stat>
        <Stat label="持有數量">{shares(holding.shares, assetClass)}</Stat>
        <Stat label="平均成本">{formatPrice(holding.avgCost, currency)}</Stat>
        {realized !== 0 && (
          <Stat label="已實現損益">
            <span className={toneOf(realized, 0)}>{money(realized, currency, { signed: true })}</span>
          </Stat>
        )}
      </div>
      {holding.notes && <p className="detail-notes">{holding.notes}</p>}

      {trades.length > 0 && (
        <section>
          <h3>交易紀錄</h3>
          <div className="table-scroll detail-trades">
            <table>
              <thead>
                <tr>
                  <th>日期</th>
                  <th>動作</th>
                  <th className="right">成交價</th>
                  <th className="right">金額</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t, i) => (
                  <tr key={i}>
                    <td className="num">{t.date}</td>
                    <td>{t.action === 'buy' ? '買入' : '賣出'}</td>
                    <td className="num right">{formatPrice(t.price, currency)}</td>
                    <td className="num right">{money(t.amount, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <footer className="detail-actions">
        {symbol && !isCurrencyCode(symbol) && (
          <>
            <a className="btn" href={googleNewsUrlFor(symbol)} target="_blank" rel="noreferrer">
              <Newspaper size={16} /> 近期新聞
            </a>
            <a className="btn" href={quotePageUrl(symbol, assetClass)} target="_blank" rel="noreferrer">
              <ExternalLink size={16} /> 完整行情
            </a>
          </>
        )}
        <span className="spacer" />
        {isSynced ? (
          <span className="hint">由 Google Sheet 同步，請在 Sheet 修改</span>
        ) : (
          <>
            <button type="button" className="btn btn-danger-quiet" onClick={remove}>
              <Trash2 size={16} /> 刪除
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setIsEditing(true)}>
              <Pencil size={16} /> 編輯
            </button>
          </>
        )}
      </footer>
    </Modal>
  );
}
