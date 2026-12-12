/**
 * Pure helpers for expandable capability groups, recursive artifact counting, and leaf-level filtering.
 */
import type {
  SpecGraphItem,
  SpecIndexEdge,
  SpecIndexItem,
  StudioChangeScope,
  StudioScopeViewMode,
} from '@llman-sdd/core/studio';

import { projectMacroSpecsForChangeScope, type RelatedSpecsMode } from './changeScopeView.ts';
import { computeFocusAdjacencySet, computeOneHopExternalCaps } from './domainGroups.ts';

export type ArtifactKind = SpecGraphItem['kind'];

export const ALL_LEGEND_KINDS = [
  'machine',
  'flow',
  'decision',
  'doc',
] as const satisfies readonly ArtifactKind[];

export type LegendFilterMode = 'all' | 'solo' | 'partial';

export interface LegendKindCounts {
  machine: number;
  flow: number;
  decision: number;
  doc: number;
}

export const MULTI_GRAPH_KIND_SHORT: Record<ArtifactKind, string> = {
  flow: '流程',
  machine: '状态机',
  decision: '决策表',
  doc: '规则',
};

export function isExpandableMultiGraph(spec: Pick<SpecIndexItem, 'graphItems'>): boolean {
  return (spec.graphItems?.length ?? 0) > 1;
}

export function filterSpecGraphItems(
  spec: Pick<SpecIndexItem, 'graphItems'>,
  filter?: ReadonlySet<ArtifactKind>,
): SpecGraphItem[] {
  const items = spec.graphItems ?? [];
  if (!filter || filter.size === ALL_LEGEND_KINDS.length) return items;
  return items.filter((item) => filter.has(item.kind));
}

export function specMatchesLegendFilter(
  spec: Pick<SpecIndexItem, 'kind' | 'kindCounts' | 'graphItems'>,
  filter: ReadonlySet<ArtifactKind>,
): boolean {
  if (filter.size === ALL_LEGEND_KINDS.length) return true;
  if (spec.graphItems && spec.graphItems.length > 0) {
    return spec.graphItems.some((item) => filter.has(item.kind));
  }
  if (spec.kind !== 'composite') {
    return filter.has(spec.kind);
  }
  if (spec.kindCounts) {
    if (filter.has('machine') && spec.kindCounts.machine > 0) return true;
    if (filter.has('flow') && spec.kindCounts.flow > 0) return true;
    if (filter.has('decision') && spec.kindCounts.decision > 0) return true;
    if (filter.has('doc') && spec.kindCounts.doc > 0) return true;
  }
  return false;
}

/**
 * Compute legend counts strictly over atomic artifacts (machine / flow / decision / doc)
 * across the currently visible canvas scope, recursing into expandable capability groups.
 */
export function computeLegendKindCounts(
  scopedSpecs: readonly Pick<SpecIndexItem, 'kind' | 'kindCounts' | 'graphItems'>[],
): LegendKindCounts {
  const counts: LegendKindCounts = {
    machine: 0,
    flow: 0,
    decision: 0,
    doc: 0,
  };
  for (const spec of scopedSpecs) {
    if (spec.graphItems && spec.graphItems.length > 0) {
      for (const item of spec.graphItems) {
        counts[item.kind] += 1;
      }
    } else if (spec.kind === 'composite') {
      counts.machine += spec.kindCounts?.machine ?? 0;
      counts.flow += spec.kindCounts?.flow ?? 0;
      counts.decision += spec.kindCounts?.decision ?? 0;
      if ((spec.kindCounts?.doc ?? 0) > 0) counts.doc += 1;
    } else {
      counts[spec.kind] += 1;
    }
  }
  return counts;
}

/** Regular left-click toggle on one legend kind (keeps at least 1 kind visible). */
export function toggleLegendKindFilter(
  current: ReadonlySet<ArtifactKind>,
  kind: ArtifactKind,
): Set<ArtifactKind> {
  const next = new Set(current);
  if (next.has(kind)) {
    if (next.size > 1) next.delete(kind);
  } else {
    next.add(kind);
  }
  return next;
}

