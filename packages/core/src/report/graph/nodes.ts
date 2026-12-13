import { walkActiveChangeDirs } from '../../change/collect.ts';
import { CHANGES_DEFERRED_DIR, CHANGES_DIR } from '../../change/lifecycle.ts';
import type { GraphFsIo, GraphNode, ScopeKind } from './types.ts';

/** Active nodes: dirs (recursively, depth-limited) with a proposal.md (r58). */
export function collectActiveNodes(
  io: GraphFsIo,
  root: string,
  maxScanDepth?: number,
): GraphNode[] {
  const out: GraphNode[] = [];
  walkActiveChangeDirs(
    io,
    `${root}/${CHANGES_DIR}`,
    (_dir, name) => {
      out.push({ id: name, present: true, status: 'active' });
    },
    { maxScanDepth },
  );
  return out;
}

/** Deferred nodes: dirs under llmanspec/changes_deferred/ with a proposal.md. */
export function collectDeferredNodes(
  io: GraphFsIo,
  root: string,
  maxScanDepth?: number,
): GraphNode[] {
  const out: GraphNode[] = [];
  walkActiveChangeDirs(
    io,
    `${root}/${CHANGES_DEFERRED_DIR}`,
    (_dir, name) => {
      out.push({ id: name, present: true, status: 'deferred' });
    },
    { maxScanDepth },
  );
  return out;
}

export function collectNodes(
  io: GraphFsIo,
  root: string,
  kinds: ScopeKind[],
  maxScanDepth?: number,
): GraphNode[] {
  const out: GraphNode[] = [];
  const seen = new Set<string>();
  if (kinds.includes('active')) {
    for (const node of collectActiveNodes(io, root, maxScanDepth)) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
    }
  }
  if (kinds.includes('deferred')) {
    for (const node of collectDeferredNodes(io, root, maxScanDepth)) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
    }
  }
  return out;
}

export function proposalFor(
  io: GraphFsIo,
  root: string,
  node: GraphNode,
  maxScanDepth?: number,
): string {
  if (!node.present) return '';
  const baseDir = node.status === 'deferred' ? CHANGES_DEFERRED_DIR : CHANGES_DIR;
  const changesDir = `${root}/${baseDir}`;
  const found: string[] = [];
  walkActiveChangeDirs(
    io,
    changesDir,
    (dir, name) => {
      if (name === node.id) found.push(`${dir}/proposal.md`);
    },
    { maxScanDepth },
  );
  if (found.length === 0) return '';
  return io.readText(found[0] ?? '');
}
