import { type FsPort } from '../../util/fsPort.ts';
export type GraphFsIo = Pick<FsPort, 'exists' | 'readText' | 'listDir' | 'isDirectory'>;

export type GraphNodeStatus = 'active' | 'deferred' | 'missing';

export interface GraphNode {
  id: string;
  /** true = active or deferred directory on disk; false = missing dependency reference. */
  present: boolean;
  status: GraphNodeStatus;
}

export interface DepEdge {
  from: string;
  to: string;
}

export class GraphError extends Error {}

export type ScopeKind = 'active' | 'deferred';

export interface GraphOptions {
  scope?: string;
  depth?: number;
  seed?: string;
  /** r58: max recursion depth when scanning changes/ for proposals (default 8). */
  maxScanDepth?: number;
}

export interface GraphNodeIr {
  id: string;
  present: boolean;
  status: GraphNodeStatus;
}

export interface GraphEdgeIr {
  from: string;
  to: string;
}

export interface GraphDataIr {
  scope: string;
  nodes: GraphNodeIr[];
  edges: GraphEdgeIr[];
}