/** Alt+left-click solo gesture: isolate one kind; Alt+clicking the already-soloed kind restores all. */
export function soloLegendKindFilter(
  current: ReadonlySet<ArtifactKind>,
  kind: ArtifactKind,
): Set<ArtifactKind> {
  if (current.size === 1 && current.has(kind)) {
    return new Set(ALL_LEGEND_KINDS);
  }
  return new Set([kind]);
}

export function legendFilterMode(current: ReadonlySet<ArtifactKind>): LegendFilterMode {
  if (current.size === ALL_LEGEND_KINDS.length) return 'all';
  if (current.size === 1) return 'solo';
  return 'partial';
}

export interface MacroRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MacroEdgeHandlePair {
  sourceHandle: 'right-source' | 'left-source' | 'bottom-source' | 'top-source';
  targetHandle: 'left-target' | 'right-target' | 'top-target' | 'bottom-target';
}

/**
 * Pick nearest facing handles between two capability cards/expanded containers so cross-capability
 * macro edges never pierce back through an expanded group container.
 */
export function pickMacroEdgeHandles(source: MacroRect, target: MacroRect): MacroEdgeHandlePair {
  const sLeft = source.x;
  const sRight = source.x + source.w;
  const sTop = source.y;
  const sBottom = source.y + source.h;
  const tLeft = target.x;
  const tRight = target.x + target.w;
  const tTop = target.y;
  const tBottom = target.y + target.h;

  if (sRight <= tLeft - 8) {
    return { sourceHandle: 'right-source', targetHandle: 'left-target' };
  }
  if (tRight <= sLeft - 8) {
    return { sourceHandle: 'left-source', targetHandle: 'right-target' };
  }
  if (sBottom <= tTop - 8) {
    return { sourceHandle: 'bottom-source', targetHandle: 'top-target' };
  }
  if (tBottom <= sTop - 8) {
    return { sourceHandle: 'top-source', targetHandle: 'bottom-target' };
  }

  const dx = target.x + target.w / 2 - (source.x + source.w / 2);
  const dy = target.y + target.h / 2 - (source.y + source.h / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: 'right-source', targetHandle: 'left-target' }
      : { sourceHandle: 'left-source', targetHandle: 'right-target' };
  }
  return dy >= 0
    ? { sourceHandle: 'bottom-source', targetHandle: 'top-target' }
    : { sourceHandle: 'top-source', targetHandle: 'bottom-target' };
}

/** Shared scope projection for both macro canvas rendering and bottom legend counts (zero drift). */
export function resolveVisibleMacroScopeSpecs(opts: {
  tabKind: 'macro' | 'forest';
  specs: readonly SpecIndexItem[];
  edges: readonly SpecIndexEdge[];
  changeScope: StudioChangeScope;
  changeScopeMode: StudioScopeViewMode;
  changeScopeRelatedMode: RelatedSpecsMode;
  includedCapabilities: readonly string[];
  showExternalHops: boolean;
  focusAdjacencyCapId: string | null;
}): {
  scopedSpecs: SpecIndexItem[];
  externalHopSet: Set<string>;
} {
  const scopeProj =
    opts.tabKind === 'macro'
      ? projectMacroSpecsForChangeScope({
          specs: opts.specs,
          edges: opts.edges,
          changeScope: opts.changeScope,
          mode: opts.changeScopeMode,
          relatedMode: opts.changeScopeRelatedMode,
        })
      : null;
  let visible = scopeProj ? scopeProj.visibleSpecs : [...opts.specs];
  const externalHopSet = new Set<string>();
  if (opts.tabKind === 'forest' && opts.includedCapabilities.length > 0) {
    const inc = new Set(opts.includedCapabilities);
    if (opts.showExternalHops) {
      for (const extId of computeOneHopExternalCaps(opts.includedCapabilities, opts.edges)) {
        externalHopSet.add(extId);
        inc.add(extId);
      }
    }
    visible = visible.filter((s) => inc.has(s.id));
  }
  if (opts.focusAdjacencyCapId) {
    const adj = computeFocusAdjacencySet(opts.focusAdjacencyCapId, opts.edges);
    visible = visible.filter((s) => adj.has(s.id));
  }
  return { scopedSpecs: visible, externalHopSet };
}

