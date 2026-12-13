import {
  buildDefaultNodes,
  buildSeedNeighborhood,
  collectEdges,
  detectDependencyCycles,
} from './analysis.ts';
import {
  GraphError,
  type DepEdge,
  type GraphDataIr,
  type GraphEdgeIr,
  type GraphFsIo,
  type GraphNode,
  type GraphNodeIr,
  type GraphOptions,
  type ScopeKind,
} from './types.ts';

export function parseScope(scope: string): ScopeKind[] {
  const kinds: ScopeKind[] = [];
  const add = (kind: ScopeKind): void => {
    if (!kinds.includes(kind)) kinds.push(kind);
  };
  for (const part of scope.split(',')) {
    const t = part.trim();
    if (t === 'active') add('active');
    else if (t === 'deferred') add('deferred');
    else if (t === 'all') {
      add('active');
      add('deferred');
    } else {
      throw new GraphError(`Unknown scope: '${t}'. Supported: active, deferred, all`);
    }
  }
  if (kinds.length === 0) throw new GraphError('Scope cannot be empty');
  return kinds;
}

export function resolveGraphNodesAndEdges(
  io: GraphFsIo,
  root: string,
  opts: GraphOptions = {},
): { scope: string; nodes: GraphNode[]; edges: DepEdge[] } {
  const scope = opts.scope ?? 'active';
  const kinds = parseScope(scope);

  const nodes =
    opts.seed !== undefined
      ? buildSeedNeighborhood(io, root, opts.seed, opts.depth ?? 1, opts.maxScanDepth)
      : buildDefaultNodes(io, root, kinds, opts.depth ?? 1, opts.maxScanDepth);
  const edges = nodes.length === 0 ? [] : collectEdges(io, root, nodes, opts.maxScanDepth);
  return { scope, nodes, edges };
}

/** Structured graph IR: same traversal graphMermaid renders. */
export function graphData(io: GraphFsIo, root: string, opts: GraphOptions = {}): GraphDataIr {
  const { scope, nodes, edges } = resolveGraphNodesAndEdges(io, root, opts);
  const irNodes: GraphNodeIr[] = nodes.map((n) => ({
    id: n.id,
    present: n.present,
    status: n.status,
  }));
  const irEdges: GraphEdgeIr[] = edges.map((e) => ({ from: e.from, to: e.to }));
  return { scope, nodes: irNodes, edges: irEdges };
}

/** Detect depends_on cycles within the selected scope or seed subgraph. */
export function graphCycles(io: GraphFsIo, root: string, opts: GraphOptions = {}): string[][] {
  const { nodes, edges } = resolveGraphNodesAndEdges(io, root, opts);
  return detectDependencyCycles(nodes, edges);
}
