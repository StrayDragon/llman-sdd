/**
 * Production Obstacle-Aware Edge Router, Edge-to-Edge Mutex, Label Repulsion, and Manual Bend
 * Override (Studio Web Design Axioms 3 & 4, studio-web r147).
 * Pure geometric module — zero DOM dependencies, fully unit-testable.
 */
import type { EdgeBendOffset } from '@llman-sdd/core/studio';

export type EdgePreset = 'bezier' | 'smoothstep' | 'straight';

export interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type Point2D = [number, number];
export type Segment2D = [Point2D, Point2D];

export interface EndpointBoxes {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  hwA: number;
  hhA: number;
  hwB: number;
  hhB: number;
}

export interface EdgeGeomResult {
  d: string;
  lx: number;
  ly: number;
  samplePts: Point2D[];
  /** True when the path left the preset geometry to dodge a node/edge obstacle. */
  detoured?: boolean;
}

/** Exact Liang-Barsky line segment vs axis-aligned bounding box intersection. */
export function segIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: RectBox,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - r.x1],
    [dx, r.x2 - x1],
    [-dy, y1 - r.y1],
    [dy, r.y2 - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-6) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

export function sampleCubicBezier(
  p0: Point2D,
  c1: Point2D,
  c2: Point2D,
  p3: Point2D,
  steps = 20,
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    pts.push([
      a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0],
      a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1],
    ]);
  }
  return pts;
}

/** Match @xyflow/system getControlWithCurvature so hit-tests use the drawn cubic, not a midpoint quadratic. */
export function cubicHandleControls(
  sx: number,
  sy: number,
  sourcePos: string,
  tx: number,
  ty: number,
  targetPos: string,
  curvature = 0.28,
): { c1: Point2D; c2: Point2D } {
  const offset = (distance: number): number => {
    if (distance >= 0) return 0.5 * distance;
    return curvature * 25 * Math.sqrt(-distance);
  };
  const control = (pos: string, x1: number, y1: number, x2: number, y2: number): Point2D => {
    if (pos === 'left') return [x1 - offset(x1 - x2), y1];
    if (pos === 'right') return [x1 + offset(x2 - x1), y1];
    if (pos === 'top') return [x1, y1 - offset(y1 - y2)];
    return [x1, y1 + offset(y2 - y1)];
  };
  return {
    c1: control(sourcePos, sx, sy, tx, ty),
    c2: control(targetPos, tx, ty, sx, sy),
  };
}

export function officialPathHitSamples(input: {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  sourcePos: string;
  targetPos: string;
  preset: EdgePreset;
}): Point2D[] {
  const { sx, sy, tx, ty, sourcePos, targetPos, preset } = input;
  const chord: Point2D[] = [
    [sx, sy],
    [tx, ty],
  ];
  if (preset === 'straight') return chord;
  if (preset === 'smoothstep') {
    const horiz = Math.abs(tx - sx) >= Math.abs(ty - sy);
    if (horiz) {
      const mx = (sx + tx) / 2;
      return [
        [sx, sy],
        [mx, sy],
        [mx, ty],
        [tx, ty],
      ];
    }
    const my = (sy + ty) / 2;
    return [
      [sx, sy],
      [sx, my],
      [tx, my],
      [tx, ty],
    ];
  }
  const { c1, c2 } = cubicHandleControls(sx, sy, sourcePos, tx, ty, targetPos);
  // Hit-test the drawn cubic only; appending the straight chord made near-clear edges detour.
  return sampleCubicBezier([sx, sy], c1, c2, [tx, ty]);
}

export function countPolyObstacleHits(
  pts: readonly Point2D[],
  obstacles: readonly RectBox[],
): number {
  let hits = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    for (const r of obstacles) {
      if (segIntersectsRect(p1[0], p1[1], p2[0], p2[1], r)) hits += 1;
    }
  }
  return hits;
}