export interface KindBreakdownChip {
  kind: ArtifactKind;
  label: string;
  count: number;
}

export function formatKindBreakdown(
  spec: Pick<SpecIndexItem, 'kindCounts' | 'graphItems'>,
): KindBreakdownChip[] {
  const c = spec.kindCounts;
  if (c) {
    const chips: KindBreakdownChip[] = [];
    if (c.machine > 0)
      chips.push({ kind: 'machine', label: MULTI_GRAPH_KIND_SHORT.machine, count: c.machine });
    if (c.flow > 0) chips.push({ kind: 'flow', label: MULTI_GRAPH_KIND_SHORT.flow, count: c.flow });
    if (c.decision > 0)
      chips.push({ kind: 'decision', label: MULTI_GRAPH_KIND_SHORT.decision, count: c.decision });
    if (c.doc > 0) chips.push({ kind: 'doc', label: MULTI_GRAPH_KIND_SHORT.doc, count: c.doc });
    return chips;
  }
  if (spec.graphItems && spec.graphItems.length > 0) {
    const counts: LegendKindCounts = { machine: 0, flow: 0, decision: 0, doc: 0 };
    for (const item of spec.graphItems) counts[item.kind] += 1;
    return ALL_LEGEND_KINDS.filter((k) => counts[k] > 0).map((k) => ({
      kind: k,
      label: MULTI_GRAPH_KIND_SHORT[k],
      count: counts[k],
    }));
  }
  return [];
}

export interface SubGraphCardPlacement {
  item: SpecGraphItem;
  nodeId: string;
  /** Offset relative to the capability container top-left. */
  dx: number;
  dy: number;
  w: number;
  h: number;
}

export interface ExpandedCapabilityLayout {
  width: number;
  height: number;
  placements: SubGraphCardPlacement[];
  footerDocItem?: SpecGraphItem;
  internalEdges: Array<{
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    label: string;
  }>;
}

export function subGraphNodeId(capId: string, itemId: string): string {
  return `sub:${capId}::${itemId}`;
}

export interface ExpandedCapabilityLayoutOptions {
  kindFilter?: ReadonlySet<ArtifactKind>;
  /**
   * When a group contains both visual graphs and a companion doc-rules item (and doc is not soloed),
   * fold the companion doc item into a compact container footer strip to cut visual repetition.
   */
  collapseDocToFooter?: boolean;
}

