import { useMemo, useState, type FocusEvent, type PointerEvent } from 'react';
import { ChartPie } from 'lucide-react';
import { usePortfolio } from '../context/PortfolioContext';
import { useAmounts, useUi } from '../context/UiContext';
import { useElementWidth } from '../hooks/useElementWidth';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { classColor } from '../lib/classColor';
import { formatPercent } from '../lib/format';
import { storageKey } from '../lib/storage';
import { ASSET_CLASS_LABELS, ASSET_CLASSES, type AssetClass } from '../types';
import { packCircles, squarify, type Rect } from './charts/layout';
import { textWidth } from './charts/scale';
import { ChartTooltip } from './charts/ChartTooltip';
import { Card, Delta, EmptyState, Segmented } from './ui';

type ViewMode = 'heatmap' | 'bubble' | 'donut';
const VIEW_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: 'heatmap', label: '熱力圖' },
  { value: 'bubble', label: '氣泡圖' },
  { value: 'donut', label: '圓環圖' },
];

interface Slice {
  key: string;
  holdingId: string | null; // null = a currency balance
  label: string;
  assetClass: AssetClass;
  value: number; // TWD
  weight: number; // % of what's shown
  changePercent?: number;
}

// Shared by all three charts: hovering, focusing or touching a mark shows its
// tooltip; clicking one opens the holding.
function useMarkTooltip() {
  const [tip, setTip] = useState<{ key: string; x: number; y: number } | null>(null);
  const propsFor = (key: string, center: { x: number; y: number }) => ({
    onPointerMove: (e: PointerEvent<SVGElement>) => {
      const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
      setTip({ key, x: e.clientX - box.left, y: e.clientY - box.top });
    },
    onPointerLeave: () => setTip(null),
    onFocus: (e: FocusEvent<SVGElement>) => {
      if (e.currentTarget.matches(':focus-visible')) setTip({ key, ...center });
    },
    onBlur: () => setTip(null),
  });
  return { tip, propsFor };
}

function useOpenProps() {
  const { openDetail } = useUi();
  return (slice: Slice) => {
    const id = slice.holdingId;
    const label = `${slice.label}，占 ${slice.weight.toFixed(1)}%${slice.changePercent === undefined ? '' : `，漲跌 ${formatPercent(slice.changePercent, 2)}`}`;
    if (id === null) return { tabIndex: 0, role: 'img', 'aria-label': label };
    return {
      tabIndex: 0,
      role: 'button',
      'aria-label': label,
      className: 'mark clickable',
      onClick: () => openDetail(id),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDetail(id);
        }
      },
    };
  };
}

function SliceTooltip({ slice, x, y, boxWidth }: { slice: Slice; x: number; y: number; boxWidth: number }) {
  const { money } = useAmounts();
  return (
    <ChartTooltip x={x} y={y} boxWidth={boxWidth}>
      <strong>{slice.label}</strong>
      <span>
        {money(slice.value, 'TWD')}（{slice.weight.toFixed(1)}%）
      </span>
      {slice.changePercent !== undefined && (
        <span>
          漲跌 <Delta value={slice.changePercent} />
        </span>
      )}
    </ChartTooltip>
  );
}

// Full colour at ±3%, a big day for most holdings; anything beyond just stays there.
function heatFill(changePercent: number | undefined): string {
  if (changePercent === undefined) return 'var(--heat-flat)';
  const strength = Math.min(1, Math.abs(changePercent) / 3) ** 0.7 * 100;
  return `color-mix(in oklab, var(--heat-${changePercent >= 0 ? 'up' : 'down'}) ${strength.toFixed(0)}%, var(--heat-flat))`;
}

