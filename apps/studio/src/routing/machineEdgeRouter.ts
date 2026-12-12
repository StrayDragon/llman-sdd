import {
  type CardSide,
  computeAdaptiveLaneSpacing,
  extractPhysicalCorridors,
  type PhysicalCorridor,
} from './multiGraph.js';
import {
  buildRoundedOrthPath,
  countPolyObstacleHits,
  cubicHandleControls,
  type EdgePreset,
  type Point2D,
  type RectBox,
  estimateEdgeLabelWidth,
  rectsOverlap,
  resolveOnPathLabelPosition,
  sampleCubicBezier,
  samplePointAtArcFraction,
  segIntersectsRect,
} from './obstacleRouter.js';

export interface MachineRouteEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  /** Optional display labels of source/target states for semantic color hashing. */
  fromLabel?: string;
  toLabel?: string;
  /** Optional normalized event key used to group multi-source return edges into a bus. */
  eventKey?: string;
}

/**
 * Low-saturation, high-contrast architectural ink presets (>= 5.6:1 against both
 * linear #f5f6f8 and washi #f9f8f4 backgrounds, avoiding Diff red/green and Sim blue).
 */
export const MACHINE_EDGE_INK_PALETTE = [
  '#475874',
  '#2f6868',
  '#7d563c',
  '#6a4c78',
  '#5b6738',
  '#7c4a58',
  '#4b5563',
] as const;

export function hashEdgeColorIndex(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % MACHINE_EDGE_INK_PALETTE.length;
}

export function pickMachineEdgeInkColor(
  fromLabel: string,
  toLabel: string,
  edgeLabel: string,
): string {
  const key = fromLabel.trim() + '|' + toLabel.trim() + '|' + edgeLabel.trim();
  return MACHINE_EDGE_INK_PALETTE[hashEdgeColorIndex(key)]!;
}

export interface MachinePortSlot {
  id: string;
  side: CardSide;
  type: 'source' | 'target';
  /** Percentage [0..100] along the side for React Flow Handle positioning. */
  pct: number;
}

export interface MachineEdgeRouteResult {
  id: string;
  from: string;
  to: string;
  isBackEdge: boolean;
  /** Non-empty when 2+ back-edges share the same target, event key, and outer corridor side. */
  busGroupId?: string;
  sourceSide: CardSide;
  targetSide: CardSide;
  sourceHandle: string;
  targetHandle: string;
  d: string;
  lx: number;
  ly: number;
  polyline: Point2D[];
  obstacleFree: boolean;
  /** Deterministic architectural ink color paired between edge stroke and label accent. */
  color: string;
  colorIndex: number;
}

export interface MachineBatchRoutingResult {
  routes: Map<string, MachineEdgeRouteResult>;
  nodePorts: Map<string, MachinePortSlot[]>;
}

const PORT_MIN_PCT = 22;
const PORT_MAX_PCT = 78;
const OUTER_CORRIDOR_OFFSET = 38;
const OUTER_CORRIDOR_BAND = 72;
const CARD_PAD = 8;
const MAX_ASTAR_EXPANSIONS = 12000;

function nodeCenter(box: RectBox): { cx: number; cy: number; w: number; h: number } {
  const w = box.x2 - box.x1;
  const h = box.y2 - box.y1;
  return { cx: box.x1 + w / 2, cy: box.y1 + h / 2, w, h };
}

function portCoord(box: RectBox, side: CardSide, pct: number): Point2D {
  const frac = pct / 100;
  if (side === 'left') return [box.x1, box.y1 + (box.y2 - box.y1) * frac];
  if (side === 'right') return [box.x2, box.y1 + (box.y2 - box.y1) * frac];
  if (side === 'top') return [box.x1 + (box.x2 - box.x1) * frac, box.y1];
  return [box.x1 + (box.x2 - box.x1) * frac, box.y2];
}

function spreadPct(index: number, count: number): number {
  if (count <= 1) return 50;
  return (
    Math.round((PORT_MIN_PCT + ((PORT_MAX_PCT - PORT_MIN_PCT) * index) / (count - 1)) * 10) / 10
  );
}

function oppositeSide(side: CardSide): CardSide {
  if (side === 'top') return 'bottom';
  if (side === 'bottom') return 'top';
  if (side === 'left') return 'right';
  return 'left';
}

function movesOutwardFromSide(a: Point2D, b: Point2D, side: CardSide): boolean {
  if (side === 'top') return b[1] < a[1] - 1;
  if (side === 'bottom') return b[1] > a[1] + 1;
  if (side === 'left') return b[0] < a[0] - 1;
  return b[0] > a[0] + 1;
}

function simplifyOrthPolyline(pts: readonly Point2D[]): Point2D[] {
  const deduped: Point2D[] = [];
  for (const pt of pts) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.5) {
      deduped.push(pt);
    }
  }
  if (deduped.length <= 2) return deduped;
  const out: Point2D[] = [deduped[0]!];
  for (let i = 1; i < deduped.length - 1; i += 1) {
    const prev = out[out.length - 1]!;
    const cur = deduped[i]!;
    const next = deduped[i + 1]!;
    const dx1 = cur[0] - prev[0];
    const dy1 = cur[1] - prev[1];
    const dx2 = next[0] - cur[0];
    const dy2 = next[1] - cur[1];
    const sameHoriz = Math.abs(dy1) < 0.5 && Math.abs(dy2) < 0.5 && dx1 * dx2 > 0;
    const sameVert = Math.abs(dx1) < 0.5 && Math.abs(dx2) < 0.5 && dy1 * dy2 > 0;
    if (sameHoriz || sameVert) continue;
    out.push(cur);
  }
  out.push(deduped[deduped.length - 1]!);
  return out;
}

