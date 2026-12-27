import { useState, type ReactNode } from 'react';
import { useDataSync, type SourceId } from '../context/DataSyncContext';
import { usePortfolio } from '../context/PortfolioContext';
import { formatDateTime } from '../lib/format';

type UrlSetting = 'sheetUrl' | 'cashLedgerSheetUrl' | 'dailyAssetSheetUrl' | 'snapshotsUrl' | 'priceHistorySheetUrl';

const STATE_LABELS = { off: '未設定', loading: '同步中…', ok: '已連線', error: '連線失敗' };

// A Sheet's edit/share link is the obvious thing to paste, and doesn't work.
function problemWith(url: string): string | null {
  if (!url) return null;
  if (!/^https:\/\//.test(url)) return '網址需要以 https:// 開頭';
  if (/docs\.google\.com\/spreadsheets\/d\/(?!e\/)/.test(url)) {
    return '這是 Sheet 的編輯連結。請用「檔案 → 共用 → 發布到網路」產生 CSV 網址';
  }
  if (/docs\.google\.com\/spreadsheets\/d\/e\/.*\/pubhtml/.test(url)) return '發布格式請選擇「逗號分隔值 (.csv)」，而不是網頁';
  return null;
}

// The URL is saved on blur or Enter, not on every keystroke: each saved value
// is fetched right away.
export function UrlField({ setting, label }: { setting: UrlSetting; label: string }) {
  const { settings, setSettings } = usePortfolio();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const save = () => {
    if (draft === null) return;
    const url = draft.trim();
    const found = problemWith(url);
    setProblem(found);
    if (found) return;
    if (url !== settings[setting]) setSettings({ [setting]: url });
    setDraft(null);
  };

  return (
    <>
      <input
        type="url"
        aria-label={label}
        placeholder="貼上發布的 CSV 網址"
        spellCheck={false}
        value={draft ?? settings[setting]}
        onChange={(e) => {
          setDraft(e.target.value);
          setProblem(null);
        }}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
        }}
      />
      {problem && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

export function SheetSource({
  title,
  description,
  setting,
  source,
  children,
}: {
  title: string;
  description: ReactNode;
  setting: UrlSetting;
  source?: SourceId;
  children?: ReactNode; // format details, folded away
}) {
  const { settings } = usePortfolio();
  const { status } = useDataSync();
  const s = source && settings[setting].trim() ? status[source] : null;
  return (
    <div className="setting">
      <div className="setting-header">
        <h3>{title}</h3>
        {s && (
          <span className={`source-status source-${s.state}`}>
            {STATE_LABELS[s.state]}
            {s.state === 'ok' && s.updatedAt && `・${formatDateTime(s.updatedAt)}`}
          </span>
        )}
      </div>
      <p className="hint">{description}</p>
      <UrlField setting={setting} label={`${title}網址`} />
      {s?.state === 'error' && <p className="error-text">{s.error}</p>}
      {children && (
        <details>
          <summary>欄位格式與設定步驟</summary>
          <div className="details-body">{children}</div>
        </details>
      )}
    </div>
  );
}
