import { useRef, useState } from 'react';
import { Download, LogOut, Trash2, Upload } from 'lucide-react';
import { SheetSource } from '../components/SheetSource';
import { Card, Modal, Segmented } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useDataSync } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { useUi } from '../context/UiContext';
import { BackupError, createBackup, downloadFile, parseBackup, type Backup } from '../lib/backup';
import { todayDateString } from '../lib/dates';
import { enterDemo, isDemo } from '../lib/demo';
import { isFirebaseConfigured } from '../lib/firebase';
import { formatDateTime, formatNumber } from '../lib/format';
import { PRICE_PROVIDERS } from '../lib/priceProviders';
import { clearStorage } from '../lib/storage';
import { downloadTransactionTemplate } from '../lib/template';
import { activeApiKeyFor, type PriceProviderId, type Theme, type UpColor } from '../types';

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: 'system', label: '跟隨系統' },
  { value: 'light', label: '淺色' },
  { value: 'dark', label: '深色' },
];
const UP_COLOR_OPTIONS: { value: UpColor; label: string }[] = [
  { value: 'red', label: '紅漲綠跌' },
  { value: 'green', label: '綠漲紅跌' },
];

function AccountCard() {
  const { user, loading, signInError, signInWithGoogle, signOutUser } = useAuth();
  const { syncStatus, syncError } = usePortfolio();
  if (!isFirebaseConfigured || isDemo) return null;
  return (
    <Card title="帳號同步" hint="登入後，持股與設定會同步到你的其他裝置。API key 只留在這台裝置，不會上傳。">
      {loading ? (
        <p className="hint">讀取登入狀態…</p>
      ) : user ? (
        <div className="setting-row">
          <div>
            <strong>{user.email}</strong>
            <p className={syncStatus === 'error' ? 'error-text' : 'hint'}>
              {syncStatus === 'error' ? `同步失敗：${syncError}` : syncStatus === 'idle' ? '已同步' : '同步中…'}
            </p>
          </div>
          <button type="button" className="btn" onClick={signOutUser}>
            <LogOut size={16} /> 登出
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-primary" onClick={signInWithGoogle}>
          使用 Google 登入
        </button>
      )}
      {signInError && <p className="error-text">{signInError}</p>}
    </Card>
  );
}

function PreferencesCard() {
  const { settings, setSettings } = usePortfolio();
  const [goal, setGoal] = useState<string | null>(null);
  const saveGoal = () => {
    if (goal === null) return;
    setSettings({ goalTwd: Math.max(0, Number(goal.replace(/[,\s]/g, '')) || 0) });
    setGoal(null);
  };
  return (
    <Card title="偏好">
      <div className="setting-row">
        <h3>外觀</h3>
        <Segmented label="外觀" options={THEME_OPTIONS} value={settings.theme} onChange={(theme) => setSettings({ theme })} />
      </div>
      <div className="setting-row">
        <h3>漲跌顏色</h3>
        <Segmented label="漲跌顏色" options={UP_COLOR_OPTIONS} value={settings.upColor} onChange={(upColor) => setSettings({ upColor })} />
      </div>
      <div className="setting-row">
        <div>
          <h3>資產目標（台幣）</h3>
          <p className="hint">設定後，總覽會顯示達成進度。留空則不顯示。</p>
        </div>
        <input
          className="goal-input num"
          inputMode="numeric"
          aria-label="資產目標（台幣）"
          placeholder="10,000,000"
          value={goal ?? (settings.goalTwd > 0 ? formatNumber(settings.goalTwd) : '')}
          onChange={(e) => setGoal(e.target.value)}
          onBlur={saveGoal}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveGoal();
          }}
        />
      </div>
    </Card>
  );
}

const PUBLISH_STEPS = (tab: string) => (
  <ol>
    <li>在 Google Sheet 選「檔案 → 共用 → 發布到網路」。</li>
    <li>只選「{tab}」分頁，格式選「逗號分隔值 (.csv)」。</li>
    <li>按「發布」，把產生的網址貼到上面。</li>
  </ol>
);

function SourcesCard() {
  return (
    <Card
      title="資料來源"
      hint="連接 Google Sheet 後會自動同步。注意：發布到網路的分頁，任何拿到網址的人都看得到內容。"
    >
      <SheetSource title="交易紀錄／持股" setting="sheetUrl" source="holdings" description="持股與已實現損益的來源，每 15 分鐘同步一次。">
        <p>
          <strong>交易紀錄（建議）</strong>：需要「交易日期、類別、代號、動作、成交價格、成交金額」，名稱選填。動作填「買入」或「賣出」，會自動算出股數、平均成本與已實現損益。
        </p>
        <p>
          <strong>持股快照</strong>：需要「symbol、shares、avgCost」，assetClass 與 name 選填。
        </p>
        {PUBLISH_STEPS('交易紀錄')}
        <button type="button" className="btn" onClick={downloadTransactionTemplate}>
          <Download size={16} /> 下載交易紀錄範本
        </button>
      </SheetSource>
      <SheetSource title="現金帳戶（選填）" setting="cashLedgerSheetUrl" source="cash" description="依幣別加總每一筆異動，得到目前的現金餘額。">
        <p>需要「幣別、金額」兩欄，日期、類型、說明選填。金額正數是入帳、負數是扣款。支援 TWD、USD、USDT、JPY。</p>
        {PUBLISH_STEPS('現金帳戶')}
      </SheetSource>
      <SheetSource
        title="每日資產數據（選填）"
        setting="dailyAssetSheetUrl"
        source="history"
        description="歷史走勢的來源。沒有設定時，會從現在起在這個瀏覽器逐日記錄。"
      >
        <p>
          需要「日期、總市值(TWD)、總成本(TWD)」，以及各類別的市值與成本欄位（例如「美股市值(USD)」「美股成本(USD)」）。通常由 Apps Script 每天自動寫入。
        </p>
        {PUBLISH_STEPS('每日資產數據')}
      </SheetSource>
    </Card>
  );
}