function Heatmap({ slices, width, height }: { slices: Slice[]; width: number; height: number }) {
  const { tip, propsFor } = useMarkTooltip();
  const openProps = useOpenProps();
  const HEADER = 20;

  // Classes first, then holdings within each, so a class reads as one block.
  const groups = useMemo(() => {
    const byClass = ASSET_CLASSES.map((assetClass) => {
      const own = slices.filter((s) => s.assetClass === assetClass);
      return { assetClass, own, total: own.reduce((sum, s) => sum + s.value, 0) };
    })
      .filter((g) => g.total > 0)
      .sort((a, b) => b.total - a.total);
    const boxes = squarify(byClass.map((g) => g.total), { x: 0, y: 0, w: width + 4, h: height + 4 });
    return byClass.map((g, i) => {
      const box = { ...boxes[i], w: boxes[i].w - 4, h: boxes[i].h - 4 };
      const hasHeader = byClass.length > 1 && box.h > 60 && box.w > 60;
      const inner: Rect = hasHeader ? { ...box, y: box.y + HEADER, h: box.h - HEADER } : box;
      return { ...g, box, hasHeader, cells: squarify(g.own.map((s) => s.value), inner) };
    });
  }, [slices, width, height]);

  const active = tip && slices.find((s) => s.key === tip.key);
  return (
    <>
      <svg width={width} height={height} role="group" aria-label="持股熱力圖：面積是市值，顏色是當日漲跌">
        {groups.map((g) => (
          <g key={g.assetClass}>
            {g.hasHeader && (
              <text className="heat-group" x={g.box.x + 2} y={g.box.y + 14}>
                {ASSET_CLASS_LABELS[g.assetClass]} {((g.total / slices.reduce((sum, s) => sum + s.value, 0)) * 100).toFixed(0)}%
              </text>
            )}
            {g.own.map((slice, i) => {
              const c = g.cells[i];
              const w = Math.max(0, c.w - 2);
              const h = Math.max(0, c.h - 2);
              const size = Math.max(10, Math.min(24, (w - 10) / textWidth(slice.label), h / 2.6));
              const fits = w >= textWidth(slice.label) * size + 6 && h > size + 6;
              const change = slice.changePercent === undefined ? `${slice.weight.toFixed(1)}%` : formatPercent(slice.changePercent, 2);
              const subSize = Math.max(10, size * 0.62);
              const fitsChange = fits && h > size + subSize + 12 && w > textWidth(change) * subSize + 4;
              return (
                <g key={slice.key} {...openProps(slice)} {...propsFor(slice.key, { x: c.x + w / 2, y: c.y + h / 2 })}>
                  <rect className="mark-shape" x={c.x} y={c.y} width={w} height={h} rx={4} style={{ fill: heatFill(slice.changePercent) }} />
                  {fits && (
                    <text className="on-mark" x={c.x + w / 2} y={c.y + h / 2 - (fitsChange ? subSize * 0.6 : 0)} fontSize={size} fontWeight={650}>
                      {slice.label}
                    </text>
                  )}
                  {fitsChange && (
                    <text className="on-mark" x={c.x + w / 2} y={c.y + h / 2 + size * 0.62} fontSize={subSize}>
                      {change}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      {tip && active && <SliceTooltip slice={active} x={tip.x} y={tip.y} boxWidth={width} />}
    </>
  );
}

function Bubbles({ slices, width, height }: { slices: Slice[]; width: number; height: number }) {
  const { tip, propsFor } = useMarkTooltip();
  const openProps = useOpenProps();
  const circles = useMemo(() => {
    const present = ASSET_CLASSES.filter((c) => slices.some((s) => s.assetClass === c));
    return packCircles(slices.map((s) => s.value), slices.map((s) => present.indexOf(s.assetClass)), present.length, width, height);
  }, [slices, width, height]);

  const active = tip && slices.find((s) => s.key === tip.key);
  return (
    <>
      <svg width={width} height={height} role="group" aria-label="持股氣泡圖：面積是市值，顏色是資產類別">
        {slices.map((slice, i) => {
          const { x, y, r } = circles[i];
          const size = Math.min(20, (r * 1.7) / textWidth(slice.label));
          const showLabel = size >= 9;
          const showShare = showLabel && r > 24;
          return (
            <g key={slice.key} {...openProps(slice)} {...propsFor(slice.key, { x, y })}>
              <circle className="mark-shape" cx={x} cy={y} r={r} style={{ fill: classColor(slice.assetClass) }} />
              {showLabel && (
                <text className={`on-mark on-${slice.assetClass}`} x={x} y={y - (showShare ? size * 0.4 : 0)} fontSize={size} fontWeight={650}>
                  {slice.label}
                </text>
              )}
              {showShare && (
                <text className={`on-mark on-${slice.assetClass}`} x={x} y={y + size * 0.65} fontSize={Math.max(10, size * 0.7)}>
                  {slice.weight.toFixed(1)}%
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {tip && active && <SliceTooltip slice={active} x={tip.x} y={tip.y} boxWidth={width} />}
    </>
  );
}

function Donut({ width }: { width: number }) {
  const { view } = usePortfolio();
  const { money } = useAmounts();
  const [active, setActive] = useState<AssetClass | null>(null);
  const classes = view.classes.filter((c) => (c.valueTwd ?? 0) > 0);
  const total = classes.reduce((sum, c) => sum + c.valueTwd!, 0);
  const size = Math.min(290, width);
  const outer = size / 2 - 4;
  const inner = outer * 0.66;
  const center = size / 2;
  const point = (radius: number, turn: number) => {
    const angle = turn * Math.PI * 2 - Math.PI / 2;
    return `${center + radius * Math.cos(angle)},${center + radius * Math.sin(angle)}`;
  };
  let turn = 0;
  const shown = classes.find((c) => c.assetClass === active);

  return (
    <div className="donut">
      <svg width={size} height={size} role="img" aria-label={classes.map((c) => `${ASSET_CLASS_LABELS[c.assetClass]} ${c.weight.toFixed(1)}%`).join('，')}>
        {classes.map((c) => {
          // A full circle has no arc between its (identical) end points.
          const share = Math.min(0.9999, c.valueTwd! / total);
          const from = turn;
          const to = (turn += share);
          const large = share > 0.5 ? 1 : 0;
          return (
            <path
              key={c.assetClass}
              className={`mark-shape donut-arc ${active && active !== c.assetClass ? 'dimmed' : ''}`}
              style={{ fill: classColor(c.assetClass) }}
              d={`M${point(outer, from)}A${outer},${outer} 0 ${large} 1 ${point(outer, to)}L${point(inner, to)}A${inner},${inner} 0 ${large} 0 ${point(inner, from)}Z`}
              onPointerEnter={() => setActive(c.assetClass)}
              onPointerLeave={() => setActive(null)}
            />
          );
        })}
        <text className="donut-label" x={center} y={center - 14}>
          {shown ? ASSET_CLASS_LABELS[shown.assetClass] : '總資產'}
        </text>
        <text className="donut-value" x={center} y={center + 12}>
          {money(shown ? shown.valueTwd : view.totalTwd, 'TWD')}
        </text>
      </svg>
      <ul className="donut-legend">
        {classes.map((c) => (
          <li key={c.assetClass} onPointerEnter={() => setActive(c.assetClass)} onPointerLeave={() => setActive(null)}>
            <span className="swatch" style={{ background: classColor(c.assetClass) }} />
            <span>{ASSET_CLASS_LABELS[c.assetClass]}</span>
            <span className="num muted">{money(c.valueTwd, 'TWD')}</span>
            <strong className="num">{c.weight.toFixed(1)}%</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ALL = 'all';

export function AllocationCard() {
  const { view } = usePortfolio();
  const [mode, setMode] = useLocalStorage<ViewMode>(storageKey('allocationView'), 'heatmap');
  const [filter, setFilter] = useState<AssetClass | typeof ALL>(ALL);
  const [ref, width] = useElementWidth();

  const slices = useMemo<Slice[]>(() => {
    const all: Slice[] = [
      ...view.positions.map((p) => ({
        key: p.id,
        holdingId: p.id,
        label: p.label,
        assetClass: p.assetClass,
        value: p.valueTwd ?? 0,
        weight: 0,
        changePercent: p.changePercent,
      })),
      ...view.cashBalances.map((c) => ({
        key: `cash-${c.currency}`,
        holdingId: null,
        label: `${c.currency} 現金`,
        assetClass: 'cash' as const,
        value: c.valueTwd ?? 0,
        weight: 0,
      })),
    ].filter((s) => s.value > 0 && (mode === 'donut' || filter === ALL || s.assetClass === filter));
    const total = all.reduce((sum, s) => sum + s.value, 0);
    return all.map((s) => ({ ...s, weight: (s.value / total) * 100 })).sort((a, b) => b.value - a.value);
  }, [view, filter, mode]);

  const height = width < 520 ? 340 : 440;
  const classesPresent = view.classes.map((c) => c.assetClass);

  return (
    <Card
      title="資產配置"
      className="allocation-card"
      actions={<Segmented label="圖表類型" options={VIEW_OPTIONS} value={mode} onChange={setMode} />}
    >
      {mode !== 'donut' && classesPresent.length > 1 && (
        <div className="chips" role="group" aria-label="資產類別">
          {[ALL as typeof ALL, ...classesPresent].map((c) => (
            <button key={c} type="button" className="chip" aria-pressed={filter === c} onClick={() => setFilter(c)}>
              {c !== ALL && mode === 'bubble' && <span className="swatch" style={{ background: classColor(c) }} />}
              {c === ALL ? '全部' : ASSET_CLASS_LABELS[c]}
            </button>
          ))}
        </div>
      )}
      <div ref={ref} className="chart">
        {slices.length === 0 ? (
          <EmptyState icon={<ChartPie size={28} />} title={view.totalTwd === null ? '等待匯率…' : '這個類別目前沒有持股'} />
        ) : width === 0 ? null : mode === 'heatmap' ? (
          <Heatmap slices={slices} width={width} height={height} />
        ) : mode === 'bubble' ? (
          <Bubbles slices={slices} width={width} height={height} />
        ) : (
          <Donut width={width} />
        )}
      </div>
      {mode === 'heatmap' && slices.length > 0 && (
        <p className="heat-legend">
          <span>面積＝市值</span>
          <span className="heat-scale">
            {formatPercent(-3, 0)}
            {[-3, -1.5, 0, 1.5, 3].map((v) => (
              <i key={v} style={{ background: heatFill(v) }} />
            ))}
            {formatPercent(3, 0)}
          </span>
        </p>
      )}
    </Card>
  );
}