export function segsCross(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const ccw = (p1: Point2D, p2: Point2D, p3: Point2D): number =>
    (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
  const d1 = ccw(a, b, c);
  const d2 = ccw(a, b, d);
  const d3 = ccw(c, d, a);
  const d4 = ccw(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (Math.abs(d1) < 1e-2 && Math.abs(d2) < 1e-2) {
    const ox =
      Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) -
      Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0]));
    const oy =
      Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])) -
      Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1]));
    if (ox > 8 || oy > 8) return true;
  }
  return false;
}

export function countEdgeCrossings(
  pts: readonly Point2D[],
  placedSegments: readonly Segment2D[],
): number {
  if (placedSegments.length === 0) return 0;
  let cross = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    for (const seg of placedSegments) {
      if (
        Math.hypot(p1[0] - seg[0][0], p1[1] - seg[0][1]) < 14 ||
        Math.hypot(p2[0] - seg[1][0], p2[1] - seg[1][1]) < 14
      ) {
        continue;
      }
      if (segsCross(p1, p2, seg[0], seg[1])) cross += 1;
    }
  }
  return cross;
}

export function rectsOverlap(a: RectBox, b: RectBox, pad = 4): boolean {
  return a.x1 - pad < b.x2 && a.x2 + pad > b.x1 && a.y1 - pad < b.y2 && a.y2 + pad > b.y1;
}

export function resolveLabelPosition(
  lx: number,
  ly: number,
  width: number,
  height: number,
  placedLabels: RectBox[],
  obstacles: readonly RectBox[],
): { lx: number; ly: number } {
  const offsets: Point2D[] = [[0, 0]];
  // Ring search wide enough to clear a full spec card (254x158) in either axis.
  const step = 24;
  for (let ring = 1; ring <= 10; ring += 1) {
    const d = ring * step;
    offsets.push([0, -d], [0, d], [-d, 0], [d, 0]);
    for (let inner = 1; inner < ring; inner += 1) {
      const dx = inner * step;
      offsets.push([-dx, -d], [dx, -d], [-dx, d], [dx, d]);
    }
  }
  let best = { lx, ly, score: Number.POSITIVE_INFINITY };
  for (const [ox, oy] of offsets) {
    const cx = lx + ox;
    const cy = ly + oy;
    const box: RectBox = {
      x1: cx - width / 2,
      y1: cy - height / 2,
      x2: cx + width / 2,
      y2: cy + height / 2,
    };
    let hits = 0;
    for (const pl of placedLabels) if (rectsOverlap(box, pl, 5)) hits += 10;
    for (const ob of obstacles) if (rectsOverlap(box, ob, 3)) hits += 6;
    const score = hits * 1000 + Math.hypot(ox, oy);
    if (score < best.score) best = { lx: cx, ly: cy, score };
    if (hits === 0) break;
  }
  placedLabels.push({
    x1: best.lx - width / 2,
    y1: best.ly - height / 2,
    x2: best.lx + width / 2,
    y2: best.ly + height / 2,
  });
  return { lx: Math.round(best.lx), ly: Math.round(best.ly) };
}

function polyLength(pts: readonly Point2D[]): number {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    len += Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
  }
  return len;
}

