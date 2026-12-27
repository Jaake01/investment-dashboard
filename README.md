# 投資儀表板

台股、美股、加密貨幣與現金，自動更新報價並換算成台幣，一個畫面看完。

純前端（React + Vite + TypeScript），部署在 GitHub Pages，沒有後端伺服器。資料存在瀏覽器的 localStorage；登入 Google 帳號後可以跨裝置同步（選用）。

網址後面加上 `?demo` 可以看虛構的示範投資組合，不會讀取或改動任何資料。

## 功能

- **總覽**：總資產、今日損益、報酬率、走勢圖、資產配置（熱力圖／氣泡圖／圓環圖）、今日影響最大的持股、資產目標進度
- **持股**：搜尋、分類、排序、匯出 CSV；點開可看股價走勢、買賣點與交易紀錄
- **分析**：各類別歷史趨勢、時間加權報酬、最大回撤、波動度、再平衡試算、集中度與美元曝險
- **損益**：每筆賣出的損益與持有天數、勝率、賺賠比、每月損益、完整交易紀錄、匯出 CSV
- **設定**：深淺色、紅漲綠跌或綠漲紅跌、資料來源、備份與還原
- 隱藏金額模式、手機版面、可加到手機主畫面

## 資料來源

在「設定」貼上 Google Sheet 的 CSV 網址（檔案 → 共用 → 發布到網路 → 逗號分隔值）。**發布到網路的分頁，任何拿到網址的人都看得到內容。**

| 來源 | 欄位 | 用途 |
| --- | --- | --- |
| 交易紀錄（建議） | 交易日期、類別、代號、動作、成交價格、成交金額（名稱選填） | 自動算出持股、平均成本、已實現損益 |
| 持股快照 | symbol、shares、avgCost（assetClass、name 選填） | 只有目前持股，沒有交易歷史 |
| 現金帳戶（選填） | 幣別、金額 | 依幣別加總現金餘額 |
| 每日資產數據（選填） | 日期、總市值(TWD)、總成本(TWD)，以及各類別的市值與成本 | 歷史走勢 |

也可以不接 Sheet，直接在畫面上新增持股。沒有設定歷史來源時，會從第一天使用起在瀏覽器逐日記錄。

報價每分鐘自動更新，不需要 key：股票與匯率來自 [my-chart](https://github.com/Jaake01/my-chart) 的 Cloudflare Worker（Yahoo Finance），加密貨幣來自 Binance。抓不到時可以改用 Finnhub 或 Twelve Data，自備的 API key 只存在瀏覽器，不會同步，也不會寫進備份檔。

## 開發

需要 Node.js 22 以上。

```bash
npm install
npm run dev      # 開發伺服器
npm test         # 單元測試
npm run lint
npm run build
```

| 位置 | 內容 |
| --- | --- |
| `src/lib` | 計算、解析與資料讀取，沒有 React；`tests` 測的主要是這裡 |
| `src/context` | 狀態：`PortfolioContext`（資料）、`DataSyncContext`（所有自動更新的排程）、`UiContext` |
| `src/pages`、`src/components` | 畫面；圖表是自製的 SVG，在 `components/charts` |
| `scripts/record-daily-snapshot.ts` | 每天由 GitHub Actions 執行，把當天總值寫進 `data` 分支 |

## 部署

push 到 `main` 會自動建置並部署到 GitHub Pages。第一次需要在 repo 的 Settings → Pages → Source 選「GitHub Actions」。

選用的設定都放在 repo 的 Actions **Variables**，本機開發則複製 `.env.example` 成 `.env.local`：

- `FIREBASE_*`：啟用 Google 登入與跨裝置同步，權限規則見 `firestore.rules`
- `QUOTE_WORKER_URL`、`QUOTE_HISTORY_URL`：自己架設的報價服務。預設的服務只接受來自 `jaake01.github.io` 與 localhost 的請求，部署到其他網域時必須設定
- `SNAPSHOT_SHEET_URL`：每日快照要讀的交易紀錄 Sheet

## 注意事項

- 報價可能延遲或有誤，計算結果僅供個人記錄與參考，不構成投資建議。
- 已實現損益依紀錄的成交金額計算，不含沒有記錄的手續費、稅與股利；外幣以目前匯率換算，不含匯差。
- 商業使用前，請先確認 Yahoo Finance、Binance 等資料來源的授權條款。
