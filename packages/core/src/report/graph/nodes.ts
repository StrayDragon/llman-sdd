import { walkActiveChangeDirs } from '../../change/collect.ts';
import { CHANGES_DIR } from '../../change/lifecycle.ts';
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
      out.push({ id: name, present: true });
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
  if (!kinds.includes('active')) return [];
  return collectActiveNodes(io, root, maxScanDepth);
}

export function proposalFor(io: GraphFsIo, root: string, node: GraphNode): string {
  if (!node.present) return '';
  const changesDir = `${root}/${CHANGES_DIR}`;
  const found: string[] = [];
  walkActiveChangeDirs(io, changesDir, (dir, name) => {
    if (name === node.id) found.push(`${dir}/proposal.md`);
  });
  if (found.length === 0) return '';
  return io.readText(found[0] ?? '');
}
