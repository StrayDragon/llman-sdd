import { parseDeps } from './deps.ts';
import { collectActiveNodes, collectDeferredNodes, collectNodes, proposalFor } from './nodes.ts';
import {
  GraphError,
  type DepEdge,
  type GraphFsIo,
  type GraphNode,
  type ScopeKind,
} from './types.ts';

interface RelationMaps {
  depends: Map<string, string[]>;
  reverse: Map<string, string[]>;
  nodeSet: Set<string>;
}

function buildMaps(
  io: GraphFsIo,
  root: string,
  nodes: GraphNode[],
  maxScanDepth?: number,
): RelationMaps {
  const depends = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  const nodeSet = new Set<string>();
  for (const node of nodes) {
    nodeSet.add(node.id);
    if (!node.present) continue;
    for (const dep of parseDeps(proposalFor(io, root, node, maxScanDepth))) {
      depends.set(node.id, [...(depends.get(node.id) ?? []), dep]);
      reverse.set(dep, [...(reverse.get(dep) ?? []), node.id]);
    }
  }
  return { depends, reverse, nodeSet };
}

export function buildDefaultNodes(
  io: GraphFsIo,
  root: string,
  kinds: ScopeKind[],
  depth: number,
  maxScanDepth?: number,
): GraphNode[] {
  const nodes = collectNodes(io, root, kinds, maxScanDepth);
  if (depth <= 0) return nodes;

  const nodeIds = new Set(nodes.map((n) => n.id));
  const all = collectNodes(io, root, ['active', 'deferred'], maxScanDepth);
  const allMap = new Map(all.map((n) => [n.id, n]));

  let frontier = nodes.filter((n) => n.present).map((n) => n.id);
  for (let level = 0; level < depth && frontier.length > 0; level++) {
    const next: string[] = [];
    for (const id of frontier) {
      const node = allMap.get(id);
      if (node === undefined || !node.present) continue;
      for (const dep of parseDeps(proposalFor(io, root, node, maxScanDepth))) {
        if (nodeIds.has(dep)) continue;
        nodeIds.add(dep);
        next.push(dep);
        const existing = allMap.get(dep);
        if (existing !== undefined) nodes.push(existing);
        else nodes.push({ id: dep, present: false, status: 'missing' });
      }
    }
    frontier = next;
  }
  return nodes;
}

export function collectEdges(
  io: GraphFsIo,
  root: string,
  nodes: GraphNode[],
  maxScanDepth?: number,
): DepEdge[] {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: DepEdge[] = [];
  for (const node of nodes) {
    if (!node.present) continue;
    for (const dep of parseDeps(proposalFor(io, root, node, maxScanDepth))) {
      if (nodeIds.has(dep)) edges.push({ from: node.id, to: dep });
    }
  }
  return edges;
}

export function connectedComponents(nodeIds: string[], edges: DepEdge[]): string[][] {
  if (nodeIds.length === 0) return [];
  const parent = new Map<string, string>(nodeIds.map((id) => [id, id]));
  const find = (x: string): string => {
    let root = parent.get(x) ?? x;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    return root;
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const edge of edges) union(edge.from, edge.to);
  const groups = new Map<string, string[]>();
  for (const id of nodeIds) {
    const root = find(id);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  }
  return [...groups.values()].toSorted((a, b) => b.length - a.length);
}

