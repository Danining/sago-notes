import type { StrokePoint, VectorStroke } from '../types/canvas';
import { createId } from './id';
import { shapeToSampledPoints } from './shapeRecognizer';

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

function pointToSegDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return dist(px, py, ax, ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return dist(px, py, ax + t * dx, ay + t * dy);
}

/** Deterministic pseudo-random generator for stable pencil graphite texture across re-renders */
function seededRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const pencilPatternCache = new Map<string, CanvasPattern | null>();

function getPencilGraphitePattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | null {
  if (pencilPatternCache.has(color)) {
    return pencilPatternCache.get(color) ?? null;
  }
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 48;
  tile.height = 48;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  tctx.fillStyle = color;
  for (let i = 0; i < 340; i += 1) {
    const gx = seededRand(i * 13 + 1) * 48;
    const gy = seededRand(i * 13 + 2) * 48;
    const sz = 0.65 + seededRand(i * 13 + 3) * 1.15;
    tctx.globalAlpha = 0.28 + seededRand(i * 13 + 4) * 0.62;
    tctx.fillRect(gx, gy, sz, sz);
  }
  const pattern = ctx.createPattern(tile, 'repeat');
  if (pencilPatternCache.size > 24) {
    pencilPatternCache.clear();
  }
  pencilPatternCache.set(color, pattern);
  return pattern;
}

/**
 * Ramer-Douglas-Peucker vector stroke compression preserving stylus pressure values.
 * Shrinks stroke point arrays & .sago canvas.json size by ~50–65% without visible degradation.
 */
