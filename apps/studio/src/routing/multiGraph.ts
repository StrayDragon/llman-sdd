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

/**
 * Assign symmetric corridor lane offsets (in px) to cross-capability macro edges that share
 * the same approximate horizontal/vertical corridor so lines do not stack on top of each other.
 */
export function computeMacroEdgeLaneOffsets(
  edges: ReadonlyArray<{ id: string; source: string; target: string }>,
  rects: Readonly<Record<string, MacroRect>>,
  step = 14,
): Map<string, number> {
  const buckets = new Map<string, Array<{ id: string; sortKey: number }>>();
  for (const e of edges) {
    const sr = rects[e.source];
    const tr = rects[e.target];
    if (!sr || !tr) continue;
    const scx = sr.x + sr.w / 2;
    const scy = sr.y + sr.h / 2;
    const tcx = tr.x + tr.w / 2;
    const tcy = tr.y + tr.h / 2;
    const horiz = Math.abs(tcx - scx) >= Math.abs(tcy - scy);
    const corridor = horiz ? Math.round((scx + tcx) / 2 / 64) : Math.round((scy + tcy) / 2 / 64);
    const bucketKey = (horiz ? 'H:' : 'V:') + String(corridor);
    const sortKey = horiz ? (scy + tcy) / 2 : (scx + tcx) / 2;
    const list = buckets.get(bucketKey) ?? [];
    list.push({ id: e.id, sortKey });
    buckets.set(bucketKey, list);
  }

  const offsets = new Map<string, number>();
  for (const list of buckets.values()) {
    if (list.length <= 1) {
      if (list[0]) offsets.set(list[0].id, 0);
      continue;
    }
    list.sort((a, b) => a.sortKey - b.sortKey || a.id.localeCompare(b.id));
    const mid = (list.length - 1) / 2;
    list.forEach((item, idx) => {
      offsets.set(item.id, Math.round((idx - mid) * step));
    });
  }
  return offsets;
}
