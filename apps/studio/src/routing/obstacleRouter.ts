/**
 * Production Obstacle-Aware Edge Router, Edge-to-Edge Mutex, Label Repulsion, and Manual Bend
 * Override (Studio Web Design Axioms 3 & 4, studio-web r147).
 * Pure geometric module — zero DOM dependencies, fully unit-testable.
 */
import type { EdgeBendOffset } from '@llman-sdd/core/studio';

import {
  computeAdaptiveLaneSpacing,
  extractPhysicalCorridors,
  type CardSide,
  type MacroRect,
} from './multiGraph.ts';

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

export function buildRoundedOrthPath(rawPts: readonly Point2D[], radius = 14): EdgeGeomResult {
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
  /** Corridor lane separation offset (px) to avoid stacked parallel edges. */
  laneOffset?: number;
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
    laneOffset = 0,
    sourcePos = 'right',
    targetPos = 'left',
  } = input;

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
        const mx = (sx + tx) / 2 + bendX * 0.35 + laneOffset;
        return buildRoundedOrthPath([
          [sx, sy],
          [mx, sy],
          [mx, ty],
          [tx, ty],
        ]);
      }
      const my = (sy + ty) / 2 + bendY * 0.35 + laneOffset;
      return buildRoundedOrthPath([
        [sx, sy],
        [sx, my],
        [tx, my],
        [tx, ty],
      ]);
    }
    const dxL = tx - sx;
    const dyL = ty - sy;
    const distL = Math.hypot(dxL, dyL) || 1;
    const laneBx = laneOffset !== 0 ? (-dyL / distL) * laneOffset : 0;
    const laneBy = laneOffset !== 0 ? (dxL / distL) * laneOffset : 0;
    const cx = (sx + tx) / 2 + bendX + laneBx;
    const cy = (sy + ty) / 2 + bendY + laneBy;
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
  const endpointInserts: RectBox[] =
    endpoints && hwA > 0 && hwB > 0
      ? [
          { x1: ax - hwA + 6, y1: ay - hhA + 6, x2: ax + hwA - 6, y2: ay + hhA - 6 },
          { x1: bx - hwB + 6, y1: by - hhB + 6, x2: bx + hwB - 6, y2: by + hhB - 6 },
        ]
      : [];
  const hasLaneShift = Math.abs(laneOffset) > 0.5;
  if (obstacles.length === 0 && endpointInserts.length === 0) {
    return { ...baseGeom, detoured: hasLaneShift };
  }
  const probe =
    !hasLaneShift && hitSamples && hitSamples.length > 1 ? hitSamples : baseGeom.samplePts;
  const baseHits =
    countPolyObstacleHits(probe, obstacles) + countPolyObstacleHits(probe, endpointInserts);
  const baseCross = countEdgeCrossings(probe, placedSegments);
  if (baseHits === 0 && baseCross === 0) return { ...baseGeom, detoured: hasLaneShift };

  if (preset === 'bezier') {
    const dx = tx - sx;
    const dy = ty - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const { c1, c2 } = cubicHandleControls(sx, sy, sourcePos, tx, ty, targetPos);
    const bendObstacles = [...obstacles, ...endpointInserts];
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
      gMinX + laneOffset,
      gMaxX + laneOffset,
      (ax + bx) / 2 + laneOffset,
      ...obstacles.flatMap((o) => [o.x1 - pad + laneOffset, o.x2 + pad + laneOffset]),
    ]),
  ];
  const ys = [
    ...new Set([
      gMinY + laneOffset,
      gMaxY + laneOffset,
      (ay + by) / 2 + laneOffset,
      ...obstacles.flatMap((o) => [o.y1 - pad + laneOffset, o.y2 + pad + laneOffset]),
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

/** Sample a point along a polyline at normalized arc-length fraction t in [0, 1]. */
export function samplePointAtArcFraction(pts: readonly Point2D[], t: number): Point2D {
  if (pts.length === 0) return [0, 0];
  if (pts.length === 1) return pts[0]!;
  const clamped = Math.max(0, Math.min(1, t));
  const total = polyLength(pts);
  if (total < 1e-6) return pts[0]!;
  const target = total * clamped;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + segLen >= target || i === pts.length - 2) {
      const frac = segLen > 1e-6 ? Math.max(0, Math.min(1, (target - acc) / segLen)) : 0;
      return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
    }
    acc += segLen;
  }
  return pts[pts.length - 1]!;
}

/** Estimate rendered label pill width (px), accounting for wider CJK glyphs. */
export function estimateEdgeLabelWidth(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x7f ? 1.55 : 1;
  }
  return Math.max(44, Math.min(240, Math.round(units * 7 + 18)));
}