function buildRoundedOrthPath(rawPts: readonly Point2D[], radius = 14): EdgeGeomResult {
  const pts: Point2D[] = [rawPts[0]!];
  for (let i = 1; i < rawPts.length; i += 1) {
    const prev = pts[pts.length - 1]!;
    if (Math.hypot(rawPts[i]![0] - prev[0], rawPts[i]![1] - prev[1]) > 1.5) pts.push(rawPts[i]!);
  }
  if (pts.length < 2) {
    return { d: `M ${pts[0]![0]} ${pts[0]![1]}`, lx: pts[0]![0], ly: pts[0]![1], samplePts: pts };
  }
  if (pts.length === 2) {
    return {
      d: `M ${Math.round(pts[0]![0])} ${Math.round(pts[0]![1])} L ${Math.round(pts[1]![0])} ${Math.round(pts[1]![1])}`,
      lx: Math.round((pts[0]![0] + pts[1]![0]) / 2),
      ly: Math.round((pts[0]![1] + pts[1]![1]) / 2),
      samplePts: pts,
    };
  }
  let d = `M ${Math.round(pts[0]![0])} ${Math.round(pts[0]![1])}`;
  let bestLen = -1;
  let lx = (pts[0]![0] + pts[pts.length - 1]![0]) / 2;
  let ly = (pts[0]![1] + pts[pts.length - 1]![1]) / 2;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const sl = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
    if (sl > bestLen) {
      bestLen = sl;
      lx = (pts[i]![0] + pts[i + 1]![0]) / 2;
      ly = (pts[i]![1] + pts[i + 1]![1]) / 2;
    }
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const pPrev = pts[i - 1]!;
    const pCur = pts[i]!;
    const pNext = pts[i + 1]!;
    const v1x = pCur[0] - pPrev[0];
    const v1y = pCur[1] - pPrev[1];
    const l1 = Math.hypot(v1x, v1y) || 1;
    const v2x = pNext[0] - pCur[0];
    const v2y = pNext[1] - pCur[1];
    const l2 = Math.hypot(v2x, v2y) || 1;
    const r = Math.min(radius, l1 * 0.45, l2 * 0.45);
    const ax = pCur[0] - (v1x / l1) * r;
    const ay = pCur[1] - (v1y / l1) * r;
    const bx = pCur[0] + (v2x / l2) * r;
    const by = pCur[1] + (v2y / l2) * r;
    d += ` L ${Math.round(ax)} ${Math.round(ay)} Q ${Math.round(pCur[0])} ${Math.round(pCur[1])} ${Math.round(bx)} ${Math.round(by)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${Math.round(last[0])} ${Math.round(last[1])}`;
  return { d, lx: Math.round(lx), ly: Math.round(ly), samplePts: pts };
}

