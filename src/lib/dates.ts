export const DAY_MS = 86_400_000;

// UTC on purpose: one UTC day holds both that day's TW close (05:30 UTC) and
// US close (20:00-21:00 UTC), matching the 每日資產數據 Sheet's date labels.
// The label changes at 08:00 台灣時間.
export function todayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

// "2026/8/6", "2026-8-6", "2026.08.06", "20260806", "2026-08-06 09:30" →
// "2026-08-06". Google Sheets publishes dates in whatever display format the
// column has, while everything here compares dates as ISO strings. Null when
// it isn't a real calendar date.
export function normalizeDate(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?!\d)/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (!match) return null;
  const iso = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== iso ? null : iso;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// "2026-08-27" → "8/27"
export function formatShortDate(date: string): string {
  const [, month, day] = date.split('-');
  return `${Number(month)}/${Number(day)}`;
}

// "2026-08" → "26/8"
export function formatShortMonth(month: string): string {
  const [year, m] = month.split('-');
  return `${year.slice(2)}/${Number(m)}`;
}
