export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

// Rough width of a label in units of its font size. Han characters are square;
// capitals and % are wider than digits.
export function textWidth(text: string): number {
  return [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x2e7f ? 1 : /[A-Z%+−]/.test(c) ? 0.74 : /[.,/ ]/.test(c) ? 0.32 : 0.63), 0);
}

export const TICK_FONT_SIZE = 12;

// Room for the widest tick label plus the gap to the plot.
export function leftMargin(tickLabels: string[]): number {
  return Math.ceil(Math.max(...tickLabels.map(textWidth)) * TICK_FONT_SIZE) + 10;
}

// Round tick values (1/2/2.5/5 × 10ⁿ apart) covering the data.
export function niceScale(values: number[], targetTicks: number, includeZero = false): Scale {
  let min = Math.min(...values, ...(includeZero ? [0] : []));
  let max = Math.max(...values, ...(includeZero ? [0] : []));
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] };
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= includeZero && min === 0 ? 0 : pad;
    max += pad;
  }
  const rough = (max - min) / targetTicks;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!;
  const from = Math.floor(min / step + 1e-9);
  const to = Math.ceil(max / step - 1e-9);
  const ticks = Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}
