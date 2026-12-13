import type { RecognizedShape, StrokePoint } from '../types/canvas';

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

function pointToSegmentDist(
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

/** Ramer-Douglas-Peucker polyline simplification */
function simplifyRDP(pts: [number, number][], epsilon: number): [number, number][] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let maxIdx = 0;
  const start = pts[0];
  const end = pts[pts.length - 1];

  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = pointToSegmentDist(pts[i][0], pts[i][1], start[0], start[1], end[0], end[1]);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyRDP(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyRDP(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

/**
 * Analyze a freehand stroke and recognize clean geometric shapes:
 * Line, Circle / Ellipse, Triangle, or Rectangle.
 */
export function recognizeShape(points: StrokePoint[]): RecognizedShape | null {
  if (points.length < 4) return null;

  let pathLen = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = points[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (i > 0) {
      pathLen += dist(points[i - 1][0], points[i - 1][1], x, y);
    }
  }

  if (pathLen < 24) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const directDist = dist(first[0], first[1], last[0], last[1]);
  const width = maxX - minX;
  const height = maxY - minY;
  const diag = Math.hypot(width, height);

  // 1. Straight Line Check
  if (directDist > 20 && directDist / pathLen > 0.87) {
    let maxDev = 0;
    for (const [x, y] of points) {
      const d = pointToSegmentDist(x, y, first[0], first[1], last[0], last[1]);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev < Math.max(14, directDist * 0.09)) {
      let endX = last[0];
      let endY = last[1];
      const angleDeg = (Math.atan2(endY - first[1], endX - first[0]) * 180) / Math.PI;
      const absAngle = Math.abs(angleDeg);
      // Gently snap nearly horizontal or vertical lines
      if (absAngle < 6 || absAngle > 174) {
        endY = first[1];
      } else if (Math.abs(absAngle - 90) < 6) {
        endX = first[0];
      }
      return {
        kind: 'line',
        vertices: [
          [first[0], first[1]],
          [endX, endY],
        ],
      };
    }
  }

  // 2. Closed Shape Checks (Circle/Ellipse, Triangle, Rectangle)
  const isClosed = directDist < Math.max(44, diag * 0.48) && width > 18 && height > 18;
  if (!isClosed) return null;

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(10, width / 2);
  const ry = Math.max(10, height / 2);

  // Evaluate radial ellipse fit error
  let radialErrSum = 0;
  for (const [x, y] of points) {
    const norm = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
    radialErrSum += Math.abs(norm - 1);
  }
  const avgRadialErr = radialErrSum / points.length;

  // Evaluate corner count with RDP simplification
  const raw2d: [number, number][] = points.map(([x, y]) => [x, y]);
  const closed2d: [number, number][] = [...raw2d, raw2d[0]];
  let simplified = simplifyRDP(closed2d, Math.max(10, pathLen * 0.045));
  if (
    simplified.length > 1 &&
    dist(
      simplified[0][0],
      simplified[0][1],
      simplified[simplified.length - 1][0],
      simplified[simplified.length - 1][1]
    ) < Math.max(18, diag * 0.14)
  ) {
    simplified = simplified.slice(0, -1);
  }

  // Merge consecutive very close vertices
  const vertices: [number, number][] = [];
  for (const pt of simplified) {
    const prev = vertices[vertices.length - 1];
    if (!prev || dist(prev[0], prev[1], pt[0], pt[1]) > Math.max(14, diag * 0.1)) {
      vertices.push(pt);
    }
  }
  if (
    vertices.length > 3 &&
    dist(vertices[0][0], vertices[0][1], vertices[vertices.length - 1][0], vertices[vertices.length - 1][1]) <
      Math.max(18, diag * 0.14)
  ) {
    vertices.pop();
  }

  // Prefer Circle / Ellipse if fit is tight and not clearly a sharp 3-corner triangle
  const ratio = rx / ry;
  if (avgRadialErr < 0.16 && vertices.length !== 3) {
    if (ratio > 0.8 && ratio < 1.25) {
      const r = (rx + ry) / 2;
      return { kind: 'circle', vertices: [], cx, cy, rx: r, ry: r };
    }
    return { kind: 'ellipse', vertices: [], cx, cy, rx, ry };
  }

  // Triangle (3 vertices)
  if (vertices.length === 3) {
    return {
      kind: 'triangle',
      vertices,
    };
  }

  // Rectangle (4 vertices or bounding-box rectangular fit)
  if (vertices.length === 4 || (vertices.length === 5 && avgRadialErr >= 0.14)) {
    const rectVertices: [number, number][] = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY],
    ];
    // Measure fit to axis-aligned rectangle
    let rectErrSum = 0;
    for (const [x, y] of points) {
      const dTop = Math.abs(y - minY);
      const dBottom = Math.abs(y - maxY);
      const dLeft = Math.abs(x - minX);
      const dRight = Math.abs(x - maxX);
      rectErrSum += Math.min(dTop, dBottom, dLeft, dRight);
    }
    const avgRectErr = rectErrSum / points.length;
    if (avgRectErr < Math.max(16, Math.min(width, height) * 0.18)) {
      return { kind: 'rectangle', vertices: rectVertices };
    }
    if (vertices.length === 4) {
      return { kind: 'rectangle', vertices };
    }
  }

  // Fallback loose ellipse if smooth and closed
  if (avgRadialErr < 0.24) {
    if (ratio > 0.8 && ratio < 1.25) {
      const r = (rx + ry) / 2;
      return { kind: 'circle', vertices: [], cx, cy, rx: r, ry: r };
    }
    return { kind: 'ellipse', vertices: [], cx, cy, rx, ry };
  }

  return null;
}

/** Sample clean [x, y, pressure] vector points along a recognized shape for lossless export & partial erasing */
export function shapeToSampledPoints(shape: RecognizedShape, pressure = 0.5): StrokePoint[] {
  const result: StrokePoint[] = [];

  if (shape.kind === 'circle' || shape.kind === 'ellipse') {
    const cx = shape.cx ?? 0;
    const cy = shape.cy ?? 0;
    const rx = shape.rx ?? 30;
    const ry = shape.ry ?? 30;
    const steps = 48;
    for (let i = 0; i <= steps; i += 1) {
      const theta = (i / steps) * Math.PI * 2;
      result.push([cx + Math.cos(theta) * rx, cy + Math.sin(theta) * ry, pressure]);
    }
    return result;
  }

  const verts = shape.vertices;
  if (verts.length < 2) return result;

  const edges =
    shape.kind === 'line'
      ? [[verts[0], verts[1]]]
      : verts.map((v, idx) => [v, verts[(idx + 1) % verts.length]]);

  for (const [a, b] of edges) {
    const segLen = dist(a[0], a[1], b[0], b[1]);
    const steps = Math.max(6, Math.ceil(segLen / 8));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, pressure]);
    }
  }
  return result;
}

export function getShapeKoreanName(kind: RecognizedShape['kind']): string {
  switch (kind) {
    case 'line':
      return '직선';
    case 'circle':
      return '원';
    case 'ellipse':
      return '타원';
    case 'triangle':
      return '삼각형';
    case 'rectangle':
      return '사각형';
  }
}