export function computeExpandedCapabilityLayout(
  spec: Pick<SpecIndexItem, 'id' | 'graphItems'>,
  opts?: ExpandedCapabilityLayoutOptions,
): ExpandedCapabilityLayout {
  const filteredItems = filterSpecGraphItems(spec, opts?.kindFilter);
  const isSoloDoc = opts?.kindFilter?.size === 1 && opts.kindFilter.has('doc');
  const shouldCollapseDoc = opts?.collapseDocToFooter ?? true;

  let footerDocItem: SpecGraphItem | undefined;
  let items = filteredItems;
  if (shouldCollapseDoc && !isSoloDoc) {
    const hasGraphItem = filteredItems.some((it) => it.kind !== 'doc');
    const docItems = filteredItems.filter((it) => it.kind === 'doc');
    if (hasGraphItem && docItems.length === 1) {
      footerDocItem = docItems[0];
      items = filteredItems.filter((it) => it.kind !== 'doc');
    }
  }

  const SUB_W = 240;
  const SUB_H = 74;
  const PAD_X = 16;
  const PAD_TOP = 38;
  const FOOTER_H = footerDocItem ? 36 : 0;
  const PAD_BOTTOM = (footerDocItem ? 10 : 14) + FOOTER_H;
  const GAP_Y = 10;

  const hasNested = items.some((it) => (it.nestedBy?.length ?? 0) > 0);
  const GAP_X = hasNested ? 44 : 14;

  const leftCol: SpecGraphItem[] = [];
  const rightCol: SpecGraphItem[] = [];

  if (hasNested) {
    for (const it of items) {
      if ((it.nestedBy?.length ?? 0) > 0) {
        rightCol.push(it);
      } else {
        leftCol.push(it);
      }
    }
    if (leftCol.length === 0 && rightCol.length > 0) {
      leftCol.push(rightCol.shift()!);
    }
  } else {
    items.forEach((it, idx) => {
      if (idx % 2 === 0) leftCol.push(it);
      else rightCol.push(it);
    });
  }

  const placements: SubGraphCardPlacement[] = [];
  leftCol.forEach((item, row) => {
    placements.push({
      item,
      nodeId: subGraphNodeId(spec.id, item.id),
      dx: PAD_X,
      dy: PAD_TOP + row * (SUB_H + GAP_Y),
      w: SUB_W,
      h: SUB_H,
    });
  });

  rightCol.forEach((item, row) => {
    placements.push({
      item,
      nodeId: subGraphNodeId(spec.id, item.id),
      dx: PAD_X + SUB_W + GAP_X,
      dy: PAD_TOP + row * (SUB_H + GAP_Y),
      w: SUB_W,
      h: SUB_H,
    });
  });

  const cols = rightCol.length > 0 ? 2 : 1;
  const maxRows = Math.max(1, leftCol.length, rightCol.length);
  const width = Math.max(272, PAD_X * 2 + cols * SUB_W + (cols > 1 ? GAP_X : 0));
  const height =
    placements.length > 0
      ? PAD_TOP + maxRows * SUB_H + (maxRows - 1) * GAP_Y + PAD_BOTTOM
      : PAD_TOP + PAD_BOTTOM + 24;

  const nodeIdByItemId = new Map(placements.map((p) => [p.item.id, p.nodeId]));
  const internalEdges: ExpandedCapabilityLayout['internalEdges'] = [];
  for (const p of placements) {
    for (const targetId of p.item.nests ?? []) {
      const targetNodeId = nodeIdByItemId.get(targetId);
      if (!targetNodeId || targetNodeId === p.nodeId) continue;
      internalEdges.push({
        id: `subref:${spec.id}:${p.item.id}->${targetId}`,
        sourceNodeId: p.nodeId,
        targetNodeId,
        label: '引用',
      });
    }
  }

  return {
    width,
    height,
    placements,
    ...(footerDocItem ? { footerDocItem } : {}),
    internalEdges,
  };
}

export type CardSide = 'left' | 'right' | 'top' | 'bottom';

export interface PhysicalCorridor {
  axis: 'x' | 'y';
  start: number;
  end: number;
  center: number;
  width: number;
}

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [sorted[0]!];
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    const prev = merged[merged.length - 1]!;
    if (cur[0] <= prev[1] + 2) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push([cur[0], cur[1]]);
    }
  }
  return merged;
}

function addUniqueCorridor(
  target: PhysicalCorridor[],
  axis: 'x' | 'y',
  start: number,
  end: number,
): void {
  const width = end - start;
  if (width < 6) return;
  const center = (start + end) / 2;
  const exists = target.some(
    (c) => c.axis === axis && Math.abs(c.start - start) < 4 && Math.abs(c.end - end) < 4,
  );
  if (!exists) {
    target.push({ axis, start, end, center, width });
  }
}

/**
 * Extract real inter-row and inter-column physical gaps from layout card bounding boxes
 * (including local gaps inside independent masonry columns).
 */