/** Seed neighborhood: bidirectional BFS (depends_on + reverse) over active and deferred sets. */
export function buildSeedNeighborhood(
  io: GraphFsIo,
  root: string,
  seedId: string,
  maxDepth: number,
  maxScanDepth?: number,
): GraphNode[] {
  const resolved = resolveSeedId(io, root, seedId, maxScanDepth);
  const allNodes = collectNodes(io, root, ['active', 'deferred'], maxScanDepth);
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  if (!nodeMap.has(resolved)) {
    const prefix = resolved.split('-')[0] ?? '';
    const suggestions = [...nodeMap.keys()].filter((k) => k.startsWith(prefix));
    const hint = suggestions.length > 0 ? ` Did you mean: ${suggestions.join(', ')}?` : '';
    throw new GraphError(`change '${seedId}' not found.${hint}`);
  }
  const maps = buildMaps(io, root, allNodes, maxScanDepth);
  const visited = new Set<string>([resolved]);
  const queue: [string, number][] = [[resolved, 0]];
  while (queue.length > 0) {
    const [current, depth] = queue.shift() as [string, number];
    if (depth >= maxDepth) continue;
    const neighbors = [...(maps.depends.get(current) ?? []), ...(maps.reverse.get(current) ?? [])];
    for (const neighbor of neighbors) {
      if (maps.nodeSet.has(neighbor) && !visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push([neighbor, depth + 1]);
      }
    }
  }
  const result = [...visited]
    .filter((id) => nodeMap.has(id))
    .map((id) => nodeMap.get(id) as GraphNode);
  result.sort((a, b) => a.id.localeCompare(b.id));
  return result;
}

function resolveSeedId(io: GraphFsIo, root: string, seedId: string, maxScanDepth?: number): string {
  const active = collectActiveNodes(io, root, maxScanDepth).map((n) => n.id);
  if (active.includes(seedId)) return seedId;
  const deferred = collectDeferredNodes(io, root, maxScanDepth).map((n) => n.id);
  if (deferred.includes(seedId)) return seedId;
  const viaActivePrefix = active.filter((id) => id.startsWith(seedId));
  if (viaActivePrefix.length === 1) return viaActivePrefix[0] ?? seedId;
  const viaDeferredPrefix = deferred.filter((id) => id.startsWith(seedId));
  if (viaDeferredPrefix.length === 1) return viaDeferredPrefix[0] ?? seedId;
  return seedId;
}

function canonicalizeCycle(cycle: readonly string[]): string[] {
  const body = cycle.slice(0, -1);
  if (body.length <= 1) return [...cycle];
  let minIdx = 0;
  for (let i = 1; i < body.length; i++) {
    if ((body[i] as string).localeCompare(body[minIdx] as string) < 0) {
      minIdx = i;
    }
  }
  const rotated = [...body.slice(minIdx), ...body.slice(0, minIdx)];
  return [...rotated, rotated[0] as string];
}

/** Pure directed-graph cycle detection (3-color DFS), returning canonicalized cycle paths. */
export function detectDependencyCycles(
  nodes: readonly GraphNode[],
  edges: readonly DepEdge[],
): string[][] {
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adj.get(edge.from) ?? [];
    if (!list.includes(edge.to)) list.push(edge.to);
    adj.set(edge.from, list);
  }
  for (const list of adj.values()) list.sort((a, b) => a.localeCompare(b));

  const nodeIds = [...new Set(nodes.map((n) => n.id))].toSorted((a, b) => a.localeCompare(b));
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const stackPos = new Map<string, number>();
  const cycles: string[][] = [];
  const seen = new Set<string>();

  const dfs = (u: string): void => {
    color.set(u, 1);
    stackPos.set(u, stack.length);
    stack.push(u);

    for (const v of adj.get(u) ?? []) {
      const state = color.get(v) ?? 0;
      if (state === 1) {
        const start = stackPos.get(v);
        if (start !== undefined) {
          const canon = canonicalizeCycle([...stack.slice(start), v]);
          const key = canon.join(' -> ');
          if (!seen.has(key)) {
            seen.add(key);
            cycles.push(canon);
          }
        }
      } else if (state === 0) {
        dfs(v);
      }
    }

    stack.pop();
    stackPos.delete(u);
    color.set(u, 2);
  };

  for (const id of nodeIds) {
    if ((color.get(id) ?? 0) === 0) dfs(id);
  }
  return cycles;
}