function buildSmoothCorridorBezier(
  poly: readonly Point2D[],
  direction: 'LR' | 'TB',
  sourceSide: CardSide,
  targetSide: CardSide,
): { d: string; sampled: Point2D[] } | null {
  if (poly.length !== 4) return null;
  const [p0, p1, p2, p3] = [poly[0]!, poly[1]!, poly[2]!, poly[3]!];
  if (!movesOutwardFromSide(p0, p1, sourceSide) || !movesOutwardFromSide(p3, p2, targetSide)) {
    return null;
  }
  const mid: Point2D = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
  let c1a: Point2D;
  let c2a: Point2D;
  let c1b: Point2D;
  let c2b: Point2D;
  if (direction === 'LR') {
    const laneY = p1[1];
    const spanA = mid[0] - p1[0];
    const spanB = p2[0] - mid[0];
    c1a = [p0[0], laneY];
    c2a = [p1[0] + spanA * 0.45, laneY];
    c1b = [mid[0] + spanB * 0.55, laneY];
    c2b = [p3[0], laneY];
  } else {
    const laneX = p1[0];
    const spanA = mid[1] - p1[1];
    const spanB = p2[1] - mid[1];
    c1a = [laneX, p0[1]];
    c2a = [laneX, p1[1] + spanA * 0.45];
    c1b = [laneX, mid[1] + spanB * 0.55];
    c2b = [laneX, p3[1]];
  }
  const d =
    'M ' +
    String(Math.round(p0[0])) +
    ' ' +
    String(Math.round(p0[1])) +
    ' C ' +
    String(Math.round(c1a[0])) +
    ' ' +
    String(Math.round(c1a[1])) +
    ', ' +
    String(Math.round(c2a[0])) +
    ' ' +
    String(Math.round(c2a[1])) +
    ', ' +
    String(Math.round(mid[0])) +
    ' ' +
    String(Math.round(mid[1])) +
    ' C ' +
    String(Math.round(c1b[0])) +
    ' ' +
    String(Math.round(c1b[1])) +
    ', ' +
    String(Math.round(c2b[0])) +
    ' ' +
    String(Math.round(c2b[1])) +
    ', ' +
    String(Math.round(p3[0])) +
    ' ' +
    String(Math.round(p3[1]));
  const segA = sampleCubicBezier(p0, c1a, c2a, mid, 14);
  const segB = sampleCubicBezier(mid, c1b, c2b, p3, 14);
  const sampled: Point2D[] = [...segA, ...segB.slice(1)];
  return { d, sampled };
}

function buildStraightPolyPath(poly: readonly Point2D[]): string {
  if (poly.length === 0) return '';
  let d = 'M ' + String(Math.round(poly[0]![0])) + ' ' + String(Math.round(poly[0]![1]));
  for (let i = 1; i < poly.length; i += 1) {
    d += ' L ' + String(Math.round(poly[i]![0])) + ' ' + String(Math.round(poly[i]![1]));
  }
  return d;
}

function polylineLength(pts: readonly Point2D[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    total += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  }
  return total;
}

function dedupeSortedCoords(coords: number[], eps = 2): number[] {
  const sorted = [...coords].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || v - out[out.length - 1]! > eps) out.push(v);
  }
  return out;
}

function pointInsideAny(x: number, y: number, obstacles: readonly RectBox[]): boolean {
  for (const r of obstacles) {
    if (x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2) return true;
  }
  return false;
}

function segmentHitsAny(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  obstacles: readonly RectBox[],
): boolean {
  for (const r of obstacles) {
    if (segIntersectsRect(ax, ay, bx, by, r)) return true;
  }
  return false;
}

function stubOutPoint(pt: Point2D, side: CardSide, dist: number): Point2D {
  if (side === 'left') return [pt[0] - dist, pt[1]];
  if (side === 'right') return [pt[0] + dist, pt[1]];
  if (side === 'top') return [pt[0], pt[1] - dist];
  return [pt[0], pt[1] + dist];
}

