import { useState, type FormEvent } from 'react';
import { usePortfolio } from '../context/PortfolioContext';
import { useUi } from '../context/UiContext';
import { currencyFor, currentPriceFor } from '../lib/calculations';
import { CURRENCY_PREFIX, formatMoney, formatShares } from '../lib/format';
import { guessAssetClassFromSymbol } from '../lib/symbolClass';
import { ASSET_CLASSES, ASSET_CLASS_LABELS, type AssetClass, type Currency, type Holding } from '../types';
import { Modal } from './ui';

// Below this, a share count is "fully drained" rather than a real leftover
// position — floating-point subtraction essentially never lands on exactly 0.
const SHARES_EPSILON = 1e-6;

type CashKind = 'balance' | 'security';

function isCashBalance(h: Holding): boolean {
  return h.assetClass === 'cash' && (h.symbol === '' || h.symbol === 'USD' || h.symbol === 'TWD');
}

export function HoldingForm({ holding, onClose }: { holding: Holding | null; onClose: () => void }) {
  const { holdings, prices, addHolding, updateHolding, deleteHolding } = usePortfolio();
  const { showToast } = useUi();

  const [assetClass, setAssetClass] = useState<AssetClass>(holding?.assetClass ?? 'us_stock');
  // Once true, typing a symbol no longer changes the class.
  const [classTouched, setClassTouched] = useState(holding !== null);
  const [symbol, setSymbol] = useState(holding?.symbol ?? '');
  const [name, setName] = useState(holding?.name ?? '');
  const [shares, setShares] = useState(holding ? String(holding.shares) : '');
  const [avgCost, setAvgCost] = useState(holding ? String(holding.avgCost) : '');
  const [notes, setNotes] = useState(holding?.notes ?? '');
  const [cashKind, setCashKind] = useState<CashKind>(holding && !isCashBalance(holding) ? 'security' : 'balance');
  const [cashCurrency, setCashCurrency] = useState<Currency>(holding?.symbol === 'USD' ? 'USD' : 'TWD');
  const [deductFrom, setDeductFrom] = useState('');
  const [error, setError] = useState('');

  const isBalance = assetClass === 'cash' && cashKind === 'balance';
  const normalizedSymbol = symbol.trim().toUpperCase();
  const currency = isBalance ? cashCurrency : currencyFor({ assetClass, symbol: normalizedSymbol });

  // Only when adding a new non-cash holding, and only from cash in the same
  // currency: funding a USD buy from TWD would need a conversion rate.
  const fundingSources =
    holding || assetClass === 'cash' ? [] : holdings.filter((h) => h.assetClass === 'cash' && h.source === 'manual' && currencyFor(h) === currency);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const sharesNum = Number(shares);
    const costNum = isBalance ? 1 : Number(avgCost);
    if (!isBalance && !normalizedSymbol) return setError('請輸入代號');
    if (!shares.trim() || !Number.isFinite(sharesNum) || sharesNum <= 0) return setError(isBalance ? '請輸入大於 0 的金額' : '數量必須大於 0');
    if (!isBalance && (!avgCost.trim() || !Number.isFinite(costNum) || costNum < 0)) return setError('請輸入平均成本');
    const finalSymbol = isBalance ? (cashCurrency === 'USD' ? 'USD' : '') : normalizedSymbol;
    if (finalSymbol && holdings.some((h) => h.id !== holding?.id && h.symbol === finalSymbol)) {
      return setError(isBalance ? '已經有一筆美元現金了，請直接編輯那一筆' : `已經有 ${finalSymbol} 了，請直接編輯那一筆`);
    }

    const source = holdings.find((h) => h.id === deductFrom);
    let remaining = 0;
    if (source) {
      const { price } = currentPriceFor(source, prices);
      const cost = sharesNum * costNum;
      if (cost > source.shares * price + 0.005) {
        return setError(`「${source.symbol || '現金'}」只有 ${formatMoney(source.shares * price, currency)}，不夠支付 ${formatMoney(cost, currency)}`);
      }
      remaining = price > 0 ? source.shares - cost / price : source.shares;
    }

    const input = {
      symbol: finalSymbol,
      name: name.trim() || undefined,
      shares: sharesNum,
      avgCost: costNum,
      assetClass,
      notes: notes.trim() || undefined,
    };
    if (holding) {
      updateHolding(holding.id, input);
      showToast('已儲存變更');
    } else {
      addHolding(input);
      if (source) {
        if (remaining <= SHARES_EPSILON) deleteHolding(source.id);
        else updateHolding(source.id, { shares: remaining });
      }
      showToast(`已新增 ${finalSymbol || input.name || '現金'}`);
    }
    onClose();
  };

  return (
    <Modal title={holding ? '編輯持股' : '新增持股'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <label>
          資產類別
          <select
            value={assetClass}
            onChange={(e) => {
              setAssetClass(e.target.value as AssetClass);
              setClassTouched(true);
            }}
          >
            {ASSET_CLASSES.map((c) => (
              <option key={c} value={c}>
                {ASSET_CLASS_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        {assetClass === 'cash' && (
          <label>
            項目
            <select value={cashKind} onChange={(e) => setCashKind(e.target.value as CashKind)}>
              <option value="balance">現金餘額</option>
              <option value="security">視為現金的股票／ETF（例如短債 ETF）</option>
            </select>
          </label>
        )}

        {isBalance ? (
          <div className="form-row">
            <label>
              幣別
              <select value={cashCurrency} onChange={(e) => setCashCurrency(e.target.value as Currency)}>
                <option value="TWD">台幣 TWD</option>
                <option value="USD">美元 USD</option>
              </select>
            </label>
            <label>
              金額
              <input type="number" inputMode="decimal" step="any" min="0" value={shares} onChange={(e) => setShares(e.target.value)} placeholder="100000" />
            </label>
          </div>
        ) : (
          <>
            <label>
              代號
              <input
                value={symbol}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                autoFocus={!holding}
                placeholder="AAPL、2330、BTC"
                onChange={(e) => {
                  setSymbol(e.target.value);
                  if (!classTouched) setAssetClass(guessAssetClassFromSymbol(e.target.value));
                }}
              />
            </label>
            <div className="form-row">
              <label>
                數量
                <input type="number" inputMode="decimal" step="any" min="0" value={shares} onChange={(e) => setShares(e.target.value)} placeholder="10" />
              </label>
              <label>
                平均成本（{CURRENCY_PREFIX[currency]}）
                <input type="number" inputMode="decimal" step="any" min="0" value={avgCost} onChange={(e) => setAvgCost(e.target.value)} placeholder="150" />
              </label>
            </div>
          </>
        )}
        <label>
          名稱（選填）
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={isBalance ? '例如 緊急預備金' : '例如 台積電'} />
        </label>
        <label>
          備註（選填）
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {fundingSources.length > 0 && (
          <label>
            買入資金
            <select value={deductFrom} onChange={(e) => setDeductFrom(e.target.value)}>
              <option value="">不扣款</option>
              {fundingSources.map((h) => (
                <option key={h.id} value={h.id}>
                  從 {h.symbol || h.name || '現金餘額'} 扣款（現有 {formatShares(h.shares, 'cash')}）
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            {holding ? '儲存' : '新增'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
