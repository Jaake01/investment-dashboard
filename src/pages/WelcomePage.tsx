import { useState } from 'react';
import { ArrowRight, FileSpreadsheet, LogIn, Pencil, Sparkles } from 'lucide-react';
import { HoldingForm } from '../components/HoldingForm';
import { UrlField } from '../components/SheetSource';
import { useAuth } from '../context/AuthContext';
import { useDataSync } from '../context/DataSyncContext';
import { hrefFor } from '../hooks/useRoute';
import { enterDemo } from '../lib/demo';
import { isFirebaseConfigured } from '../lib/firebase';
import { downloadTransactionTemplate } from '../lib/template';

// First run: nothing to show yet, so show how to get started instead of a
// dashboard full of dashes.
export function WelcomePage() {
  const [isAdding, setIsAdding] = useState(false);
  const { signInWithGoogle, signInError } = useAuth();
  const { status } = useDataSync();
  const { holdings: sheet } = status;
  return (
    <div className="welcome">
      <h1>所有資產，一個畫面看完</h1>
      <p className="welcome-lead">台股、美股、加密貨幣與現金，自動更新報價並換算成台幣。資料存在你自己的瀏覽器。</p>
      <div className="welcome-options">
        <section className="card">
          <FileSpreadsheet size={24} />
          <h2>連接 Google Sheet</h2>
          <p>用一張交易紀錄表，自動算出持股、平均成本與已實現損益。</p>
          <UrlField setting="sheetUrl" label="交易紀錄 CSV 網址" />
          {sheet.state === 'loading' && <p className="hint">讀取中…</p>}
          {sheet.state === 'error' && <p className="error-text">{sheet.error}</p>}
          {sheet.state === 'ok' && <p className="hint">已連線，但表格裡目前沒有持股。</p>}
          <span className="button-row">
            <button type="button" className="link-btn" onClick={downloadTransactionTemplate}>
              下載範本
            </button>
            <a className="link-btn" href={hrefFor('settings')}>
              設定步驟
            </a>
          </span>
        </section>
        <section className="card">
          <Pencil size={24} />
          <h2>手動新增</h2>
          <p>輸入代號、數量與平均成本，馬上看到市值與損益。</p>
          <button type="button" className="btn btn-primary" onClick={() => setIsAdding(true)}>
            新增第一筆持股
          </button>
        </section>
        <section className="card">
          <Sparkles size={24} />
          <h2>先看看示範</h2>
          <p>用虛構的投資組合逛一圈，不會影響你的資料。</p>
          <button type="button" className="btn" onClick={enterDemo}>
            開啟示範 <ArrowRight size={16} />
          </button>
        </section>
      </div>
      {isFirebaseConfigured && (
        <p className="welcome-signin">
          在其他裝置用過了？
          <button type="button" className="link-btn" onClick={signInWithGoogle}>
            <LogIn size={16} /> 使用 Google 登入
          </button>
          {signInError && <span className="error-text">{signInError}</span>}
        </p>
      )}
      {isAdding && <HoldingForm holding={null} onClose={() => setIsAdding(false)} />}
    </div>
  );
}
