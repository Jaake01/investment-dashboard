export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Squarified treemap: rectangles with areas proportional to `values` (sorted
// descending), as close to square as possible.
export function squarify(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0 || box.w <= 0 || box.h <= 0) return values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const areas = values.map((v) => (v / total) * box.w * box.h);
  const out: Rect[] = [];
  let { x, y, w, h } = box;
  let i = 0;
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return Math.max((side ** 2 * Math.max(...row)) / sum ** 2, sum ** 2 / (side ** 2 * Math.min(...row)));
  };
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]];
    while (i + row.length < areas.length && worst([...row, areas[i + row.length]], side) <= worst(row, side)) {
      row.push(areas[i + row.length]);
    }
    const thickness = row.reduce((a, b) => a + b, 0) / side;
    let offset = 0;
    for (const area of row) {
      const length = area / thickness;
      out.push(w >= h ? { x, y: y + offset, w: thickness, h: length } : { x: x + offset, y, w: length, h: thickness });
      offset += length;
    }
    if (w >= h) {
      x += thickness;
      w -= thickness;
    } else {
      y += thickness;
      h -= thickness;
    }
    i += row.length;
  }
  return out;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

// Packs circles with areas proportional to `values` around the middle of the
// box, largest first, each at the free spot nearest the centre. Deterministic
// and free of overlaps: the previous random physics layout reshuffled every
// bubble on each price update, and piled them up on a narrow screen.
// `groupOf` biases members of a group to one side, so they end up together.
export function packCircles(values: number[], groupOf: number[], groupCount: number, width: number, height: number): Circle[] {
  if (values.length === 0 || width <= 0 || height <= 0) return [];
  const GAP = 3;
  const aspect = height / width;
  const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a]);
  const placed: (Circle & { i: number })[] = [];
  const radius = (i: number) => Math.sqrt(values[i]);
  const gap = (Math.sqrt(values.reduce((a, b) => a + b, 0)) / Math.min(width, height)) * GAP;
  // Distance to the group's anchor, in a space squashed to the box's shape.
  const spread = Math.sqrt(values.reduce((a, b) => a + b, 0)) * 0.55;
  const cost = (x: number, y: number, i: number) => {
    const angle = (groupOf[i] / Math.max(1, groupCount)) * Math.PI * 2 - Math.PI / 2;
    const ax = groupCount > 1 ? (Math.cos(angle) * spread) / Math.sqrt(aspect) : 0;
    const ay = groupCount > 1 ? Math.sin(angle) * spread * Math.sqrt(aspect) : 0;
    const near = (dx: number, dy: number) => dx * dx * aspect + (dy * dy) / aspect;
    return near(x - ax, y - ay) * 0.35 + near(x, y);
  };

  for (const i of order) {
    const r = radius(i);
    if (placed.length === 0) {
      placed.push({ i, x: 0, y: 0, r });
      continue;
    }
    let best: { x: number; y: number; cost: number } | null = null;
    const consider = (x: number, y: number) => {
      const c = cost(x, y, i);
      if (best && c >= best.cost) return;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + gap - 1e-6)) best = { x, y, cost: c };
    };
    for (const p of placed) {
      const d = p.r + r + gap;
      for (let k = 0; k < 48; k++) consider(p.x + Math.cos((k / 48) * Math.PI * 2) * d, p.y + Math.sin((k / 48) * Math.PI * 2) * d);
    }
    placed.push({ i, r, ...(best ?? { x: 0, y: 0 }) });
  }

  // Scale the whole cluster to fill the box.
  const minX = Math.min(...placed.map((p) => p.x - p.r));
  const maxX = Math.max(...placed.map((p) => p.x + p.r));
  const minY = Math.min(...placed.map((p) => p.y - p.r));
  const maxY = Math.max(...placed.map((p) => p.y + p.r));
  const scale = Math.min(width / (maxX - minX), height / (maxY - minY), Math.min(width, height) * 0.3 / Math.max(...placed.map((p) => p.r)));
  const out: Circle[] = [];
  for (const p of placed) {
    out[p.i] = {
      x: width / 2 + (p.x - (minX + maxX) / 2) * scale,
      y: height / 2 + (p.y - (minY + maxY) / 2) * scale,
      r: p.r * scale,
    };
  }
  return out;
}