export function extractPhysicalCorridors(
  rects: Readonly<Record<string, MacroRect>>,
): PhysicalCorridor[] {
  const list = Object.values(rects);
  if (list.length === 0) return [];
  const corridors: PhysicalCorridor[] = [];

  const xBands = mergeIntervals(list.map((r) => [r.x, r.x + r.w]));
  for (let i = 0; i < xBands.length - 1; i += 1) {
    addUniqueCorridor(corridors, 'x', xBands[i]![1], xBands[i + 1]![0]);
  }
  const yBands = mergeIntervals(list.map((r) => [r.y, r.y + r.h]));
  for (let i = 0; i < yBands.length - 1; i += 1) {
    addUniqueCorridor(corridors, 'y', yBands[i]![1], yBands[i + 1]![0]);
  }

  for (const [bx1, bx2] of xBands) {
    const inBand = list.filter((r) => r.x + r.w > bx1 + 1 && r.x < bx2 - 1);
    const localY = mergeIntervals(inBand.map((r) => [r.y, r.y + r.h]));
    for (let i = 0; i < localY.length - 1; i += 1) {
      addUniqueCorridor(corridors, 'y', localY[i]![1], localY[i + 1]![0]);
    }
  }
  for (const [by1, by2] of yBands) {
    const inBand = list.filter((r) => r.y + r.h > by1 + 1 && r.y < by2 - 1);
    const localX = mergeIntervals(inBand.map((r) => [r.x, r.x + r.w]));
    for (let i = 0; i < localX.length - 1; i += 1) {
      addUniqueCorridor(corridors, 'x', localX[i]![1], localX[i + 1]![0]);
    }
  }

  return corridors.sort((a, b) =>
    a.axis !== b.axis ? a.axis.localeCompare(b.axis) : a.center - b.center,
  );
}

/**
 * Derive adaptive lane spacing from real corridor width and lane count so sparse corridors
 * stay airy while dense corridors compress cleanly without colliding with card borders.
 */
export function computeAdaptiveLaneSpacing(
  corridorWidth: number,
  laneCount: number,
  comfortableStep = 14,
): number {
  if (laneCount <= 1) return 0;
  const margin = Math.max(8, Math.min(14, corridorWidth * 0.18));
  const usable = Math.max(0, corridorWidth - 2 * margin);
  return Math.min(comfortableStep, usable / Math.max(1, laneCount - 1));
}

function findBestCorridorForEdge(
  sr: MacroRect,
  tr: MacroRect,
  corridors: readonly PhysicalCorridor[],
): PhysicalCorridor | null {
  const scx = sr.x + sr.w / 2;
  const scy = sr.y + sr.h / 2;
  const tcx = tr.x + tr.w / 2;
  const tcy = tr.y + tr.h / 2;
  const minX = Math.min(scx, tcx);
  const maxX = Math.max(scx, tcx);
  const minY = Math.min(scy, tcy);
  const maxY = Math.max(scy, tcy);
  const midX = (scx + tcx) / 2;
  const midY = (scy + tcy) / 2;

  const yBetween = corridors.filter((c) => c.axis === 'y' && c.center > minY && c.center < maxY);
  const xBetween = corridors.filter((c) => c.axis === 'x' && c.center > minX && c.center < maxX);

  const pickClosest = (
    cands: readonly PhysicalCorridor[],
    target: number,
  ): PhysicalCorridor | null => {
    if (cands.length === 0) return null;
    let best = cands[0]!;
    let bestDist = Math.abs(best.center - target);
    for (let i = 1; i < cands.length; i += 1) {
      const d = Math.abs(cands[i]!.center - target);
      if (d < bestDist) {
        best = cands[i]!;
        bestDist = d;
      }
    }
    return best;
  };

  const sRight = sr.x + sr.w;
  const tRight = tr.x + tr.w;
  const sBottom = sr.y + sr.h;
  const tBottom = tr.y + tr.h;
  const horizontallySeparated = sRight <= tr.x - 4 || tRight <= sr.x - 4;
  const verticallySeparated = sBottom <= tr.y - 4 || tBottom <= sr.y - 4;

  if (verticallySeparated && !horizontallySeparated) {
    return pickClosest(yBetween, midY);
  }
  if (horizontallySeparated && !verticallySeparated) {
    return pickClosest(xBetween, midX);
  }
  if (verticallySeparated && horizontallySeparated) {
    return Math.abs(tcy - scy) > Math.abs(tcx - scx)
      ? (pickClosest(yBetween, midY) ?? pickClosest(xBetween, midX))
      : (pickClosest(xBetween, midX) ?? pickClosest(yBetween, midY));
  }
  return pickClosest(yBetween, midY) ?? pickClosest(xBetween, midX);
}