/** Compact fallback label for severely congested macro corridors (prefers @req:rN tokens). */
export function shortenMacroEdgeLabel(label: string): string {
  const trimmed = label.trim();
  const reqMatches = trimmed.match(/@req:[a-zA-Z0-9_-]+/g);
  if (reqMatches && reqMatches.length > 0) {
    const compact = reqMatches.slice(0, 2).join(' ');
    if (compact.length < trimmed.length) return compact;
  }
  if (trimmed.length > 12) return `${trimmed.slice(0, 10)}…`;
  return trimmed;
}

export interface OnPathLabelResult {
  lx: number;
  ly: number;
  displayLabel: string;
  t: number;
  box: RectBox;
  clean: boolean;
}

/**
 * Deterministic on-path label anchor solver: searches symmetrically outward from t=0.5
 * strictly along the edge's own sampled path within [0.22, 0.78] so labels never float
 * off their curve. Falls back to a compact short label before accepting collisions.
 */
export function resolveOnPathLabelPosition(input: {
  samplePts: readonly Point2D[];
  label: string;
  height?: number;
  placedLabels: RectBox[];
  obstacles: readonly RectBox[];
  tRange?: readonly [number, number];
  step?: number;
}): OnPathLabelResult {
  const {
    samplePts,
    label,
    height = 22,
    placedLabels,
    obstacles,
    tRange = [0.22, 0.78],
    step = 0.04,
  } = input;
  const [minT, maxT] = tRange;
  const midT = (minT + maxT) / 2;

  const safeStep = Math.max(0.01, step);
  const ts: number[] = [midT];
  for (let delta = safeStep; delta <= (maxT - minT) / 2 + 1e-6; delta += safeStep) {
    const lo = Math.max(minT, Math.round((midT - delta) * 1000) / 1000);
    const hi = Math.min(maxT, Math.round((midT + delta) * 1000) / 1000);
    if (!ts.includes(lo)) ts.push(lo);
    if (!ts.includes(hi)) ts.push(hi);
  }

  const evaluateText = (
    text: string,
  ): {
    lx: number;
    ly: number;
    t: number;
    box: RectBox;
    score: number;
    clean: boolean;
  } => {
    const w = estimateEdgeLabelWidth(text);
    let best = {
      lx: 0,
      ly: 0,
      t: midT,
      box: { x1: 0, y1: 0, x2: w, y2: height },
      score: Number.POSITIVE_INFINITY,
      clean: false,
    };
    for (const t of ts) {
      const [cx, cy] = samplePointAtArcFraction(samplePts, t);
      const box: RectBox = {
        x1: cx - w / 2,
        y1: cy - height / 2,
        x2: cx + w / 2,
        y2: cy + height / 2,
      };
      let labelHits = 0;
      for (const pl of placedLabels) {
        if (rectsOverlap(box, pl, 5)) labelHits += 1;
      }
      let cardHits = 0;
      for (const ob of obstacles) {
        if (rectsOverlap(box, ob, 4)) cardHits += 1;
      }
      const score = labelHits * 10_000 + cardHits * 2_000 + Math.abs(t - midT) * 120;
      if (score < best.score) {
        best = { lx: cx, ly: cy, t, box, score, clean: labelHits === 0 && cardHits === 0 };
      }
      if (labelHits === 0 && cardHits === 0) break;
    }
    return best;
  };

  let winnerText = label;
  let winner = evaluateText(label);

  if (!winner.clean && label.trim().length > 0) {
    const compact = shortenMacroEdgeLabel(label);
    if (compact !== label && compact.length < label.length) {
      const compactRes = evaluateText(compact);
      if (compactRes.score < winner.score) {
        winnerText = compact;
        winner = compactRes;
      }
    }
  }

  const finalLx = Math.round(winner.lx);
  const finalLy = Math.round(winner.ly);
  const finalW = winner.box.x2 - winner.box.x1;
  const finalBox: RectBox = {
    x1: finalLx - finalW / 2,
    y1: finalLy - height / 2,
    x2: finalLx + finalW / 2,
    y2: finalLy + height / 2,
  };
  placedLabels.push(finalBox);
  return {
    lx: finalLx,
    ly: finalLy,
    displayLabel: winnerText,
    t: winner.t,
    box: finalBox,
    clean: winner.clean,
  };
}

