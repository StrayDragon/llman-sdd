/**
 * Change dependency graph (peripheral-commands capability, r21/r30/r54):
 * scope parsing (active/deferred/all), connected component subgraphs,
 * conditional classDef, empty placeholder, bidirectional seed BFS, cycle
 * detection, and error paths. Pure: IO injected.
 */

export { GraphError, type GraphFsIo } from './graph/types.ts';
export type {
  GraphOptions,
  GraphNodeIr,
  GraphNodeStatus,
  GraphEdgeIr,
  GraphDataIr,
  ScopeKind,
} from './graph/types.ts';
export { parseDeps } from './graph/deps.ts';
export { detectDependencyCycles } from './graph/analysis.ts';
export { graphCycles, graphData, parseScope } from './graph/graphData.ts';
export {
  GRAPH_OUTPUT_MODES,
  graphHuman,
  graphMermaid,
  renderMermaidToHumanAscii,
  type GraphOutputMode,
} from './graph/render.ts';