function QuotesCard() {
  const { settings, setSettings, fxRate } = usePortfolio();
  const { missingQuotes } = useDataSync();
  return (
    <Card title="報價" hint="股票、加密貨幣與匯率每分鐘自動更新，不需要設定。">
      {fxRate && (
        <p className="fx-line num">
          <span>1 USD = NT${formatNumber(fxRate.usdToTwd)}</span>
          {fxRate.jpyToTwd !== undefined && <span>1 JPY = NT${formatNumber(fxRate.jpyToTwd)}</span>}
          <span className="muted">{formatDateTime(fxRate.updatedAt)} 更新</span>
        </p>
      )}
      {missingQuotes.length > 0 && <p className="warning-text">目前查不到報價：{missingQuotes.join('、')}。沿用上次取得的價格，沒有的話以平均成本計算。</p>}
      <details>
        <summary>進階：備援來源</summary>
        <div className="details-body">
          <p>主要來源抓不到時，按「重新整理」會改試這裡設定的來源。</p>
          <div className="form-row">
            <label>
              備援報價 API
              <select value={settings.priceProvider} onChange={(e) => setSettings({ priceProvider: e.target.value as PriceProviderId })}>
                <option value="none">不使用</option>
                {Object.values(PRICE_PROVIDERS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {settings.priceProvider !== 'none' && (
              <label>
                API key
                <input
                  type="password"
                  autoComplete="off"
                  value={activeApiKeyFor(settings)}
                  onChange={(e) => setSettings(settings.priceProvider === 'finnhub' ? { finnhubApiKey: e.target.value } : { twelveDataApiKey: e.target.value })}
                />
              </label>
            )}
          </div>
          <SheetSource title="股價歷史 Sheet" setting="priceHistorySheetUrl" description="台股收盤價的備援，需要 symbol、date、close 三欄。" />
          <SheetSource title="每日快照 JSON" setting="snapshotsUrl" source="history" description="由 GitHub Actions 每日記錄的 snapshots.json，沒有設定「每日資產數據」時使用。不含現金帳戶餘額。" />
        </div>
      </details>
    </Card>
  );
}

function DataCard() {
  const { holdings, settings, localHistory, restoreBackup } = usePortfolio();
  const { user } = useAuth();
  const { showToast } = useUi();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPending(parseBackup(await file.text()));
    } catch (err) {
      showToast(err instanceof BackupError ? err.message : '讀取備份檔失敗', { tone: 'error' });
    }
  };

  return (
    <Card title="備份與資料" hint={user ? '資料存在這個瀏覽器，並同步到你的帳號。' : '資料只存在這個瀏覽器，清除瀏覽資料就會消失，建議定期匯出備份。'}>
      <div className="button-row">
        <button
          type="button"
          className="btn"
          onClick={() => downloadFile(`投資儀表板備份-${todayDateString()}.json`, createBackup(holdings, settings, localHistory), 'application/json')}
        >
          <Download size={16} /> 匯出備份
        </button>
        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
          <Upload size={16} /> 匯入備份
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            void readFile(e.target.files?.[0]);
            e.target.value = ''; // so picking the same file again fires
          }}
        />
        {!isDemo && (
          <button type="button" className="btn" onClick={enterDemo}>
            看示範資料
          </button>
        )}
        {!isDemo && (
          <button type="button" className="btn btn-danger-quiet" onClick={() => setIsClearing(true)}>
            <Trash2 size={16} /> 清除這台裝置的資料
          </button>
        )}
      </div>

      {pending && (
        <Modal title="匯入備份？" onClose={() => setPending(null)}>
          <p>
            備份裡有 {pending.holdings.length} 筆持股。匯入後會取代目前的 {holdings.length} 筆持股與設定，無法復原。
          </p>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setPending(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                restoreBackup(pending);
                setPending(null);
                showToast('備份已匯入');
              }}
            >
              取代並匯入
            </button>
          </div>
        </Modal>
      )}
      {isClearing && (
        <Modal title="清除這台裝置的資料？" onClose={() => setIsClearing(false)}>
          <p>
            持股、設定與 API key 都會從這個瀏覽器移除，無法復原。
            {user ? '已同步到帳號的持股與設定不受影響，頁面重新載入後會再次同步下來；如果不希望這樣，請先登出。' : '你沒有登入帳號，建議先匯出備份。'}
          </p>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setIsClearing(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                clearStorage();
                window.location.reload();
              }}
            >
              清除資料
            </button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function SettingsPage() {
  return (
    <div className="settings">
      <AccountCard />
      <PreferencesCard />
      <SourcesCard />
      <QuotesCard />
      <DataCard />
      <p className="disclaimer">報價可能延遲或有誤，所有計算僅供個人記錄與參考，不構成投資建議。</p>
    </div>
  );
}