export interface MacroBatchEdgeInput {
  id: string;
  source: string;
  target: string;
  label: string;
  sourceSide: CardSide;
  targetSide: CardSide;
  sourcePoint: Point2D;
  targetPoint: Point2D;
  manualOffset?: EdgeBendOffset;
}

export interface MacroBatchEdgeResult {
  id: string;
  d: string;
  lx: number;
  ly: number;
  displayLabel: string;
  samplePts: Point2D[];
  detoured: boolean;
}

function dedupeSortedCoords(raw: number[], minGap = 3.5): number[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a - b);
  const out: number[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i]! - out[out.length - 1]! >= minGap) {
      out.push(sorted[i]!);
    }
  }
  return out;
}

function insertExactCoord(
  sorted: readonly number[],
  val: number,
): { coords: number[]; idx: number } {
  for (let i = 0; i < sorted.length; i += 1) {
    if (Math.abs(sorted[i]! - val) < 1.5) {
      return { coords: [...sorted], idx: i };
    }
  }
  const coords = [...sorted, val].sort((a, b) => a - b);
  const idx = coords.findIndex((c) => Math.abs(c - val) < 1e-6);
  return { coords, idx: Math.max(0, idx) };
}

function simplifyOrthPoints(pts: readonly Point2D[]): Point2D[] {
  if (pts.length <= 2) return [...pts];
  const deduped: Point2D[] = [pts[0]!];
  for (let i = 1; i < pts.length; i += 1) {
    const prev = deduped[deduped.length - 1]!;
    if (Math.hypot(pts[i]![0] - prev[0], pts[i]![1] - prev[1]) > 0.8) {
      deduped.push(pts[i]!);
    }
  }
  if (deduped.length <= 2) return deduped;
  const out: Point2D[] = [deduped[0]!];
  for (let i = 1; i < deduped.length - 1; i += 1) {
    const a = out[out.length - 1]!;
    const b = deduped[i]!;
    const c = deduped[i + 1]!;
    const sameX = Math.abs(a[0] - b[0]) < 0.8 && Math.abs(b[0] - c[0]) < 0.8;
    const sameY = Math.abs(a[1] - b[1]) < 0.8 && Math.abs(b[1] - c[1]) < 0.8;
    if (!sameX && !sameY) out.push(b);
  }
  out.push(deduped[deduped.length - 1]!);
  return out;
}

function computePortStub(
  pt: Point2D,
  side: CardSide,
  obstacles: readonly RectBox[],
  desired = 14,
): Point2D {
  const dx = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  const dy = side === 'top' ? -1 : side === 'bottom' ? 1 : 0;
  for (const dist of [desired, 10, 6, 3]) {
    const cand: Point2D = [pt[0] + dx * dist, pt[1] + dy * dist];
    let hit = false;
    for (const ob of obstacles) {
      if (segIntersectsRect(pt[0], pt[1], cand[0], cand[1], ob)) {
        hit = true;
        break;
      }
    }
    if (!hit) return cand;
  }
  return [pt[0] + dx * 2, pt[1] + dy * 2];
}

interface OccupiedIntervals {
  h: Map<number, Array<{ coord: number; a: number; b: number }>>;
  v: Map<number, Array<{ coord: number; a: number; b: number }>>;
}

function recordOccupiedPath(occ: OccupiedIntervals, pts: readonly Point2D[]): void {
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    if (Math.abs(p1[1] - p2[1]) < 1) {
      const y = (p1[1] + p2[1]) / 2;
      const a = Math.min(p1[0], p2[0]);
      const b = Math.max(p1[0], p2[0]);
      if (b - a < 2) continue;
      const key = Math.round(y / 4);
      const list = occ.h.get(key) ?? [];
      list.push({ coord: y, a, b });
      occ.h.set(key, list);
    } else if (Math.abs(p1[0] - p2[0]) < 1) {
      const x = (p1[0] + p2[0]) / 2;
      const a = Math.min(p1[1], p2[1]);
      const b = Math.max(p1[1], p2[1]);
      if (b - a < 2) continue;
      const key = Math.round(x / 4);
      const list = occ.v.get(key) ?? [];
      list.push({ coord: x, a, b });
      occ.v.set(key, list);
    }
  }
}