export function routeObstacleAwareEdge(input: {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  preset: EdgePreset;
  bendX?: number;
  bendY?: number;
  obstacles?: readonly RectBox[];
  endpoints?: EndpointBoxes;
  placedSegments?: readonly Segment2D[];
  manualOffset?: EdgeBendOffset;
  /** Extra samples (e.g. official cubic) used instead of the router quadratic for hit tests. */
  hitSamples?: readonly Point2D[];
  sourcePos?: string;
  targetPos?: string;
}): EdgeGeomResult {
  const {
    sx,
    sy,
    tx,
    ty,
    preset,
    bendX = 0,
    bendY = 0,
    obstacles = [],
    endpoints,
    placedSegments = [],
    manualOffset,
    hitSamples,
    sourcePos = 'right',
    targetPos = 'left',
  } = input;

  // User manual drag override takes precedence
  if (manualOffset && (Math.abs(manualOffset.dx) > 1 || Math.abs(manualOffset.dy) > 1)) {
    const cx = (sx + tx) / 2 + bendX + manualOffset.dx * 2;
    const cy = (sy + ty) / 2 + bendY + manualOffset.dy * 2;
    const sp: Point2D[] = [];
    for (let i = 0; i <= 12; i += 1) {
      const t = i / 12;
      const mt = 1 - t;
      sp.push([
        mt * mt * sx + 2 * mt * t * cx + t * t * tx,
        mt * mt * sy + 2 * mt * t * cy + t * t * ty,
      ]);
    }
    return {
      d: `M ${Math.round(sx)} ${Math.round(sy)} Q ${Math.round(cx)} ${Math.round(cy)} ${Math.round(tx)} ${Math.round(ty)}`,
      lx: Math.round((sx + 2 * cx + tx) / 4),
      ly: Math.round((sy + 2 * cy + ty) / 4),
      samplePts: sp,
    };
  }

  const baseGeom = ((): EdgeGeomResult => {
    if (preset === 'straight') {
      return {
        d: `M ${Math.round(sx)} ${Math.round(sy)} L ${Math.round(tx)} ${Math.round(ty)}`,
        lx: Math.round((sx + tx) / 2),
        ly: Math.round((sy + ty) / 2),
        samplePts: [
          [sx, sy],
          [tx, ty],
        ],
      };
    }
    if (preset === 'smoothstep') {
      const horiz = Math.abs(tx - sx) >= Math.abs(ty - sy);
      if (horiz) {
        const mx = (sx + tx) / 2 + bendX * 0.35;
        return buildRoundedOrthPath([
          [sx, sy],
          [mx, sy],
          [mx, ty],
          [tx, ty],
        ]);
      }
      const my = (sy + ty) / 2 + bendY * 0.35;
      return buildRoundedOrthPath([
        [sx, sy],
        [sx, my],
        [tx, my],
        [tx, ty],
      ]);
    }
    const cx = (sx + tx) / 2 + bendX;
    const cy = (sy + ty) / 2 + bendY;
    const sp: Point2D[] = [];
    for (let i = 0; i <= 12; i += 1) {
      const t = i / 12;
      const mt = 1 - t;
      sp.push([
        mt * mt * sx + 2 * mt * t * cx + t * t * tx,
        mt * mt * sy + 2 * mt * t * cy + t * t * ty,
      ]);
    }
    return {
      d: `M ${Math.round(sx)} ${Math.round(sy)} Q ${Math.round(cx)} ${Math.round(cy)} ${Math.round(tx)} ${Math.round(ty)}`,
      lx: Math.round((sx + 2 * cx + tx) / 4),
      ly: Math.round((sy + 2 * cy + ty) / 4),
      samplePts: sp,
    };
  })();

  const ax = endpoints ? endpoints.ax : sx;
  const ay = endpoints ? endpoints.ay : sy;
  const bx = endpoints ? endpoints.bx : tx;
  const by = endpoints ? endpoints.by : ty;
  const hwA = endpoints ? endpoints.hwA : 0;
  const hhA = endpoints ? endpoints.hhA : 0;
  const hwB = endpoints ? endpoints.hwB : 0;
  const hhB = endpoints ? endpoints.hhB : 0;
  // Endpoint cards inset by 6px: the port anchor itself sits on the border and must not
  // count as a hit, but a reverse edge slicing through its own cards must.
  const endpointInserts: RectBox[] =
    endpoints && hwA > 0 && hwB > 0
      ? [
          { x1: ax - hwA + 6, y1: ay - hhA + 6, x2: ax + hwA - 6, y2: ay + hhA - 6 },
          { x1: bx - hwB + 6, y1: by - hhB + 6, x2: bx + hwB - 6, y2: by + hhB - 6 },
        ]
      : [];
  if (obstacles.length === 0 && endpointInserts.length === 0) {
    return { ...baseGeom, detoured: false };
  }
  const probe = hitSamples && hitSamples.length > 1 ? hitSamples : baseGeom.samplePts;
  const baseHits =
    countPolyObstacleHits(probe, obstacles) + countPolyObstacleHits(probe, endpointInserts);
  const baseCross = countEdgeCrossings(probe, placedSegments);
  if (baseHits === 0 && baseCross === 0) return { ...baseGeom, detoured: false };

  // Curved avoidance: bend the drawn cubic away from the chord before falling back to
  // orthogonal corridors, so idle edges stay smooth (demo-style) instead of staircasing.
  // Endpoint cards are inset 6px so the port anchor itself is not counted as a hit; this
  // also keeps reverse edges from slicing through their own source/target cards.
  if (preset === 'bezier') {
    const dx = tx - sx;
    const dy = ty - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const { c1, c2 } = cubicHandleControls(sx, sy, sourcePos, tx, ty, targetPos);
    const bendObstacles = [...obstacles, ...endpointInserts];
    // Keep bends gentle; huge arcs read worse than the orthogonal corridor fallback.
    for (const mag of [26, 52, 78]) {
      for (const sign of [1, -1]) {
        const bx2 = (-dy / dist) * mag * sign;
        const by2 = (dx / dist) * mag * sign;
        const sp = sampleCubicBezier(
          [sx, sy],
          [c1[0] + bx2, c1[1] + by2],
          [c2[0] + bx2, c2[1] + by2],
          [tx, ty],
        );
        if (
          countPolyObstacleHits(sp, bendObstacles) === 0 &&
          countEdgeCrossings(sp, placedSegments) === 0
        ) {
          return {
            d: `M ${Math.round(sx)} ${Math.round(sy)} C ${Math.round(c1[0] + bx2)} ${Math.round(c1[1] + by2)} ${Math.round(c2[0] + bx2)} ${Math.round(c2[1] + by2)} ${Math.round(tx)} ${Math.round(ty)}`,
            lx: Math.round((sx + 3 * (c1[0] + bx2) + 3 * (c2[0] + bx2) + tx) / 8),
            ly: Math.round((sy + 3 * (c1[1] + by2) + 3 * (c2[1] + by2) + ty) / 8),
            samplePts: sp,
            detoured: true,
          };
        }
      }
    }
  }
  const pad = 26;

  const gMinX = Math.min(ax - hwA, bx - hwB, ...obstacles.map((o) => o.x1)) - pad;
  const gMaxX = Math.max(ax + hwA, bx + hwB, ...obstacles.map((o) => o.x2)) + pad;
  const gMinY = Math.min(ay - hhA, by - hhB, ...obstacles.map((o) => o.y1)) - pad;
  const gMaxY = Math.max(ay + hhA, by + hhB, ...obstacles.map((o) => o.y2)) + pad;

  const xs = [
    ...new Set([
      gMinX,
      gMaxX,
      (ax + bx) / 2,
      ...obstacles.flatMap((o) => [o.x1 - pad, o.x2 + pad]),
    ]),
  ];
  const ys = [
    ...new Set([
      gMinY,
      gMaxY,
      (ay + by) / 2,
      ...obstacles.flatMap((o) => [o.y1 - pad, o.y2 + pad]),
    ]),
  ];
  const sortedX = [...obstacles].sort((u, v) => u.x1 - v.x1);
  for (let i = 0; i < sortedX.length - 1; i += 1) {
    if (sortedX[i + 1]!.x1 - sortedX[i]!.x2 > 14)
      xs.push((sortedX[i]!.x2 + sortedX[i + 1]!.x1) / 2);
  }
  const sortedY = [...obstacles].sort((u, v) => u.y1 - v.y1);
  for (let i = 0; i < sortedY.length - 1; i += 1) {
    if (sortedY[i + 1]!.y1 - sortedY[i]!.y2 > 14)
      ys.push((sortedY[i]!.y2 + sortedY[i + 1]!.y1) / 2);
  }

  const candidates: Array<{ pts: Point2D[]; isBase?: boolean }> = [];
  if (baseHits === 0) candidates.push({ pts: baseGeom.samplePts, isBase: true });
  for (const lx of xs) {
    const sSide = lx < ax ? ax - hwA : ax + hwA;
    const tSide = lx < bx ? bx - hwB - 6 : bx + hwB + 6;
    candidates.push({
      pts: [
        [sSide, ay],
        [lx, ay],
        [lx, by],
        [tSide, by],
      ],
    });
  }
  for (const ly of ys) {
    const sSide = ly < ay ? ay - hhA : ay + hhA;
    const tSide = ly < by ? by - hhB - 6 : by + hhB + 6;
    candidates.push({
      pts: [
        [ax, sSide],
        [ax, ly],
        [bx, ly],
        [bx, tSide],
      ],
    });
  }
  const nearYA = [ay - hhA - pad, ay + hhA + pad];
  const nearYB = [by - hhB - pad, by + hhB + pad];
  for (const ya of nearYA) {
    const saY = ya < ay ? ay - hhA : ay + hhA;
    for (const yb of nearYB) {
      const tbY = yb < by ? by - hhB - 6 : by + hhB + 6;
      for (const lx of xs) {
        candidates.push({
          pts: [
            [ax, saY],
            [ax, ya],
            [lx, ya],
            [lx, yb],
            [bx, yb],
            [bx, tbY],
          ],
        });
      }
    }
  }

  let best: { pts: Point2D[]; isBase?: boolean } | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const cand of candidates) {
    const hits = countPolyObstacleHits(cand.pts, obstacles);
    const crosses = countEdgeCrossings(cand.pts, placedSegments);
    const score = hits * 1_000_000 + crosses * 12_000 + polyLength(cand.pts) + cand.pts.length * 18;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  if (!best || best.isBase) return { ...baseGeom, detoured: false };
  return { ...buildRoundedOrthPath(best.pts, 14), detoured: true };
}
