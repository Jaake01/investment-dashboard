import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// Positioned inside the nearest .chart box, beside the anchor point and
// flipped/clamped so it never leaves the box sideways (which would make the
// whole page scroll horizontally on a phone).
export function ChartTooltip({ x, y, boxWidth, children }: { x: number; y: number; boxWidth: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && (el.offsetWidth !== size.w || el.offsetHeight !== size.h)) setSize({ w: el.offsetWidth, h: el.offsetHeight });
  });
  const gap = 14;
  const left = x + gap + size.w <= boxWidth ? x + gap : Math.max(0, Math.min(x - gap - size.w, boxWidth - size.w));
  return (
    <div ref={ref} className="chart-tooltip" style={{ left, top: Math.max(0, y - size.h - 8), visibility: size.w ? 'visible' : 'hidden' }}>
      {children}
    </div>
  );
}
