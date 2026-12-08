/**
 * Pure helpers for Multi-Graph Capability L0 badges, L1 container layout, and mixed-kind filtering.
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

export const ALL_LEGEND_KINDS = [
  'machine',
  'flow',
  'decision',
  'doc',
  'composite',
] as const satisfies readonly SpecIndexItem['kind'][];

export type LegendFilterMode = 'all' | 'solo' | 'partial';

export interface LegendKindCounts {
  machine: number;
  flow: number;
  decision: number;
  doc: number;
  composite: number;
}

export const MULTI_GRAPH_KIND_SHORT: Record<SpecGraphItem['kind'], string> = {
  flow: '流程',
  machine: '状态机',
  decision: '决策表',
  doc: '文档',
};

export function isExpandableMultiGraph(spec: Pick<SpecIndexItem, 'graphItems'>): boolean {
  return (spec.graphItems?.length ?? 0) > 1;
}

export function specMatchesLegendFilter(
  spec: Pick<SpecIndexItem, 'kind' | 'kindCounts'>,
  filter: ReadonlySet<SpecIndexItem['kind']>,
): boolean {
  if (filter.has(spec.kind)) return true;
  if (spec.kind === 'composite' && spec.kindCounts) {
    if (filter.has('machine') && spec.kindCounts.machine > 0) return true;
    if (filter.has('flow') && spec.kindCounts.flow > 0) return true;
    if (filter.has('decision') && spec.kindCounts.decision > 0) return true;
  }
  return false;
}

/**
 * Compute legend counts strictly over the currently visible canvas scope (change-scope /
 * forest tab / adjacency focus). Composite capabilities contribute both to `composite`
 * and to their contained `machine` / `flow` / `decision` graph counts so the legend never
 * displays `0` while expanded composite containers show active flows/machines (studio-workbench r193).
 */
export function computeLegendKindCounts(
  scopedSpecs: readonly Pick<SpecIndexItem, 'kind' | 'kindCounts'>[],
): LegendKindCounts {
  const counts: LegendKindCounts = {
    machine: 0,
    flow: 0,
    decision: 0,
    doc: 0,
    composite: 0,
  };
  for (const spec of scopedSpecs) {
    if (spec.kind === 'composite') {
      counts.composite += 1;
      counts.machine += spec.kindCounts?.machine ?? 0;
      counts.flow += spec.kindCounts?.flow ?? 0;
      counts.decision += spec.kindCounts?.decision ?? 0;
    } else {
      counts[spec.kind] += 1;
    }
  }
  return counts;
}

/** Regular left-click toggle on one legend kind (keeps at least 1 kind visible). */
export function toggleLegendKindFilter(
  current: ReadonlySet<SpecIndexItem['kind']>,
  kind: SpecIndexItem['kind'],
): Set<SpecIndexItem['kind']> {
  const next = new Set(current);
  if (next.has(kind)) {
    if (next.size > 1) next.delete(kind);
  } else {
    next.add(kind);
  }
  return next;
}

/** Alt+left-click solo gesture: isolate one kind; Alt+clicking the already-soloed kind restores all (r193). */
export function soloLegendKindFilter(
  current: ReadonlySet<SpecIndexItem['kind']>,
  kind: SpecIndexItem['kind'],
): Set<SpecIndexItem['kind']> {
  if (current.size === 1 && current.has(kind)) {
    return new Set(ALL_LEGEND_KINDS);
  }
  return new Set([kind]);
}

export function legendFilterMode(current: ReadonlySet<SpecIndexItem['kind']>): LegendFilterMode {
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
 * macro edges never pierce back through an expanded composite container (studio-workbench r200).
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
  kind: SpecGraphItem['kind'];
  label: string;
  count: number;
}

export function formatKindBreakdown(spec: Pick<SpecIndexItem, 'kindCounts'>): KindBreakdownChip[] {
  const c = spec.kindCounts;
  if (!c) return [];
  const chips: KindBreakdownChip[] = [];
  if (c.flow > 0) chips.push({ kind: 'flow', label: MULTI_GRAPH_KIND_SHORT.flow, count: c.flow });
  if (c.machine > 0)
    chips.push({ kind: 'machine', label: MULTI_GRAPH_KIND_SHORT.machine, count: c.machine });
  if (c.decision > 0)
    chips.push({ kind: 'decision', label: MULTI_GRAPH_KIND_SHORT.decision, count: c.decision });
  if (c.doc > 0) chips.push({ kind: 'doc', label: MULTI_GRAPH_KIND_SHORT.doc, count: c.doc });
  return chips;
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

export function computeExpandedCapabilityLayout(
  spec: Pick<SpecIndexItem, 'id' | 'graphItems'>,
): ExpandedCapabilityLayout {
  const items = spec.graphItems ?? [];
  const SUB_W = 208;
  const SUB_H = 74;
  const PAD_X = 16;
  const PAD_TOP = 54;
  const PAD_BOTTOM = 16;
  const GAP_Y = 12;

  const hasNested = items.some((it) => (it.nestedBy?.length ?? 0) > 0);
  const GAP_X = hasNested ? 48 : 18;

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
  const width = PAD_X * 2 + cols * SUB_W + (cols > 1 ? GAP_X : 0);
  const height = PAD_TOP + maxRows * SUB_H + (maxRows - 1) * GAP_Y + PAD_BOTTOM;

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

  return { width, height, placements, internalEdges };
}
