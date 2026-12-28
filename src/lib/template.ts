import { downloadFile, toCsv } from './backup';

// Headers match parseTransactionsCsv.
export function downloadTransactionTemplate(): void {
  downloadFile(
    '交易紀錄範本.csv',
    toCsv([
      ['交易日期', '類別', '代號', '名稱', '動作', '成交價格', '成交金額'],
      ['2026-01-05', '台股', '2330', '台積電', '買入', 1000, 100000],
      ['2026-01-06', '美股', 'AAPL', 'Apple', '買入', 200, 2000],
      ['2026-01-07', '加密貨幣', 'BTC', 'Bitcoin', '買入', 90000, 900],
      ['2026-02-10', '美股', 'AAPL', 'Apple', '賣出', 220, 1100],
    ]),
    'text/csv;charset=utf-8',
  );
}
