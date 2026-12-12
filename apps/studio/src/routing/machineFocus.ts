export type GraphVisualState = 'rest' | 'hover' | 'selected';

export type MachineAltFocusTarget = { kind: 'node'; id: string } | { kind: 'edge'; id: string };

export interface MachineFocusEdgeInput {
  id: string;
  source: string;
  target: string;
  busGroupId?: string;
}

export interface MachineAdjacencyFocusResult {
  kind: 'node' | 'edge';
  anchorId: string;
  nodes: Set<string>;
  edges: Set<string>;
  siblingBusEdges: Set<string>;
}

const STRUCTURAL_FRAME_IDS = new Set(['__machine_boundary__', '__parent_context__']);

export function resolveGraphVisualState(opts: {
  selected: boolean;
  hovered: boolean;
}): GraphVisualState {
  if (opts.selected) return 'selected';
  if (opts.hovered) return 'hover';
  return 'rest';
}

export function computeMachineAdjacencyFocus(
  target: MachineAltFocusTarget | null,
  edges: readonly MachineFocusEdgeInput[],
): MachineAdjacencyFocusResult | null {
  if (!target) return null;
  if (target.kind === 'node') {
    if (STRUCTURAL_FRAME_IDS.has(target.id)) return null;
    const nodes = new Set<string>([target.id]);
    const adjEdges = new Set<string>();
    for (const e of edges) {
      if (e.source === target.id || e.target === target.id) {
        nodes.add(e.source);
        nodes.add(e.target);
        adjEdges.add(e.id);
      }
    }
    return {
      kind: 'node',
      anchorId: target.id,
      nodes,
      edges: adjEdges,
      siblingBusEdges: new Set<string>(),
    };
  }
  const hEdge = edges.find((e) => e.id === target.id);
  if (!hEdge) return null;
  const siblingBusEdges = new Set<string>();
  if (hEdge.busGroupId) {
    for (const e of edges) {
      if (e.id !== hEdge.id && e.busGroupId === hEdge.busGroupId) {
        siblingBusEdges.add(e.id);
      }
    }
  }
  return {
    kind: 'edge',
    anchorId: hEdge.id,
    nodes: new Set<string>([hEdge.source, hEdge.target]),
    edges: new Set<string>([hEdge.id]),
    siblingBusEdges,
  };
}