function routeOrthHananAStar(input: {
  start: Point2D;
  end: Point2D;
  sourceSide: CardSide;
  targetSide: CardSide;
  sourceBox?: RectBox;
  targetBox?: RectBox;
  obstacles: readonly RectBox[];
  allBoxes: readonly RectBox[];
  extraXs?: readonly number[];
  extraYs?: readonly number[];
}): Point2D[] {
  const { start, end, sourceSide, targetSide, sourceBox, targetBox, obstacles, allBoxes } = input;
  const pickStub = (pt: Point2D, side: CardSide): Point2D => {
    for (const dist of [18, 12, 6]) {
      const cand = stubOutPoint(pt, side, dist);
      if (!pointInsideAny(cand[0], cand[1], obstacles)) return cand;
    }
    return stubOutPoint(pt, side, 6);
  };
  const sOut = pickStub(start, sourceSide);
  const tOut = pickStub(end, targetSide);

  const gridObstacles: RectBox[] = [...obstacles];
  const pushEndpointObs = (box: RectBox | undefined): void => {
    if (!box) return;
    const padded: RectBox = {
      x1: box.x1 - 2,
      y1: box.y1 - 2,
      x2: box.x2 + 2,
      y2: box.y2 + 2,
    };
    const inPadded =
      pointInsideAny(sOut[0], sOut[1], [padded]) || pointInsideAny(tOut[0], tOut[1], [padded]);
    if (!inPadded) {
      gridObstacles.push(padded);
      return;
    }
    const inExact =
      pointInsideAny(sOut[0], sOut[1], [box]) || pointInsideAny(tOut[0], tOut[1], [box]);
    if (!inExact) {
      gridObstacles.push(box);
    }
  };
  pushEndpointObs(sourceBox);
  pushEndpointObs(targetBox);

  let minX = Math.min(start[0], end[0], sOut[0], tOut[0]);
  let maxX = Math.max(start[0], end[0], sOut[0], tOut[0]);
  let minY = Math.min(start[1], end[1], sOut[1], tOut[1]);
  let maxY = Math.max(start[1], end[1], sOut[1], tOut[1]);

  const rawXs: number[] = [sOut[0], tOut[0], ...(input.extraXs ?? [])];
  const rawYs: number[] = [sOut[1], tOut[1], ...(input.extraYs ?? [])];

  for (const b of allBoxes) {
    minX = Math.min(minX, b.x1);
    maxX = Math.max(maxX, b.x2);
    minY = Math.min(minY, b.y1);
    maxY = Math.max(maxY, b.y2);
    rawXs.push(b.x1 - CARD_PAD - 6, b.x2 + CARD_PAD + 6);
    rawYs.push(b.y1 - CARD_PAD - 6, b.y2 + CARD_PAD + 6);
  }
  rawXs.push(minX - OUTER_CORRIDOR_OFFSET, maxX + OUTER_CORRIDOR_OFFSET);
  rawYs.push(minY - OUTER_CORRIDOR_OFFSET, maxY + OUTER_CORRIDOR_OFFSET);

  const xs = dedupeSortedCoords(rawXs, 3);
  const ys = dedupeSortedCoords(rawYs, 3);
  const nx = xs.length;
  const ny = ys.length;

  const findNearest = (arr: readonly number[], val: number): number => {
    let bestIdx = 0;
    let bestDiff = Math.abs(arr[0]! - val);
    for (let i = 1; i < arr.length; i += 1) {
      const d = Math.abs(arr[i]! - val);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const sIx = findNearest(xs, sOut[0]);
  const sIy = findNearest(ys, sOut[1]);
  const tIx = findNearest(xs, tOut[0]);
  const tIy = findNearest(ys, tOut[1]);

  const totalStates = nx * ny * 3;
  const gScore = new Float64Array(totalStates);
  gScore.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(totalStates);
  parent.fill(-1);
  const closed = new Uint8Array(totalStates);

  const keyOf = (ix: number, iy: number, dir: number): number => (iy * nx + ix) * 3 + dir;
  const startKey = keyOf(sIx, sIy, 0);
  gScore[startKey] = 0;

  const openKeys: number[] = [];
  const openFs: number[] = [];

  const pushOpen = (key: number, f: number): void => {
    let idx = openKeys.length;
    openKeys.push(key);
    openFs.push(f);
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (openFs[parentIdx]! <= f) break;
      openKeys[idx] = openKeys[parentIdx]!;
      openFs[idx] = openFs[parentIdx]!;
      idx = parentIdx;
    }
    openKeys[idx] = key;
    openFs[idx] = f;
  };

  const popOpen = (): number => {
    const topKey = openKeys[0]!;
    const lastKey = openKeys.pop()!;
    const lastF = openFs.pop()!;
    const len = openKeys.length;
    if (len > 0) {
      let idx = 0;
      while (true) {
        const left = (idx << 1) + 1;
        if (left >= len) break;
        const right = left + 1;
        const smallest = right < len && openFs[right]! < openFs[left]! ? right : left;
        if (lastF <= openFs[smallest]!) break;
        openKeys[idx] = openKeys[smallest]!;
        openFs[idx] = openFs[smallest]!;
        idx = smallest;
      }
      openKeys[idx] = lastKey;
      openFs[idx] = lastF;
    }
    return topKey;
  };

  pushOpen(startKey, Math.abs(xs[sIx]! - xs[tIx]!) + Math.abs(ys[sIy]! - ys[tIy]!));

  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 2],
    [0, -1, 2],
  ];

  let goalKey = -1;
  let expansions = 0;
  while (openKeys.length > 0) {
    const cur = popOpen();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expansions += 1;
    if (expansions > MAX_ASTAR_EXPANSIONS) break;

    const dir = cur % 3;
    const cell = (cur - dir) / 3;
    const ix = cell % nx;
    const iy = (cell - ix) / nx;

    if (ix === tIx && iy === tIy) {
      goalKey = cur;
      break;
    }

    const cx = xs[ix]!;
    const cy = ys[iy]!;
    const curG = gScore[cur]!;

    for (const [dx, dy, nextDir] of dirs) {
      const nix = ix + dx;
      const niy = iy + dy;
      if (nix < 0 || nix >= nx || niy < 0 || niy >= ny) continue;
      const nKey = keyOf(nix, niy, nextDir);
      if (closed[nKey]) continue;

      const nxCoord = xs[nix]!;
      const nyCoord = ys[niy]!;
      if (pointInsideAny(nxCoord, nyCoord, gridObstacles)) continue;
      if (segmentHitsAny(cx, cy, nxCoord, nyCoord, gridObstacles)) continue;

      const segLen = Math.abs(nxCoord - cx) + Math.abs(nyCoord - cy);
      const bendPenalty = dir !== 0 && dir !== nextDir ? 32 : 0;
      const candG = curG + segLen + bendPenalty;
      if (candG < gScore[nKey]!) {
        gScore[nKey] = candG;
        parent[nKey] = cur;
        const h = Math.abs(nxCoord - xs[tIx]!) + Math.abs(nyCoord - ys[tIy]!);
        pushOpen(nKey, candG + h);
      }
    }
  }

  if (goalKey === -1) {
    if (sourceSide === 'left' && targetSide === 'left') {
      const bx = minX - OUTER_CORRIDOR_OFFSET;
      return simplifyOrthPolyline([start, sOut, [bx, sOut[1]], [bx, tOut[1]], tOut, end]);
    }
    if (sourceSide === 'right' && targetSide === 'right') {
      const bx = maxX + OUTER_CORRIDOR_OFFSET;
      return simplifyOrthPolyline([start, sOut, [bx, sOut[1]], [bx, tOut[1]], tOut, end]);
    }
    const bypassY =
      sourceSide === 'bottom' && targetSide === 'bottom'
        ? maxY + OUTER_CORRIDOR_OFFSET
        : sourceSide === 'top' && targetSide === 'top'
          ? minY - OUTER_CORRIDOR_OFFSET
          : sourceSide === 'bottom' || targetSide === 'bottom'
            ? maxY + OUTER_CORRIDOR_OFFSET
            : minY - OUTER_CORRIDOR_OFFSET;
    const sClearsY =
      !sourceBox || !segIntersectsRect(sOut[0], sOut[1], sOut[0], bypassY, sourceBox);
    const tClearsY =
      !targetBox || !segIntersectsRect(tOut[0], bypassY, tOut[0], tOut[1], targetBox);
    if (sClearsY && tClearsY) {
      return simplifyOrthPolyline([start, sOut, [sOut[0], bypassY], [tOut[0], bypassY], tOut, end]);
    }
    const sDetourX = sClearsY
      ? sOut[0]
      : sOut[0] <= (minX + maxX) / 2
        ? minX - OUTER_CORRIDOR_OFFSET
        : maxX + OUTER_CORRIDOR_OFFSET;
    const tDetourX = tClearsY
      ? tOut[0]
      : tOut[0] <= (minX + maxX) / 2
        ? minX - OUTER_CORRIDOR_OFFSET
        : maxX + OUTER_CORRIDOR_OFFSET;
    return simplifyOrthPolyline([
      start,
      sOut,
      [sDetourX, sOut[1]],
      [sDetourX, bypassY],
      [tDetourX, bypassY],
      [tDetourX, tOut[1]],
      tOut,
      end,
    ]);
  }

  const gridPts: Point2D[] = [];
  let k = goalKey;
  while (k !== -1) {
    const dir = k % 3;
    const cell = (k - dir) / 3;
    const ix = cell % nx;
    const iy = (cell - ix) / nx;
    gridPts.push([xs[ix]!, ys[iy]!]);
    k = parent[k]!;
  }
  gridPts.reverse();

  const full: Point2D[] = [start];
  if (Math.hypot(gridPts[0]![0] - start[0], gridPts[0]![1] - start[1]) > 1) {
    full.push(sOut);
  }
  for (const pt of gridPts) full.push(pt);
  if (
    Math.hypot(gridPts[gridPts.length - 1]![0] - end[0], gridPts[gridPts.length - 1]![1] - end[1]) >
    1
  ) {
    full.push(tOut);
  }
  full.push(end);
  return simplifyOrthPolyline(full);
}