/**
 * Assign symmetric adaptive lane offsets (in px) to cross-capability macro edges that share
 * the same physical inter-row or inter-column corridor derived from real card bounding boxes.
 */
export function computeMacroEdgeLaneOffsets(
  edges: ReadonlyArray<{ id: string; source: string; target: string }>,
  rects: Readonly<Record<string, MacroRect>>,
  comfortableStep = 14,
): Map<string, number> {
  const corridors = extractPhysicalCorridors(rects);
  const buckets = new Map<
    string,
    { corridorWidth: number; items: Array<{ id: string; sortKey: number }> }
  >();

  for (const e of edges) {
    const sr = rects[e.source];
    const tr = rects[e.target];
    if (!sr || !tr) continue;
    const scx = sr.x + sr.w / 2;
    const scy = sr.y + sr.h / 2;
    const tcx = tr.x + tr.w / 2;
    const tcy = tr.y + tr.h / 2;
    const matched = findBestCorridorForEdge(sr, tr, corridors);
    let bucketKey: string;
    let corridorWidth: number;
    let sortKey: number;
    if (matched) {
      bucketKey = `${matched.axis}:${Math.round(matched.start)}:${Math.round(matched.end)}`;
      corridorWidth = matched.width;
      sortKey = matched.axis === 'x' ? (scy + tcy) / 2 : (scx + tcx) / 2;
    } else {
      const horiz = Math.abs(tcx - scx) >= Math.abs(tcy - scy);
      bucketKey = `fallback:${horiz ? 'x' : 'y'}:${e.id}`;
      corridorWidth = comfortableStep * 4;
      sortKey = horiz ? (scy + tcy) / 2 : (scx + tcx) / 2;
    }
    const entry = buckets.get(bucketKey) ?? { corridorWidth, items: [] };
    entry.items.push({ id: e.id, sortKey });
    buckets.set(bucketKey, entry);
  }

  const offsets = new Map<string, number>();
  for (const { corridorWidth, items } of buckets.values()) {
    if (items.length <= 1) {
      if (items[0]) offsets.set(items[0].id, 0);
      continue;
    }
    items.sort((a, b) => a.sortKey - b.sortKey || a.id.localeCompare(b.id));
    const delta = computeAdaptiveLaneSpacing(corridorWidth, items.length, comfortableStep);
    const mid = (items.length - 1) / 2;
    items.forEach((item, idx) => {
      offsets.set(item.id, Math.round((idx - mid) * delta * 10) / 10);
    });
  }
  return offsets;
}

export interface MacroPortSlot {
  side: CardSide;
  role: 'source' | 'target';
  handleId: string;
  /** Percentage offset along the side length (22..78 for multi-port, 50 for single). */
  offsetPct: number;
}

export interface MacroEdgePortAssignment {
  edgeId: string;
  sourceSide: CardSide;
  targetSide: CardSide;
  sourceHandle: string;
  targetHandle: string;
  sourceOffsetPct: number;
  targetOffsetPct: number;
  sourcePoint: [number, number];
  targetPoint: [number, number];
}

function portPointOnRect(rect: MacroRect, side: CardSide, offsetPct: number): [number, number] {
  const frac = offsetPct / 100;
  if (side === 'left') return [rect.x, rect.y + rect.h * frac];
  if (side === 'right') return [rect.x + rect.w, rect.y + rect.h * frac];
  if (side === 'top') return [rect.x + rect.w * frac, rect.y];
  return [rect.x + rect.w * frac, rect.y + rect.h];
}

/**
 * Spread multiple edges incident on the same side of a capability card across [22%, 78%]
 * sorted by the opposite card's center coordinate to minimize crossings and eliminate arrow stacks.
 */
