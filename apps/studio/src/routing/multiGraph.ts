/**
 * Pure helpers for Multi-Graph Capability L0 badges, L1 container layout, and mixed-kind filtering.
 */
import type { SpecGraphItem, SpecIndexItem } from '@llman-sdd/core/studio';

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
  spec: Pick<SpecIndexItem, 'kind'>,
  filter: ReadonlySet<SpecIndexItem['kind']>,
): boolean {
  return filter.has(spec.kind);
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
    // Root graphs on left, nested sub-graphs on right so @nodes arrows flow cleanly left -> right
    for (const it of items) {
      if ((it.nestedBy?.length ?? 0) > 0) {
        rightCol.push(it);
      } else {
        leftCol.push(it);
      }
    }
    // If left column is empty (e.g. cycle), move first back to left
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
