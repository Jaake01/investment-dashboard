import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useElementWidth } from '../../hooks/useElementWidth';
import { formatShortDate } from '../../lib/dates';
import { ChartTooltip } from './ChartTooltip';
import { leftMargin, niceScale } from './scale';

export interface TimePoint {
  date: string;
  value: number | null; // null = nothing recorded that day
}

export interface TradeMarker {
  date: string;
  action: 'buy' | 'sell';
  text: string;
}

interface Props {
  label: string; // names the chart for screen readers, and the value in the tooltip
  points: TimePoint[];
  height: number;
  formatValue: (value: number) => string;
  formatTick: (value: number) => string;
  // Split at zero: above in the "up" colour, below in the "down" one.
  signed?: boolean;
  reference?: { value: number; label: string };
  markers?: TradeMarker[];
}

const MARGIN = { top: 12, right: 18, bottom: 24 };

export function TimeSeriesChart({ label, points, height, formatValue, formatTick, signed, reference, markers = [] }: Props) {
  const [ref, width] = useElementWidth();
  const [active, setActive] = useState<number | null>(null);
  const clipId = useId();

  const values = points.map((p) => p.value).filter((v): v is number => v !== null);
  const scale = niceScale(reference ? [...values, reference.value] : values, height < 180 ? 3 : 4, signed);
  const left = leftMargin(scale.ticks.map(formatTick));
  const plotWidth = Math.max(0, width - left - MARGIN.right);
  const plotHeight = height - MARGIN.top - MARGIN.bottom;

  const xOf = (i: number) => left + (points.length === 1 ? plotWidth / 2 : (i / (points.length - 1)) * plotWidth);
  const yOf = (v: number) => MARGIN.top + ((scale.max - v) / (scale.max - scale.min)) * plotHeight;
  const baseline = signed ? yOf(0) : MARGIN.top + plotHeight;

  // Unbroken runs of recorded days. The gaps between them are bridged with a
  // faint dotted line, so missing days don't pass for a measured trend.
  const runs: number[][] = [];
  const known: number[] = [];
  points.forEach((p, i) => {
    if (p.value === null) return;
    if (known.length > 0 && known[known.length - 1] === i - 1) runs[runs.length - 1].push(i);
    else runs.push([i]);
    known.push(i);
  });
  const at = (i: number) => `${xOf(i).toFixed(1)},${yOf(points[i].value!).toFixed(1)}`;
  const linePath = runs.map((run) => `M${run.map(at).join('L')}`).join('');
  const areaPath = runs
    .filter((run) => run.length > 1)
    .map((run) => `M${xOf(run[0]).toFixed(1)},${baseline}L${run.map(at).join('L')}L${xOf(run[run.length - 1]).toFixed(1)},${baseline}Z`)
    .join('');
  const gapPath = runs
    .slice(1)
    .map((run, i) => `M${at(runs[i][runs[i].length - 1])}L${at(run[0])}`)
    .join('');

  // Evenly spaced in days, counted back from the latest one.
  const tickEvery = Math.max(1, Math.ceil(((points.length - 1) * 72) / Math.max(plotWidth, 1)));
  const dateTicks: number[] = [];
  for (let i = points.length - 1; i >= 0; i -= tickEvery) dateTicks.unshift(i);
  const spansYears = points.length > 300 && points[0].date.slice(0, 4) !== points[points.length - 1].date.slice(0, 4);
  const dateLabel = (date: string) => (spansYears ? `${date.slice(2, 4)}/${Number(date.slice(5, 7))}` : formatShortDate(date));

  const nearestKnown = (i: number) => known.reduce((best, k) => (Math.abs(k - i) < Math.abs(best - i) ? k : best), known[0]);
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    if (known.length === 0 || plotWidth === 0) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
    setActive(nearestKnown((x / plotWidth) * (points.length - 1)));
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step || known.length === 0) return;
    e.preventDefault();
    const position = active === null ? known.length - 1 : known.indexOf(active) + step;
    setActive(known[Math.max(0, Math.min(known.length - 1, position))]);
  };

  const indexByDate = new Map(points.map((p, i) => [p.date, i]));
  const placedMarkers = markers.flatMap((m) => {
    const i = indexByDate.get(m.date);
    return i === undefined || points[i].value === null ? [] : [{ ...m, i }];
  });
  const activePoint = active !== null && active < points.length ? points[active] : null;
  const last = known[known.length - 1];
  const strokes = signed
    ? [
        { key: 'up', y: 0, h: baseline },
        { key: 'down', y: baseline, h: Math.max(0, height - baseline) },
      ]
    : [{ key: 'accent', y: 0, h: height }];

  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && values.length > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${label}，${points[known[0]].date} 至 ${points[last].date}，最新 ${formatValue(points[last].value!)}。可用左右方向鍵逐日查看`}
          tabIndex={0}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
        >
          {scale.ticks.map((t) => (
            <g key={t}>
              <line className={signed && t === 0 ? 'axis-line' : 'grid-line'} x1={left} x2={width - MARGIN.right} y1={yOf(t)} y2={yOf(t)} />
              <text className="tick" x={left - 8} y={yOf(t)} textAnchor="end" dominantBaseline="central">
                {formatTick(t)}
              </text>
            </g>
          ))}
          {dateTicks.map((i) => (
            <text
              key={i}
              className="tick"
              x={xOf(i)}
              y={height - 6}
              textAnchor={xOf(i) - left < 18 ? 'start' : 'middle'}
            >
              {dateLabel(points[i].date)}
            </text>
          ))}
          {strokes.map(({ key, y, h }) => (
            <g key={key} className={`series-${key}`} clipPath={`url(#${clipId}-${key})`}>
              <clipPath id={`${clipId}-${key}`}>
                <rect x={0} y={y} width={width} height={h} />
              </clipPath>
              <path className="series-area" d={areaPath} />
              <path className="series-gap" d={gapPath} />
              <path className="series-line" d={linePath} />
            </g>
          ))}
          {reference && (
            <g>
              <line className="reference-line" x1={left} x2={width - MARGIN.right} y1={yOf(reference.value)} y2={yOf(reference.value)} />
              <text className="reference-label" x={left + 4} y={yOf(reference.value) - 6}>
                {reference.label}
              </text>
            </g>
          )}
          {placedMarkers.map((m, n) => (
            <circle key={n} className={`trade-marker trade-${m.action}`} cx={xOf(m.i)} cy={yOf(points[m.i].value!)} r={5} />
          ))}
          {active === null && (
            <circle
              className={`end-dot series-${signed ? (points[last].value! >= 0 ? 'up' : 'down') : 'accent'}`}
              cx={xOf(last)}
              cy={yOf(points[last].value!)}
              r={4}
            />
          )}
          {activePoint?.value != null && (
            <g>
              <line className="crosshair" x1={xOf(active!)} x2={xOf(active!)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} />
              <circle
                className={`end-dot series-${signed ? (activePoint.value >= 0 ? 'up' : 'down') : 'accent'}`}
                cx={xOf(active!)}
                cy={yOf(activePoint.value)}
                r={5}
              />
            </g>
          )}
        </svg>
      )}
      {activePoint?.value != null && (
        <ChartTooltip x={xOf(active!)} y={yOf(activePoint.value)} boxWidth={width}>
          <strong>{formatValue(activePoint.value)}</strong>
          <span>{activePoint.date}</span>
          {placedMarkers
            .filter((m) => m.i === active)
            .map((m, n) => (
              <span key={n}>{m.text}</span>
            ))}
        </ChartTooltip>
      )}
    </div>
  );
}