export function assignMacroEdgePorts(
  edges: ReadonlyArray<{ id: string; source: string; target: string }>,
  rects: Readonly<Record<string, MacroRect>>,
  safeRange: readonly [number, number] = [22, 78],
): {
  assignments: Map<string, MacroEdgePortAssignment>;
  slotsByNode: Map<string, MacroPortSlot[]>;
} {
  interface IncidentEndpoint {
    edgeId: string;
    nodeId: string;
    otherId: string;
    side: CardSide;
    role: 'source' | 'target';
    primarySort: number;
    secondarySort: number;
  }

  const byNodeSide = new Map<string, IncidentEndpoint[]>();
  const edgeSides = new Map<
    string,
    { source: string; target: string; sourceSide: CardSide; targetSide: CardSide }
  >();

  for (const e of edges) {
    const sr = rects[e.source];
    const tr = rects[e.target];
    if (!sr || !tr) continue;
    const handles = pickMacroEdgeHandles(sr, tr);
    const sourceSide = handles.sourceHandle.split('-')[0] as CardSide;
    const targetSide = handles.targetHandle.split('-')[0] as CardSide;
    edgeSides.set(e.id, { source: e.source, target: e.target, sourceSide, targetSide });

    const scx = sr.x + sr.w / 2;
    const scy = sr.y + sr.h / 2;
    const tcx = tr.x + tr.w / 2;
    const tcy = tr.y + tr.h / 2;

    const pushEndpoint = (ep: IncidentEndpoint): void => {
      const key = `${ep.nodeId}::${ep.side}`;
      const arr = byNodeSide.get(key) ?? [];
      arr.push(ep);
      byNodeSide.set(key, arr);
    };

    pushEndpoint({
      edgeId: e.id,
      nodeId: e.source,
      otherId: e.target,
      side: sourceSide,
      role: 'source',
      primarySort: sourceSide === 'left' || sourceSide === 'right' ? tcy : tcx,
      secondarySort: sourceSide === 'left' || sourceSide === 'right' ? tcx : tcy,
    });
    pushEndpoint({
      edgeId: e.id,
      nodeId: e.target,
      otherId: e.source,
      side: targetSide,
      role: 'target',
      primarySort: targetSide === 'left' || targetSide === 'right' ? scy : scx,
      secondarySort: targetSide === 'left' || targetSide === 'right' ? scx : scy,
    });
  }

  const slotsByNode = new Map<string, MacroPortSlot[]>();
  const resolvedEndpoints = new Map<
    string,
    { handleId: string; offsetPct: number; point: [number, number] }
  >();
  const [minPct, maxPct] = safeRange;

  for (const list of byNodeSide.values()) {
    list.sort(
      (a, b) =>
        a.primarySort - b.primarySort ||
        a.secondarySort - b.secondarySort ||
        a.edgeId.localeCompare(b.edgeId) ||
        a.role.localeCompare(b.role),
    );
    const k = list.length;
    list.forEach((ep, idx) => {
      const offsetPct =
        k <= 1 ? 50 : Math.round((minPct + (idx / (k - 1)) * (maxPct - minPct)) * 100) / 100;
      const handleId = k <= 1 ? `${ep.side}-${ep.role}` : `${ep.side}-${ep.role}-${String(idx)}`;
      const rect = rects[ep.nodeId]!;
      const point = portPointOnRect(rect, ep.side, offsetPct);
      resolvedEndpoints.set(`${ep.edgeId}::${ep.role}`, { handleId, offsetPct, point });

      if (k > 1) {
        const slots = slotsByNode.get(ep.nodeId) ?? [];
        slots.push({ side: ep.side, role: ep.role, handleId, offsetPct });
        slotsByNode.set(ep.nodeId, slots);
      }
    });
  }

  const assignments = new Map<string, MacroEdgePortAssignment>();
  for (const [edgeId, info] of edgeSides.entries()) {
    const src = resolvedEndpoints.get(`${edgeId}::source`);
    const tgt = resolvedEndpoints.get(`${edgeId}::target`);
    if (!src || !tgt) continue;
    assignments.set(edgeId, {
      edgeId,
      sourceSide: info.sourceSide,
      targetSide: info.targetSide,
      sourceHandle: src.handleId,
      targetHandle: tgt.handleId,
      sourceOffsetPct: src.offsetPct,
      targetOffsetPct: tgt.offsetPct,
      sourcePoint: src.point,
      targetPoint: tgt.point,
    });
  }

  return { assignments, slotsByNode };
}