function measureSegmentCongestion(
  occ: OccupiedIntervals,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  let penalty = 0;
  if (Math.abs(y1 - y2) < 1) {
    const y = (y1 + y2) / 2;
    const a = Math.min(x1, x2);
    const b = Math.max(x1, x2);
    const key = Math.round(y / 4);
    for (let dk = -1; dk <= 1; dk += 1) {
      const list = occ.h.get(key + dk);
      if (!list) continue;
      for (const seg of list) {
        if (Math.abs(seg.coord - y) > 4.5) continue;
        const ov = Math.min(b, seg.b) - Math.max(a, seg.a);
        if (ov > 1) penalty += ov * 6 + 320;
      }
    }
  } else if (Math.abs(x1 - x2) < 1) {
    const x = (x1 + x2) / 2;
    const a = Math.min(y1, y2);
    const b = Math.max(y1, y2);
    const key = Math.round(x / 4);
    for (let dk = -1; dk <= 1; dk += 1) {
      const list = occ.v.get(key + dk);
      if (!list) continue;
      for (const seg of list) {
        if (Math.abs(seg.coord - x) > 4.5) continue;
        const ov = Math.min(b, seg.b) - Math.max(a, seg.a);
        if (ov > 1) penalty += ov * 6 + 320;
      }
    }
  }
  return penalty;
}

class MinHeap<T> {
  private readonly items: Array<{ key: number; val: T }> = [];

  get size(): number {
    return this.items.length;
  }

