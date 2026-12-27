import { useState } from 'react';
import { useElementWidth } from '../../hooks/useElementWidth';
import { ChartTooltip } from './ChartTooltip';
import { leftMargin, niceScale } from './scale';

interface Props {
  label: string;
  bars: { key: string; label: string; value: number }[];
  height: number;
  formatValue: (value: number) => string;
  formatTick: (value: number) => string;
}

const MARGIN = { top: 10, right: 10, bottom: 24 };

// Gains up, losses down, from one zero line.
export function BarChart({ label, bars, height, formatValue, formatTick }: Props) {
  const [ref, width] = useElementWidth();
  const [active, setActive] = useState<number | null>(null);

  const scale = niceScale(bars.map((b) => b.value), 4, true);
  const left = leftMargin(scale.ticks.map(formatTick));
  const plotWidth = Math.max(0, width - left - MARGIN.right);
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const yOf = (v: number) => MARGIN.top + ((scale.max - v) / (scale.max - scale.min)) * plotHeight;
  const slot = plotWidth / bars.length;
  const barWidth = Math.min(24, slot * 0.6);
  const labelEvery = Math.ceil(38 / Math.max(slot, 1));

  // Rounded at the data end, square on the zero line.
  const barPath = (value: number, x: number) => {
    const zero = yOf(0);
    const end = yOf(value);
    const r = Math.min(4, Math.abs(end - zero), barWidth / 2);
    const dir = value >= 0 ? 1 : -1;
    return `M${x},${zero}V${end + dir * r}Q${x},${end} ${x + r},${end}H${x + barWidth - r}Q${x + barWidth},${end} ${x + barWidth},${end + dir * r}V${zero}Z`;
  };

  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label={label} onPointerLeave={() => setActive(null)}>
          {scale.ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'axis-line' : 'grid-line'} x1={left} x2={width - MARGIN.right} y1={yOf(t)} y2={yOf(t)} />
              <text className="tick" x={left - 8} y={yOf(t)} textAnchor="end" dominantBaseline="central">
                {formatTick(t)}
              </text>
            </g>
          ))}
          {bars.map((b, i) => (
            <g
              key={b.key}
              className={`bar ${active !== null && active !== i ? 'dimmed' : ''}`}
              tabIndex={0}
              role="img"
              aria-label={`${b.label}：${formatValue(b.value)}`}
              onPointerEnter={() => setActive(i)}
              onPointerDown={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            >
              <rect x={left + i * slot} y={MARGIN.top} width={slot} height={plotHeight} fill="transparent" />
              {b.value !== 0 && <path className={b.value > 0 ? 'fill-up' : 'fill-down'} d={barPath(b.value, left + i * slot + (slot - barWidth) / 2)} />}
              {(bars.length - 1 - i) % labelEvery === 0 && (
                <text className="tick" x={left + (i + 0.5) * slot} y={height - 6} textAnchor="middle">
                  {b.label}
                </text>
              )}
            </g>
          ))}
        </svg>
      )}
      {active !== null && bars[active] && (
        <ChartTooltip x={left + (active + 0.5) * slot} y={yOf(Math.max(0, bars[active].value))} boxWidth={width}>
          <strong>{formatValue(bars[active].value)}</strong>
          <span>{bars[active].label}</span>
        </ChartTooltip>
      )}
    </div>
  );
}