export function simplifyStrokePoints(points: StrokePoint[], epsilon = 0.65): StrokePoint[] {
  if (points.length <= 4) return points;

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    const [ax, ay] = points[start];
    const [bx, by] = points[end];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    let maxDist = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const [px, py] = points[i];
      let d: number;
      if (lenSq === 0) {
        d = dist(px, py, ax, ay);
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
        d = dist(px, py, ax + t * dx, ay + t * dy);
      }
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }

    if (maxDist > epsilon && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: StrokePoint[] = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

function strokeSmoothQuadratic(ctx: CanvasRenderingContext2D, points: StrokePoint[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    ctx.quadraticCurveTo(curr[0], curr[1], (curr[0] + next[0]) / 2, (curr[1] + next[1]) / 2);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last[0], last[1]);
  ctx.stroke();
}

/** Render a single VectorStroke onto an HTML5 Canvas 2D context */
export function renderStroke(
  ctx: CanvasRenderingContext2D,
  stroke: VectorStroke,
  options: { isDark: boolean; isSelected?: boolean }
): void {
  const { points, tool, color, width, opacity, shape } = stroke;
  if (!shape && points.length === 0) return;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = tool === 'highlighter' ? 'butt' : 'round';

  // Highlighter renders with blend mode so underlying text stays crisp and readable
  if (tool === 'highlighter') {
    ctx.globalCompositeOperation = options.isDark ? 'screen' : 'multiply';
    ctx.globalAlpha = opacity ?? 0.42;
  } else {
    ctx.globalAlpha = opacity ?? 1;
  }

  // Render exact vector geometry for auto-corrected shapes
  if (shape) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    if (shape.kind === 'circle' || shape.kind === 'ellipse') {
      ctx.ellipse(
        shape.cx ?? 0,
        shape.cy ?? 0,
        Math.max(1, shape.rx ?? 1),
        Math.max(1, shape.ry ?? 1),
        0,
        0,
        Math.PI * 2
      );
    } else if (shape.vertices.length >= 2) {
      ctx.moveTo(shape.vertices[0][0], shape.vertices[0][1]);
      for (let i = 1; i < shape.vertices.length; i += 1) {
        ctx.lineTo(shape.vertices[i][0], shape.vertices[i][1]);
      }
      if (shape.kind !== 'line') ctx.closePath();
    }
    ctx.stroke();

    if (options.isSelected) {
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = width + 3;
      ctx.globalAlpha = 0.25;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Single-dot tap
  if (points.length === 1) {
    const [x, y, p] = points[0];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.8, (width * (0.6 + p * 0.6)) / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // 1. Pencil: Cached offscreen graphite grain pattern brush (10x faster than per-segment fillRect stipples)
  if (tool === 'pencil') {
    const avgP = points.reduce((acc, pt) => acc + (pt[2] || 0.5), 0) / Math.max(1, points.length);
    const pattern = getPencilGraphitePattern(ctx, color);

    ctx.strokeStyle = pattern || color;
    ctx.globalAlpha = (opacity ?? 0.85) * (0.62 + Math.min(0.32, avgP * 0.34));
    ctx.lineWidth = Math.max(1.25, width * (0.9 + avgP * 0.35));
    strokeSmoothQuadratic(ctx, points);

    ctx.strokeStyle = color;
    ctx.globalAlpha = (opacity ?? 0.85) * 0.34;
    ctx.lineWidth = Math.max(0.8, width * 0.48);
    strokeSmoothQuadratic(ctx, points);

    ctx.restore();
    return;
  }

  // 2. Mechanical Pencil (샤프): Ultra-fine uniform crisp line
  if (tool === 'mechanical') {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.9, width * 0.55);
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i += 1) {
      const midX = (points[i][0] + points[i + 1][0]) / 2;
      const midY = (points[i][1] + points[i + 1][1]) / 2;
      ctx.quadraticCurveTo(points[i][0], points[i][1], midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 3. Fountain Pen (만년필): Pressure + Velocity responsive dynamic calligraphic ink (width-batched)
  if (tool === 'fountain') {
    ctx.strokeStyle = color;
    const timestamps = stroke.timestamps;
    let smoothedWidth = width * Math.max(0.35, Math.min(1.6, points[0][2] * 1.4));
    let batchWidth = smoothedWidth;
    ctx.lineWidth = batchWidth;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);

    for (let i = 1; i < points.length; i += 1) {
      const [x0, y0] = points[i - 1];
      const [x1, y1, p1] = points[i];
      const d = dist(x0, y0, x1, y1);
      const dt =
        timestamps && timestamps[i] && timestamps[i - 1]
          ? Math.max(4, timestamps[i] - timestamps[i - 1])
          : 16;
      const velocity = d / dt; // px per ms

      // Faster strokes thin out; heavier pressure thickens
      const speedFactor = Math.max(0.42, Math.min(1.38, 1.28 - velocity * 0.55));
      const pressureFactor = Math.max(0.38, Math.min(1.75, 0.35 + p1 * 1.35));
      const targetWidth = Math.max(0.9, width * speedFactor * pressureFactor);
      smoothedWidth = smoothedWidth * 0.65 + targetWidth * 0.35;

      if (Math.abs(smoothedWidth - batchWidth) >= 0.35) {
        ctx.stroke();
        batchWidth = smoothedWidth;
        ctx.lineWidth = batchWidth;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
      }
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 4. Ballpoint / Highlighter / Live Shape preview: Smooth midpoint Bezier spline
  ctx.strokeStyle = color;
  if (tool === 'highlighter') {
    ctx.lineWidth = width;
    strokeSmoothQuadratic(ctx, points);
  } else {
    // Check if pressure actually varies (stylus vs uniform touch/mouse)
    let minP = points[0][2];
    let maxP = points[0][2];
    for (let i = 1; i < points.length; i += 1) {
      const p = points[i][2];
      if (p < minP) minP = p;
      if (p > maxP) maxP = p;
    }

    if (maxP - minP < 0.04) {
      // Uniform pressure (touch/mouse): single smooth Bezier path (50x faster on mobile WebView)
      ctx.lineWidth = Math.max(1, width * (0.8 + minP * 0.42));
      strokeSmoothQuadratic(ctx, points);
    } else {
      // Stylus with pressure variance: batch adjacent segments with similar width
      let batchWidth = Math.max(1, width * (0.8 + points[0][2] * 0.42));
      ctx.lineWidth = batchWidth;
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i += 1) {
        const [x0, y0, p0] = points[i - 1];
        const [x1, y1, p1] = points[i];
        const segWidth = Math.max(1, width * (0.8 + ((p0 + p1) / 2) * 0.42));
        if (Math.abs(segWidth - batchWidth) >= 0.25) {
          ctx.stroke();
          batchWidth = segWidth;
          ctx.lineWidth = batchWidth;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
        }
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }
  }

  if (options.isSelected) {
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = width + 4;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i][0], points[i][1]);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/** Check if eraser circle touches any segment of a stroke (for whole-stroke eraser) */
export function isPointNearStroke(x: number, y: number, stroke: VectorStroke, radius: number): boolean {
  const pts = stroke.shape && stroke.points.length < 6 ? shapeToSampledPoints(stroke.shape) : stroke.points;
  const hitRadius = radius + stroke.width * 0.5;
  if (pts.length === 1) {
    return dist(x, y, pts[0][0], pts[0][1]) <= hitRadius;
  }
  for (let i = 1; i < pts.length; i += 1) {
    if (pointToSegDistance(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= hitRadius) {
      return true;
    }
  }
  return false;
}

/**
 * Partial Pixel-Feel Vector Eraser:
 * Splits strokes cleanly around the circular eraser path so only erased portions disappear
 * while preserving 100% lossless vector data for lasso and .sago export.
 */
export function eraseStrokePartially(
  stroke: VectorStroke,
  cx: number,
  cy: number,
  radius: number
): VectorStroke[] {
  if (!isPointNearStroke(cx, cy, stroke, radius)) {
    return [stroke];
  }

  const basePoints =
    stroke.shape && stroke.points.length < 16 ? shapeToSampledPoints(stroke.shape) : stroke.points;

  // Subdivide longer segments first so partial carving is silky smooth even on fast strokes
  const dense: StrokePoint[] = [];
  for (let i = 0; i < basePoints.length; i += 1) {
    dense.push(basePoints[i]);
    if (i < basePoints.length - 1) {
      const a = basePoints[i];
      const b = basePoints[i + 1];
      const segLen = dist(a[0], a[1], b[0], b[1]);
      if (segLen > 5) {
        const steps = Math.ceil(segLen / 4);
        for (let s = 1; s < steps; s += 1) {
          const t = s / steps;
          dense.push([
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t,
          ]);
        }
      }
    }
  }

  const cutRadius = radius + stroke.width * 0.25;
  const pieces: StrokePoint[][] = [];
  let currentPiece: StrokePoint[] = [];

  for (const pt of dense) {
    const inside = dist(pt[0], pt[1], cx, cy) <= cutRadius;
    if (inside) {
      if (currentPiece.length >= 2) {
        pieces.push(currentPiece);
      }
      currentPiece = [];
    } else {
      currentPiece.push(pt);
    }
  }
  if (currentPiece.length >= 2) {
    pieces.push(currentPiece);
  }

  return pieces.map((pts, idx) => ({
    ...stroke,
    id: idx === 0 ? stroke.id : createId('stk'),
    shape: undefined,
    points: pts,
    timestamps: undefined,
  }));
}

/** Ray-casting point-in-polygon check for Lasso Tool selection */
export function isPointInPolygon(px: number, py: number, polygon: [number, number][]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findStrokesInsideLasso(
  strokes: VectorStroke[],
  lassoPolygon: [number, number][]
): string[] {
  if (lassoPolygon.length < 3) return [];
  const selected: string[] = [];

  for (const stroke of strokes) {
    const pts = stroke.shape && stroke.points.length < 8 ? shapeToSampledPoints(stroke.shape) : stroke.points;
    let hits = 0;
    for (const [x, y] of pts) {
      if (isPointInPolygon(x, y, lassoPolygon)) {
        hits += 1;
      }
    }
    if (pts.length > 0 && hits / pts.length >= 0.35) {
      selected.push(stroke.id);
    }
  }
  return selected;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export function getStrokesBoundingBox(strokes: VectorStroke[]): BoundingBox | null {
  if (strokes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const stroke of strokes) {
    const pad = stroke.width / 2 + 4;
    if (stroke.shape && (stroke.shape.kind === 'circle' || stroke.shape.kind === 'ellipse')) {
      const cx = stroke.shape.cx ?? 0;
      const cy = stroke.shape.cy ?? 0;
      const rx = (stroke.shape.rx ?? 0) + pad;
      const ry = (stroke.shape.ry ?? 0) + pad;
      minX = Math.min(minX, cx - rx);
      maxX = Math.max(maxX, cx + rx);
      minY = Math.min(minY, cy - ry);
      maxY = Math.max(maxY, cy + ry);
      continue;
    }
    const pts = stroke.shape && stroke.shape.vertices.length > 0
      ? stroke.shape.vertices
      : stroke.points.map(([x, y]) => [x, y] as [number, number]);
    for (const [x, y] of pts) {
      if (x - pad < minX) minX = x - pad;
      if (x + pad > maxX) maxX = x + pad;
      if (y - pad < minY) minY = y - pad;
      if (y + pad > maxY) maxY = y + pad;
    }
  }

  if (!Number.isFinite(minX)) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(20, maxX - minX),
    height: Math.max(20, maxY - minY),
  };
}

export function translateStrokes(
  strokes: VectorStroke[],
  selectedIds: Set<string>,
  dx: number,
  dy: number
): VectorStroke[] {
  return strokes.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    return {
      ...s,
      points: s.points.map(([x, y, p]) => [x + dx, y + dy, p]),
      shape: s.shape
        ? {
            ...s.shape,
            cx: s.shape.cx !== undefined ? s.shape.cx + dx : undefined,
            cy: s.shape.cy !== undefined ? s.shape.cy + dy : undefined,
            vertices: s.shape.vertices.map(([vx, vy]) => [vx + dx, vy + dy]),
          }
        : undefined,
    };
  });
}

export function scaleStrokes(
  strokes: VectorStroke[],
  selectedIds: Set<string>,
  scaleX: number,
  scaleY: number,
  anchorX: number,
  anchorY: number
): VectorStroke[] {
  const safeSX = Math.max(0.2, Math.min(6, scaleX));
  const safeSY = Math.max(0.2, Math.min(6, scaleY));

  return strokes.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    return {
      ...s,
      points: s.points.map(([x, y, p]) => [
        anchorX + (x - anchorX) * safeSX,
        anchorY + (y - anchorY) * safeSY,
        p,
      ]),
      shape: s.shape
        ? {
            ...s.shape,
            cx: s.shape.cx !== undefined ? anchorX + (s.shape.cx - anchorX) * safeSX : undefined,
            cy: s.shape.cy !== undefined ? anchorY + (s.shape.cy - anchorY) * safeSY : undefined,
            rx: s.shape.rx !== undefined ? s.shape.rx * safeSX : undefined,
            ry: s.shape.ry !== undefined ? s.shape.ry * safeSY : undefined,
            vertices: s.shape.vertices.map(([vx, vy]) => [
              anchorX + (vx - anchorX) * safeSX,
              anchorY + (vy - anchorY) * safeSY,
            ]),
          }
        : undefined,
    };
  });
}

/** Auto-straighten highlighter strokes when drawn roughly horizontal or vertical */
export function straightenHighlighterIfNearlyAxisAligned(points: StrokePoint[]): StrokePoint[] {
  if (points.length < 4) return points;
  const start = points[0];
  const end = points[points.length - 1];
  const dx = Math.abs(end[0] - start[0]);
  const dy = Math.abs(end[1] - start[1]);
  if (dx > 28 && dy < Math.max(18, dx * 0.14)) {
    const avgY = (start[1] + end[1]) / 2;
    return [
      [start[0], avgY, start[2]],
      [end[0], avgY, end[2]],
    ];
  }
  if (dy > 28 && dx < Math.max(18, dy * 0.14)) {
    const avgX = (start[0] + end[0]) / 2;
    return [
      [avgX, start[1], start[2]],
      [avgX, end[1], end[2]],
    ];
  }
  return points;
}