  push(key: number, val: T): void {
    const arr = this.items;
    arr.push({ key, val });
    let i = arr.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (arr[p]!.key <= arr[i]!.key) break;
      const tmp = arr[p]!;
      arr[p] = arr[i]!;
      arr[i] = tmp;
      i = p;
    }
  }

  pop(): T | undefined {
    const arr = this.items;
    if (arr.length === 0) return undefined;
    const top = arr[0]!.val;
    const last = arr.pop()!;
    if (arr.length > 0) {
      arr[0] = last;
      let i = 0;
      const n = arr.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && arr[l]!.key < arr[smallest]!.key) smallest = l;
        if (r < n && arr[r]!.key < arr[smallest]!.key) smallest = r;
        if (smallest === i) break;
        const tmp = arr[i]!;
        arr[i] = arr[smallest]!;
        arr[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

function aStarHananOrthogonal(input: {
  xs: readonly number[];
  ys: readonly number[];
  startIx: number;
  startIy: number;
  goalIx: number;
  goalIy: number;
  obstacles: readonly RectBox[];
  occupied: OccupiedIntervals;
}): Point2D[] | null {
  const { xs, ys, startIx, startIy, goalIx, goalIy, obstacles, occupied } = input;
  const nx = xs.length;
  const ny = ys.length;
  const goalX = xs[goalIx]!;
  const goalY = ys[goalIy]!;

  const encode = (ix: number, iy: number, dir: number): number => (iy * nx + ix) * 3 + dir;
  const totalStates = nx * ny * 3;
  const gScore = new Float64Array(totalStates).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(totalStates).fill(-1);
  const closed = new Uint8Array(totalStates);

  const startState = encode(startIx, startIy, 2);
  gScore[startState] = 0;

  const heap = new MinHeap<number>();
  heap.push(Math.abs(xs[startIx]! - goalX) + Math.abs(ys[startIy]! - goalY), startState);

  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 1],
    [0, -1, 1],
  ];

  let foundState = -1;
  while (heap.size > 0) {
    const cur = heap.pop()!;
    if (closed[cur]) continue;
    closed[cur] = 1;

    const dir = cur % 3;
    const cell = (cur - dir) / 3;
    const iy = Math.floor(cell / nx);
    const ix = cell - iy * nx;

    if (ix === goalIx && iy === goalIy) {
      foundState = cur;
      break;
    }

    const cx = xs[ix]!;
    const cy = ys[iy]!;
    const curG = gScore[cur]!;

    for (const [dx, dy, nextDir] of dirs) {
      const nix = ix + dx;
      const niy = iy + dy;
      if (nix < 0 || nix >= nx || niy < 0 || niy >= ny) continue;
      const nextState = encode(nix, niy, nextDir);
      if (closed[nextState]) continue;

      const nxCoord = xs[nix]!;
      const nyCoord = ys[niy]!;

      let blocked = false;
      for (const ob of obstacles) {
        if (segIntersectsRect(cx, cy, nxCoord, nyCoord, ob)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const stepLen = Math.abs(nxCoord - cx) + Math.abs(nyCoord - cy);
      const turnPenalty = dir !== 2 && dir !== nextDir ? 42 : 0;
      const congestion = measureSegmentCongestion(occupied, cx, cy, nxCoord, nyCoord);
      const candG = curG + stepLen + turnPenalty + congestion;

      if (candG < gScore[nextState]!) {
        gScore[nextState] = candG;
        parent[nextState] = cur;
        const h = Math.abs(nxCoord - goalX) + Math.abs(nyCoord - goalY);
        heap.push(candG + h, nextState);
      }
    }
  }

  if (foundState < 0) return null;

  const rev: Point2D[] = [];
  let s = foundState;
  while (s >= 0) {
    const dir = s % 3;
    const cell = (s - dir) / 3;
    const iy = Math.floor(cell / nx);
    const ix = cell - iy * nx;
    rev.push([xs[ix]!, ys[iy]!]);
    s = parent[s]!;
  }
  rev.reverse();
  return rev;
}

/**
 * Batch deterministic sparse Hanan Grid + A* orthogonal router for Main View macro edges,
 * followed by deterministic on-path label placement (zero hover jitter, zero card piercing).
 */
export function routeMacroEdgesBatch(
  edges: readonly MacroBatchEdgeInput[],
  rects: Readonly<Record<string, MacroRect>>,
): Map<string, MacroBatchEdgeResult> {
  const results = new Map<string, MacroBatchEdgeResult>();
  if (edges.length === 0) return results;

  const rectList = Object.values(rects);
  const corridors = extractPhysicalCorridors(rects);

  const rawXs: number[] = [];
  const rawYs: number[] = [];

  if (rectList.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const r of rectList) {
      minX = Math.min(minX, r.x);
      maxX = Math.max(maxX, r.x + r.w);
      minY = Math.min(minY, r.y);
      maxY = Math.max(maxY, r.y + r.h);
      rawXs.push(r.x - 12, r.x + r.w + 12);
      rawYs.push(r.y - 12, r.y + r.h + 12);
    }
    rawXs.push(minX - 28, minX - 46, maxX + 28, maxX + 46);
    rawYs.push(minY - 28, minY - 46, maxY + 28, maxY + 46);
  }

  for (const c of corridors) {
    const laneCount = c.width >= 54 ? 5 : c.width >= 30 ? 3 : 1;
    const delta = computeAdaptiveLaneSpacing(c.width, laneCount, 12);
    const mid = (laneCount - 1) / 2;
    for (let i = 0; i < laneCount; i += 1) {
      const coord = c.center + (i - mid) * delta;
      if (c.axis === 'x') rawXs.push(coord);
      else rawYs.push(coord);
    }
  }

  const baseXs = dedupeSortedCoords(rawXs, 3.5);
  const baseYs = dedupeSortedCoords(rawYs, 3.5);

  const occupied: OccupiedIntervals = { h: new Map(), v: new Map() };
  const routedGeoms = new Map<
    string,
    { geom: EdgeGeomResult; edge: MacroBatchEdgeInput; isManual: boolean }
  >();

  const routeOrder = [...edges].sort((a, b) => {
    const da =
      Math.abs(a.targetPoint[0] - a.sourcePoint[0]) + Math.abs(a.targetPoint[1] - a.sourcePoint[1]);
    const db =
      Math.abs(b.targetPoint[0] - b.sourcePoint[0]) + Math.abs(b.targetPoint[1] - b.sourcePoint[1]);
    return da - db || a.id.localeCompare(b.id);
  });

  for (const edge of routeOrder) {
    const [sx, sy] = edge.sourcePoint;
    const [tx, ty] = edge.targetPoint;

    if (
      edge.manualOffset &&
      (Math.abs(edge.manualOffset.dx) > 1 || Math.abs(edge.manualOffset.dy) > 1)
    ) {
      const manualGeom = routeObstacleAwareEdge({
        sx,
        sy,
        tx,
        ty,
        preset: 'bezier',
        manualOffset: edge.manualOffset,
      });
      routedGeoms.set(edge.id, { geom: manualGeom, edge, isManual: true });
      continue;
    }

    const obsPad = 6;
    const nonEndpointObs: RectBox[] = [];
    for (const [nid, r] of Object.entries(rects)) {
      if (nid === edge.source || nid === edge.target) continue;
      nonEndpointObs.push({
        x1: r.x - obsPad,
        y1: r.y - obsPad,
        x2: r.x + r.w + obsPad,
        y2: r.y + r.h + obsPad,
      });
    }
    const edgeObstacles: RectBox[] = [...nonEndpointObs];
    const sr = rects[edge.source];
    const tr = rects[edge.target];
    if (sr) {
      edgeObstacles.push({
        x1: sr.x + 2,
        y1: sr.y + 2,
        x2: sr.x + sr.w - 2,
        y2: sr.y + sr.h - 2,
      });
    }
    if (tr) {
      edgeObstacles.push({
        x1: tr.x + 2,
        y1: tr.y + 2,
        x2: tr.x + tr.w - 2,
        y2: tr.y + tr.h - 2,
      });
    }

    const sOut = computePortStub(edge.sourcePoint, edge.sourceSide, nonEndpointObs, 14);
    const tOut = computePortStub(edge.targetPoint, edge.targetSide, nonEndpointObs, 14);

    const insX1 = insertExactCoord(baseXs, sOut[0]);
    const insX2 = insertExactCoord(insX1.coords, tOut[0]);
    const xs = insX2.coords;
    const startIx = xs.findIndex((c) => Math.abs(c - sOut[0]) < 1.5);
    const goalIx = xs.findIndex((c) => Math.abs(c - tOut[0]) < 1.5);

    const insY1 = insertExactCoord(baseYs, sOut[1]);
    const insY2 = insertExactCoord(insY1.coords, tOut[1]);
    const ys = insY2.coords;
    const startIy = ys.findIndex((c) => Math.abs(c - sOut[1]) < 1.5);
    const goalIy = ys.findIndex((c) => Math.abs(c - tOut[1]) < 1.5);

    const gridPts =
      startIx >= 0 && goalIx >= 0 && startIy >= 0 && goalIy >= 0
        ? aStarHananOrthogonal({
            xs,
            ys,
            startIx,
            startIy,
            goalIx,
            goalIy,
            obstacles: edgeObstacles,
            occupied,
          })
        : null;

    let geom: EdgeGeomResult;
    if (gridPts && gridPts.length >= 1) {
      const fullPts = simplifyOrthPoints([edge.sourcePoint, ...gridPts, edge.targetPoint]);
      recordOccupiedPath(occupied, fullPts);
      geom = { ...buildRoundedOrthPath(fullPts, 12), detoured: true };
    } else {
      geom = routeObstacleAwareEdge({
        sx,
        sy,
        tx,
        ty,
        preset: 'smoothstep',
        obstacles: nonEndpointObs,
        sourcePos: edge.sourceSide,
        targetPos: edge.targetSide,
        endpoints:
          sr && tr
            ? {
                ax: sr.x + sr.w / 2,
                ay: sr.y + sr.h / 2,
                bx: tr.x + tr.w / 2,
                by: tr.y + tr.h / 2,
                hwA: sr.w / 2,
                hhA: sr.h / 2,
                hwB: tr.w / 2,
                hhB: tr.h / 2,
              }
            : undefined,
      });
      recordOccupiedPath(occupied, geom.samplePts);
    }

    routedGeoms.set(edge.id, { geom, edge, isManual: false });
  }

  const allCardBoxes: RectBox[] = rectList.map((r) => ({
    x1: r.x,
    y1: r.y,
    x2: r.x + r.w,
    y2: r.y + r.h,
  }));
  const placedLabels: RectBox[] = [];
  const labelOrder = [...edges].sort((a, b) => a.id.localeCompare(b.id));

  for (const edge of labelOrder) {
    const entry = routedGeoms.get(edge.id);
    if (!entry) continue;
    const { geom, isManual } = entry;
    if (isManual) {
      results.set(edge.id, {
        id: edge.id,
        d: geom.d,
        lx: geom.lx,
        ly: geom.ly,
        displayLabel: edge.label,
        samplePts: geom.samplePts,
        detoured: true,
      });
      continue;
    }
    const lp = resolveOnPathLabelPosition({
      samplePts: geom.samplePts,
      label: edge.label,
      placedLabels,
      obstacles: allCardBoxes,
    });
    results.set(edge.id, {
      id: edge.id,
      d: geom.d,
      lx: lp.lx,
      ly: lp.ly,
      displayLabel: lp.displayLabel,
      samplePts: geom.samplePts,
      detoured: Boolean(geom.detoured),
    });
  }

  return results;
}