interface ClassifiedEdge {
  edge: MachineRouteEdge;
  isBackEdge: boolean;
  sourceSide: CardSide;
  targetSide: CardSide;
  busGroupId?: string;
  corridorKey?: string;
  laneCoord?: number;
}

/**
 * Pure, deterministic batch router for Studio State Machine / Flow views:
 * 1. Classifies forward vs back-edges along the active layout direction (LR / TB).
 * 2. Routes back-edges out of orthogonal outer sides (top/bottom in LR, left/right in TB)
 *    through real physical inter-row/inter-column or outer bypass corridors with adaptive
 *    lane spacing, grouping multi-source same-target/same-event return edges into a bus.
 * 3. Spreads same-side multi-edge ports along [22%, 78%] in crossing-minimizing order.
 * 4. Respects edgePreset (bezier/smoothstep/straight) for unobstructed forward edges and
 *    detours obstructed forward edges via sparse Hanan Grid A*.
 * 5. Places every edge label deterministically strictly along its own sampled polyline
 *    (t in [0.22, 0.78]) with zero overlap against cards or other labels.
 */
export function routeMachineEdgesBatch(input: {
  nodes: Readonly<Record<string, RectBox>>;
  edges: readonly MachineRouteEdge[];
  direction: 'LR' | 'TB';
  preset: EdgePreset;
  existingLabelBoxes?: readonly RectBox[];
  /** Extra non-node obstacles (e.g. boundary frame header pill) avoided by paths and labels. */
  extraObstacles?: readonly RectBox[];
}): MachineBatchRoutingResult {
  const { nodes, edges, direction, preset } = input;
  const routes = new Map<string, MachineEdgeRouteResult>();
  const nodePorts = new Map<string, MachinePortSlot[]>();

  const validEdges = edges.filter((e) => e.from !== e.to && nodes[e.from] && nodes[e.to]);
  if (validEdges.length === 0) return { routes, nodePorts };

  const allBoxEntries = Object.entries(nodes);
  const allBoxes: RectBox[] = allBoxEntries.map(([, b]) => b);
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const b of allBoxes) {
    if (b.x1 < minX) minX = b.x1;
    if (b.x2 > maxX) maxX = b.x2;
    if (b.y1 < minY) minY = b.y1;
    if (b.y2 > maxY) maxY = b.y2;
  }
  const graphMidX = (minX + maxX) / 2;
  const graphMidY = (minY + maxY) / 2;

  const backGroups = new Map<string, MachineRouteEdge[]>();
  const edgeRoleMap = new Map<string, 'forward' | 'peer' | 'back'>();
  for (const e of validEdges) {
    const s = nodeCenter(nodes[e.from]!);
    const t = nodeCenter(nodes[e.to]!);
    const axisDelta = direction === 'LR' ? t.cx - s.cx : t.cy - s.cy;
    const role: 'forward' | 'peer' | 'back' =
      Math.abs(axisDelta) <= 24 ? 'peer' : axisDelta < -24 ? 'back' : 'forward';
    edgeRoleMap.set(e.id, role);
    if (role === 'back') {
      const normEvt = (e.eventKey ?? e.label).trim().toLowerCase();
      const gk = e.to + '|' + normEvt;
      const list = backGroups.get(gk) ?? [];
      list.push(e);
      backGroups.set(gk, list);
    }
  }

  const groupSideMap = new Map<string, CardSide>();
  for (const [gk, list] of backGroups) {
    const targetBox = nodes[list[0]!.to]!;
    const tCenter = nodeCenter(targetBox);
    if (direction === 'LR') {
      const avgSrcY = list.reduce((acc, e) => acc + nodeCenter(nodes[e.from]!).cy, 0) / list.length;
      const refY = Math.abs(avgSrcY - tCenter.cy) < 12 ? graphMidY : tCenter.cy;
      groupSideMap.set(gk, avgSrcY <= refY ? 'top' : 'bottom');
    } else {
      const avgSrcX = list.reduce((acc, e) => acc + nodeCenter(nodes[e.from]!).cx, 0) / list.length;
      const refX = Math.abs(avgSrcX - tCenter.cx) < 12 ? graphMidX : tCenter.cx;
      groupSideMap.set(gk, avgSrcX <= refX ? 'left' : 'right');
    }
  }

  const classified: ClassifiedEdge[] = validEdges.map((edge) => {
    const role = edgeRoleMap.get(edge.id) ?? 'forward';
    if (role === 'peer') {
      const s = nodeCenter(nodes[edge.from]!);
      const t = nodeCenter(nodes[edge.to]!);
      if (direction === 'LR') {
        const upward = t.cy < s.cy;
        return {
          edge,
          isBackEdge: false,
          sourceSide: upward ? 'top' : 'bottom',
          targetSide: upward ? 'bottom' : 'top',
        };
      }
      const leftward = t.cx < s.cx;
      return {
        edge,
        isBackEdge: false,
        sourceSide: leftward ? 'left' : 'right',
        targetSide: leftward ? 'right' : 'left',
      };
    }
    if (role === 'forward') {
      return {
        edge,
        isBackEdge: false,
        sourceSide: direction === 'LR' ? 'right' : 'bottom',
        targetSide: direction === 'LR' ? 'left' : 'top',
      };
    }
    const normEvt = (edge.eventKey ?? edge.label).trim().toLowerCase();
    const gk = edge.to + '|' + normEvt;
    const outerSide = groupSideMap.get(gk) ?? (direction === 'LR' ? 'top' : 'left');
    const groupSize = backGroups.get(gk)?.length ?? 1;
    return {
      edge,
      isBackEdge: true,
      sourceSide: outerSide,
      targetSide: outerSide,
      busGroupId: groupSize >= 2 ? gk + '|' + outerSide : undefined,
    };
  });

  const macroRects: Record<string, { x: number; y: number; w: number; h: number }> = {};
  for (const [id, b] of allBoxEntries) {
    macroRects[id] = { x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 };
  }
  const phys = extractPhysicalCorridors(macroRects);
  const physH = phys.filter((c) => c.axis === 'y');
  const physV = phys.filter((c) => c.axis === 'x');
  const paddedExtraObstacles: RectBox[] = (input.extraObstacles ?? []).map((r) => ({
    x1: r.x1 - 4,
    y1: r.y1 - 4,
    x2: r.x2 + 4,
    y2: r.y2 + 4,
  }));
  const allObstacleBoxes: RectBox[] = [...allBoxes, ...paddedExtraObstacles];

  let outerTopStart = minY - OUTER_CORRIDOR_BAND;
  const outerTopEnd = minY - 12;
  let outerTopCenter = minY - OUTER_CORRIDOR_OFFSET;
  const topExtraCorridors: Array<PhysicalCorridor & { key: string }> = [];
  for (const eo of paddedExtraObstacles) {
    if (eo.y2 > outerTopStart && eo.y1 < outerTopEnd) {
      const belowStart = eo.y2 + 12;
      if (outerTopEnd - belowStart >= 22) {
        outerTopStart = Math.max(outerTopStart, belowStart);
        outerTopCenter = Math.round((outerTopStart + outerTopEnd) / 2);
      } else {
        topExtraCorridors.push({
          axis: 'y',
          start: eo.y1 - 48,
          end: eo.y1 - 12,
          center: Math.round(eo.y1 - 24),
          width: 36,
          key: 'outer-top-clear-' + String(topExtraCorridors.length),
        });
      }
    }
  }

  const hCorridors: Array<PhysicalCorridor & { key: string }> = [
    ...topExtraCorridors,
    {
      axis: 'y',
      start: outerTopStart,
      end: outerTopEnd,
      center: outerTopCenter,
      width: Math.max(20, outerTopEnd - outerTopStart),
      key: 'outer-top',
    },
    ...physH.map((c, idx) => ({ ...c, key: 'inner-h-' + String(idx) })),
    {
      axis: 'y',
      start: maxY + 12,
      end: maxY + OUTER_CORRIDOR_BAND,
      center: maxY + OUTER_CORRIDOR_OFFSET,
      width: OUTER_CORRIDOR_BAND - 12,
      key: 'outer-bottom',
    },
  ];
  const vCorridors: Array<PhysicalCorridor & { key: string }> = [
    {
      axis: 'x',
      start: minX - OUTER_CORRIDOR_BAND,
      end: minX - 12,
      center: minX - OUTER_CORRIDOR_OFFSET,
      width: OUTER_CORRIDOR_BAND - 12,
      key: 'outer-left',
    },
    ...physV.map((c, idx) => ({ ...c, key: 'inner-v-' + String(idx) })),
    {
      axis: 'x',
      start: maxX + 12,
      end: maxX + OUTER_CORRIDOR_BAND,
      center: maxX + OUTER_CORRIDOR_OFFSET,
      width: OUTER_CORRIDOR_BAND - 12,
      key: 'outer-right',
    },
  ];

  const nonEndpointObstaclesOf = (from: string, to: string): RectBox[] => {
    const obs: RectBox[] = [];
    for (const [id, b] of allBoxEntries) {
      if (id === from || id === to) continue;
      obs.push({
        x1: b.x1 - CARD_PAD,
        y1: b.y1 - CARD_PAD,
        x2: b.x2 + CARD_PAD,
        y2: b.y2 + CARD_PAD,
      });
    }
    for (const eo of paddedExtraObstacles) {
      obs.push(eo);
    }
    return obs;
  };

  const findClearCorridor = (
    side: CardSide,
    sBox: RectBox,
    tBox: RectBox,
    obs: readonly RectBox[],
  ): (PhysicalCorridor & { key: string }) | undefined => {
    const sCtr = nodeCenter(sBox);
    const tCtr = nodeCenter(tBox);
    if (direction === 'LR') {
      const wantTop = side === 'top';
      const refLimit = wantTop ? Math.min(sBox.y1, tBox.y1) - 10 : Math.max(sBox.y2, tBox.y2) + 10;
      const candidates = hCorridors
        .filter((cor) => (wantTop ? cor.center <= refLimit : cor.center >= refLimit))
        .sort((a, b) => Math.abs(a.center - refLimit) - Math.abs(b.center - refLimit));
      for (const cor of candidates) {
        const sy = wantTop ? sBox.y1 : sBox.y2;
        const ty = wantTop ? tBox.y1 : tBox.y2;
        if (
          !segmentHitsAny(sCtr.cx, sy, sCtr.cx, cor.center, obs) &&
          !segmentHitsAny(sCtr.cx, cor.center, tCtr.cx, cor.center, obs) &&
          !segmentHitsAny(tCtr.cx, cor.center, tCtr.cx, ty, obs)
        ) {
          return cor;
        }
      }
      return undefined;
    }
    const wantLeft = side === 'left';
    const refLimit = wantLeft ? Math.min(sBox.x1, tBox.x1) - 10 : Math.max(sBox.x2, tBox.x2) + 10;
    const candidates = vCorridors
      .filter((cor) => (wantLeft ? cor.center <= refLimit : cor.center >= refLimit))
      .sort((a, b) => Math.abs(a.center - refLimit) - Math.abs(b.center - refLimit));
    for (const cor of candidates) {
      const sx = wantLeft ? sBox.x1 : sBox.x2;
      const tx = wantLeft ? tBox.x1 : tBox.x2;
      if (
        !segmentHitsAny(sx, sCtr.cy, cor.center, sCtr.cy, obs) &&
        !segmentHitsAny(cor.center, sCtr.cy, cor.center, tCtr.cy, obs) &&
        !segmentHitsAny(cor.center, tCtr.cy, tx, tCtr.cy, obs)
      ) {
        return cor;
      }
    }
    return undefined;
  };

  const corridorMembers = new Map<string, ClassifiedEdge[]>();
  for (const c of classified) {
    if (!c.isBackEdge) continue;
    const sBox = nodes[c.edge.from]!;
    const tBox = nodes[c.edge.to]!;
    const obs = nonEndpointObstaclesOf(c.edge.from, c.edge.to);

    let chosen = findClearCorridor(c.sourceSide, sBox, tBox, obs);
    if (!chosen) {
      const altSide = oppositeSide(c.sourceSide);
      const altChosen = findClearCorridor(altSide, sBox, tBox, obs);
      if (altChosen) {
        c.sourceSide = altSide;
        c.targetSide = altSide;
        chosen = altChosen;
      }
    }
    if (chosen) {
      c.corridorKey = chosen.key;
      const list = corridorMembers.get(chosen.key) ?? [];
      list.push(c);
      corridorMembers.set(chosen.key, list);
    }
  }

  const finalBackGroupCounts = new Map<string, number>();
  for (const c of classified) {
    if (!c.isBackEdge) continue;
    const normEvt = (c.edge.eventKey ?? c.edge.label).trim().toLowerCase();
    const key = c.edge.to + '|' + normEvt + '|' + c.sourceSide;
    finalBackGroupCounts.set(key, (finalBackGroupCounts.get(key) ?? 0) + 1);
  }
  for (const c of classified) {
    if (!c.isBackEdge) continue;
    const normEvt = (c.edge.eventKey ?? c.edge.label).trim().toLowerCase();
    const key = c.edge.to + '|' + normEvt + '|' + c.sourceSide;
    c.busGroupId = (finalBackGroupCounts.get(key) ?? 0) >= 2 ? key : undefined;
  }

  const allCorridorByKey = new Map<string, PhysicalCorridor>();
  for (const cor of hCorridors) allCorridorByKey.set(cor.key, cor);
  for (const cor of vCorridors) allCorridorByKey.set(cor.key, cor);

  for (const [corKey, members] of corridorMembers) {
    const cor = allCorridorByKey.get(corKey);
    if (!cor) continue;
    const width = Math.max(24, cor.end - cor.start);
    const spacing = computeAdaptiveLaneSpacing(width, members.length, 20);
    members.sort((a, b) => {
      const aS = nodeCenter(nodes[a.edge.from]!);
      const aT = nodeCenter(nodes[a.edge.to]!);
      const bS = nodeCenter(nodes[b.edge.from]!);
      const bT = nodeCenter(nodes[b.edge.to]!);
      const spanA = direction === 'LR' ? Math.abs(aS.cx - aT.cx) : Math.abs(aS.cy - aT.cy);
      const spanB = direction === 'LR' ? Math.abs(bS.cx - bT.cx) : Math.abs(bS.cy - bT.cy);
      if (Math.abs(spanA - spanB) > 2) return spanB - spanA;
      return a.edge.id.localeCompare(b.edge.id);
    });
    const isOuterNearEnd = corKey === 'outer-bottom' || corKey === 'outer-right';
    for (let i = 0; i < members.length; i += 1) {
      const m = members[i]!;
      const offset = (i - (members.length - 1) / 2) * spacing;
      let rawLane = isOuterNearEnd
        ? Math.round(cor.center - offset)
        : Math.round(cor.center + offset);
      const sBox = nodes[m.edge.from]!;
      const tBox = nodes[m.edge.to]!;
      if (direction === 'LR') {
        if (m.sourceSide === 'top') {
          rawLane = Math.min(rawLane, Math.min(sBox.y1, tBox.y1) - 10);
        } else if (m.sourceSide === 'bottom') {
          rawLane = Math.max(rawLane, Math.max(sBox.y2, tBox.y2) + 10);
        }
      } else {
        if (m.sourceSide === 'left') {
          rawLane = Math.min(rawLane, Math.min(sBox.x1, tBox.x1) - 10);
        } else if (m.sourceSide === 'right') {
          rawLane = Math.max(rawLane, Math.max(sBox.x2, tBox.x2) + 10);
        }
      }
      m.laneCoord = rawLane;
    }
  }

  interface PortRequest {
    nodeId: string;
    side: CardSide;
    type: 'source' | 'target';
    classified: ClassifiedEdge;
    sortKey: number;
  }
  const sideBuckets = new Map<string, PortRequest[]>();
  const addPortReq = (req: PortRequest) => {
    const key = req.nodeId + '|' + req.side;
    const list = sideBuckets.get(key) ?? [];
    list.push(req);
    sideBuckets.set(key, list);
  };

  for (const c of classified) {
    const sCtr = nodeCenter(nodes[c.edge.from]!);
    const tCtr = nodeCenter(nodes[c.edge.to]!);
    const srcKey = c.sourceSide === 'left' || c.sourceSide === 'right' ? tCtr.cy : tCtr.cx;
    let tgtKey: number;
    if (
      (c.targetSide === 'top' || c.targetSide === 'bottom') &&
      c.isBackEdge &&
      c.laneCoord !== undefined
    ) {
      const fromRight = sCtr.cx >= tCtr.cx;
      tgtKey =
        c.targetSide === 'top'
          ? fromRight
            ? c.laneCoord
            : -c.laneCoord
          : fromRight
            ? -c.laneCoord
            : c.laneCoord;
    } else if (
      (c.targetSide === 'left' || c.targetSide === 'right') &&
      c.isBackEdge &&
      c.laneCoord !== undefined
    ) {
      const fromBelow = sCtr.cy >= tCtr.cy;
      tgtKey =
        c.targetSide === 'left'
          ? fromBelow
            ? c.laneCoord
            : -c.laneCoord
          : fromBelow
            ? -c.laneCoord
            : c.laneCoord;
    } else {
      tgtKey = c.targetSide === 'left' || c.targetSide === 'right' ? sCtr.cy : sCtr.cx;
    }

    addPortReq({
      nodeId: c.edge.from,
      side: c.sourceSide,
      type: 'source',
      classified: c,
      sortKey: srcKey,
    });
    addPortReq({
      nodeId: c.edge.to,
      side: c.targetSide,
      type: 'target',
      classified: c,
      sortKey: tgtKey,
    });
  }

  const edgePorts = new Map<
    string,
    { sourceHandle: string; targetHandle: string; start: Point2D; end: Point2D }
  >();

  for (const [, reqs] of sideBuckets) {
    reqs.sort((a, b) => {
      if (Math.abs(a.sortKey - b.sortKey) > 0.5) return a.sortKey - b.sortKey;
      return a.classified.edge.id.localeCompare(b.classified.edge.id);
    });
    for (let i = 0; i < reqs.length; i += 1) {
      const req = reqs[i]!;
      const pct = spreadPct(i, reqs.length);
      const handleId = 'sm-port-' + req.side + '-' + req.type + '-' + String(i);
      const slots = nodePorts.get(req.nodeId) ?? [];
      slots.push({ id: handleId, side: req.side, type: req.type, pct });
      nodePorts.set(req.nodeId, slots);

      const pt = portCoord(nodes[req.nodeId]!, req.side, pct);
      const cur = edgePorts.get(req.classified.edge.id) ?? {
        sourceHandle: '',
        targetHandle: '',
        start: [0, 0] as Point2D,
        end: [0, 0] as Point2D,
      };
      if (req.type === 'source') {
        cur.sourceHandle = handleId;
        cur.start = pt;
      } else {
        cur.targetHandle = handleId;
        cur.end = pt;
      }
      edgePorts.set(req.classified.edge.id, cur);
    }
  }

  const paletteLen = MACHINE_EDGE_INK_PALETTE.length;
  const colorIdxByEdge = new Map<string, number>();
  const busMembers = new Map<string, string[]>();
  for (const c of classified) {
    if (c.busGroupId) {
      const normEvt = (c.edge.eventKey ?? c.edge.label).trim().toLowerCase();
      const targetName = (c.edge.toLabel ?? c.edge.to).trim();
      const idx = hashEdgeColorIndex('bus|' + targetName + '|' + normEvt);
      colorIdxByEdge.set(c.edge.id, idx);
      const list = busMembers.get(c.busGroupId) ?? [];
      list.push(c.edge.id);
      busMembers.set(c.busGroupId, list);
    } else {
      const fromName = (c.edge.fromLabel ?? c.edge.from).trim();
      const toName = (c.edge.toLabel ?? c.edge.to).trim();
      const idx = hashEdgeColorIndex(fromName + '|' + toName + '|' + c.edge.label.trim());
      colorIdxByEdge.set(c.edge.id, idx);
    }
  }

  const sortedSideBuckets = [...sideBuckets.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (let pass = 0; pass < 2; pass += 1) {
    let changed = false;
    for (const [, reqs] of sortedSideBuckets) {
      for (let i = 1; i < reqs.length; i += 1) {
        const prev = reqs[i - 1]!.classified;
        const cur = reqs[i]!.classified;
        if (prev.busGroupId && prev.busGroupId === cur.busGroupId) continue;
        const prevIdx = colorIdxByEdge.get(prev.edge.id) ?? 0;
        const curIdx = colorIdxByEdge.get(cur.edge.id) ?? 0;
        if (curIdx !== prevIdx) continue;
        const next = i + 1 < reqs.length ? reqs[i + 1]!.classified : undefined;
        const nextIdx =
          next && !(cur.busGroupId && cur.busGroupId === next.busGroupId)
            ? colorIdxByEdge.get(next.edge.id)
            : undefined;
        let shifted = (curIdx + 1) % paletteLen;
        if (nextIdx !== undefined && shifted === nextIdx) {
          shifted = (curIdx + 2) % paletteLen;
        }
        if (cur.busGroupId) {
          for (const eid of busMembers.get(cur.busGroupId) ?? [cur.edge.id]) {
            colorIdxByEdge.set(eid, shifted);
          }
        } else {
          colorIdxByEdge.set(cur.edge.id, shifted);
        }
        changed = true;
      }
    }
    if (!changed) break;
  }

  const pairForwardIdx = new Map<string, number>();
  const routedPolys = new Map<
    string,
    { classified: ClassifiedEdge; d: string; polyline: Point2D[]; obstacleFree: boolean }
  >();

  for (const c of classified) {
    const portInfo = edgePorts.get(c.edge.id)!;
    const { start, end } = portInfo;
    const obs = nonEndpointObstaclesOf(c.edge.from, c.edge.to);

    if (c.isBackEdge) {
      let poly: Point2D[] | null = null;
      if (c.laneCoord !== undefined) {
        const cand: Point2D[] =
          direction === 'LR'
            ? [start, [start[0], c.laneCoord], [end[0], c.laneCoord], end]
            : [start, [c.laneCoord, start[1]], [c.laneCoord, end[1]], end];
        if (countPolyObstacleHits(cand, obs) === 0) {
          poly = cand;
        }
      }
      if (!poly) {
        poly = routeOrthHananAStar({
          start,
          end,
          sourceSide: c.sourceSide,
          targetSide: c.targetSide,
          sourceBox: nodes[c.edge.from],
          targetBox: nodes[c.edge.to],
          obstacles: obs,
          allBoxes: allObstacleBoxes,
          extraXs: vCorridors.map((cor) => cor.center),
          extraYs: hCorridors.map((cor) => cor.center),
        });
      }
      let backD = '';
      let backPoly = poly;
      if (preset === 'bezier') {
        const curved = buildSmoothCorridorBezier(poly, direction, c.sourceSide, c.targetSide);
        if (curved && countPolyObstacleHits(curved.sampled, obs) === 0) {
          backD = curved.d;
          backPoly = curved.sampled;
        } else {
          backD = buildRoundedOrthPath(poly, 22).d;
        }
      } else if (preset === 'straight') {
        backD = buildStraightPolyPath(poly);
      } else {
        backD = buildRoundedOrthPath(poly, 12).d;
      }
      const hits = countPolyObstacleHits(backPoly, obs);
      routedPolys.set(c.edge.id, {
        classified: c,
        d: backD,
        polyline: backPoly,
        obstacleFree: hits === 0,
      });
      continue;
    }

    const pairKey = c.edge.from + '|' + c.edge.to;
    const pairOrd = pairForwardIdx.get(pairKey) ?? 0;
    pairForwardIdx.set(pairKey, pairOrd + 1);
    const pairNudge =
      pairOrd === 0 ? 0 : pairOrd % 2 === 1 ? Math.ceil(pairOrd / 2) * 14 : -(pairOrd / 2) * 14;

    let d = '';
    let poly: Point2D[] = [];
    if (preset === 'straight') {
      d =
        'M ' +
        String(Math.round(start[0])) +
        ' ' +
        String(Math.round(start[1])) +
        ' L ' +
        String(Math.round(end[0])) +
        ' ' +
        String(Math.round(end[1]));
      poly = [];
      for (let i = 0; i <= 16; i += 1) {
        const t = i / 16;
        poly.push([start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t]);
      }
    } else if (preset === 'smoothstep') {
      const isHorizontal = c.sourceSide === 'left' || c.sourceSide === 'right';
      const midPts: Point2D[] = isHorizontal
        ? Math.abs(start[1] - end[1]) < 2 && pairNudge === 0
          ? [start, end]
          : (() => {
              const mx = (start[0] + end[0]) / 2 + pairNudge;
              return [start, [mx, start[1]], [mx, end[1]], end];
            })()
        : Math.abs(start[0] - end[0]) < 2 && pairNudge === 0
          ? [start, end]
          : (() => {
              const my = (start[1] + end[1]) / 2 + pairNudge;
              return [start, [start[0], my], [end[0], my], end];
            })();
      const geom = buildRoundedOrthPath(midPts, 12);
      d = geom.d;
      poly = midPts;
    } else {
      const { c1, c2 } = cubicHandleControls(
        start[0],
        start[1],
        c.sourceSide,
        end[0],
        end[1],
        c.targetSide,
      );
      d =
        'M ' +
        String(Math.round(start[0])) +
        ' ' +
        String(Math.round(start[1])) +
        ' C ' +
        String(Math.round(c1[0])) +
        ' ' +
        String(Math.round(c1[1])) +
        ', ' +
        String(Math.round(c2[0])) +
        ' ' +
        String(Math.round(c2[1])) +
        ', ' +
        String(Math.round(end[0])) +
        ' ' +
        String(Math.round(end[1]));
      poly = sampleCubicBezier(start, c1, c2, end, 24);
    }

    const needsOutwardDetour =
      poly.length >= 2 &&
      preset !== 'bezier' &&
      (!movesOutwardFromSide(poly[0]!, poly[1]!, c.sourceSide) ||
        !movesOutwardFromSide(poly[poly.length - 1]!, poly[poly.length - 2]!, c.targetSide));
    if (countPolyObstacleHits(poly, obs) > 0 || needsOutwardDetour) {
      const detouredPoly = routeOrthHananAStar({
        start,
        end,
        sourceSide: c.sourceSide,
        targetSide: c.targetSide,
        sourceBox: nodes[c.edge.from],
        targetBox: nodes[c.edge.to],
        obstacles: obs,
        allBoxes: allObstacleBoxes,
        extraXs: vCorridors.map((cor) => cor.center),
        extraYs: hCorridors.map((cor) => cor.center),
      });
      const geom = buildRoundedOrthPath(detouredPoly, 12);
      d = geom.d;
      poly = detouredPoly;
    }

    const hits = countPolyObstacleHits(poly, obs);
    routedPolys.set(c.edge.id, {
      classified: c,
      d,
      polyline: poly,
      obstacleFree: hits === 0,
    });
  }

  const allCardObstacles: RectBox[] = [
    ...allBoxes.map((b) => ({
      x1: b.x1 - 6,
      y1: b.y1 - 6,
      x2: b.x2 + 6,
      y2: b.y2 + 6,
    })),
    ...paddedExtraObstacles,
  ];
  const placedLabels: RectBox[] = [...(input.existingLabelBoxes ?? [])];

  const labelOrder = [...routedPolys.values()].sort((a, b) => {
    if (a.classified.isBackEdge !== b.classified.isBackEdge) {
      return a.classified.isBackEdge ? 1 : -1;
    }
    const lenDiff = polylineLength(a.polyline) - polylineLength(b.polyline);
    if (Math.abs(lenDiff) > 4) return lenDiff;
    return a.classified.edge.id.localeCompare(b.classified.edge.id);
  });

  for (const item of labelOrder) {
    const { classified: c, d, polyline, obstacleFree } = item;
    const portInfo = edgePorts.get(c.edge.id)!;
    const lp = resolveOnPathLabelPosition({
      samplePts: polyline,
      label: c.edge.label,
      height: 22,
      placedLabels,
      obstacles: allCardObstacles,
    });
    const fallbackMid = samplePointAtArcFraction(polyline, 0.5);
    let lx = Number.isFinite(lp.lx) ? lp.lx : fallbackMid[0];
    let ly = Number.isFinite(lp.ly) ? lp.ly : fallbackMid[1];
    const labelW = estimateEdgeLabelWidth(c.edge.label);
    const halfW = labelW / 2;
    const halfH = 11;
    const prevPlaced = placedLabels.slice(0, -1);
    const fullBox: RectBox = {
      x1: lx - halfW,
      y1: ly - halfH,
      x2: lx + halfW,
      y2: ly + halfH,
    };
    const fullClean =
      !allCardObstacles.some((o) => rectsOverlap(fullBox, o, 0)) &&
      !prevPlaced.some((o) => rectsOverlap(fullBox, o, 2));
    if (!fullClean && polyline.length >= 2) {
      const pBefore = samplePointAtArcFraction(polyline, 0.45);
      const pAfter = samplePointAtArcFraction(polyline, 0.55);
      const tdx = pAfter[0] - pBefore[0];
      const tdy = pAfter[1] - pBefore[1];
      const tLen = Math.hypot(tdx, tdy) || 1;
      const nx = -tdy / tLen;
      const ny = tdx / tLen;
      const perpOffsets = [-28, 28, -40, 40, -54, 54];
      const tProbes = [0.5, 0.42, 0.58];
      let found: { x: number; y: number; box: RectBox } | null = null;
      for (const off of perpOffsets) {
        for (const tp of tProbes) {
          const base = samplePointAtArcFraction(polyline, tp);
          const cx = Math.round(base[0] + nx * off);
          const cy = Math.round(base[1] + ny * off);
          const candBox: RectBox = {
            x1: cx - halfW,
            y1: cy - halfH,
            x2: cx + halfW,
            y2: cy + halfH,
          };
          const hitsCard = allCardObstacles.some((o) => rectsOverlap(candBox, o, 0));
          const hitsLabel = prevPlaced.some((o) => rectsOverlap(candBox, o, 2));
          if (!hitsCard && !hitsLabel) {
            found = { x: cx, y: cy, box: candBox };
            break;
          }
        }
        if (found) break;
      }
      if (found) {
        lx = found.x;
        ly = found.y;
        placedLabels[placedLabels.length - 1] = found.box;
      } else {
        placedLabels[placedLabels.length - 1] = fullBox;
      }
    } else {
      placedLabels[placedLabels.length - 1] = fullBox;
    }
    const colorIndex = colorIdxByEdge.get(c.edge.id) ?? 0;
    routes.set(c.edge.id, {
      id: c.edge.id,
      from: c.edge.from,
      to: c.edge.to,
      isBackEdge: c.isBackEdge,
      busGroupId: c.busGroupId,
      sourceSide: c.sourceSide,
      targetSide: c.targetSide,
      sourceHandle: portInfo.sourceHandle,
      targetHandle: portInfo.targetHandle,
      d,
      lx,
      ly,
      polyline,
      obstacleFree,
      color: MACHINE_EDGE_INK_PALETTE[colorIndex]!,
      colorIndex,
    });
  }

  return { routes, nodePorts };
}
