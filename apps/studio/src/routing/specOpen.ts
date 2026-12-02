import type { SpecIndexItem } from '@llman-sdd/core/studio';

/** Demo: machine and flow cards open the graph canvas; decision/doc open the rule table. */
export function specOpensOnGraphCanvas(spec: Pick<SpecIndexItem, 'kind' | 'machineKeys'>): boolean {
  return (
    (spec.kind === 'machine' || spec.kind === 'flow' || spec.kind === 'composite') &&
    spec.machineKeys.length > 0
  );
}

/**
 * Pick the graph behind 「进入 Tab」.
 * Flow cards must open a flow graph even when a leftover draft omitted `graphKind`
 * (stale machines report undefined, not `'flow'`).
 */
export function primaryMachineKey(
  spec: Pick<SpecIndexItem, 'id' | 'kind' | 'machineKeys'>,
  graphKindOf?: (machineKey: string) => 'machine' | 'flow' | undefined,
  exists?: (machineKey: string) => boolean,
): string | undefined {
  const pool = exists ? spec.machineKeys.filter(exists) : spec.machineKeys;
  const keys = pool.length > 0 ? pool : spec.machineKeys;
  if (spec.kind === 'flow') {
    const taggedFlow = keys.find((k) => graphKindOf?.(k) === 'flow');
    if (taggedFlow) return taggedFlow;
    const notExplicitMachine = keys.find((k) => graphKindOf?.(k) !== 'machine');
    if (notExplicitMachine) return notExplicitMachine;
    if (keys.length > 1) return keys.at(-1);
  }
  if (spec.kind === 'machine') {
    const taggedMachine = keys.find((k) => graphKindOf?.(k) === 'machine');
    if (taggedMachine) return taggedMachine;
  }
  const prefixed = keys.find((k) => k.startsWith(`${spec.id}/`));
  return prefixed ?? keys[0];
}

/** Display dialect: honor IR graphKind; if a leftover draft dropped it, inherit the forest card kind. */
export function canvasGraphKind(
  machineGraphKind: 'machine' | 'flow' | undefined,
  specKind?: SpecIndexItem['kind'],
): 'machine' | 'flow' {
  if (machineGraphKind === 'flow' || machineGraphKind === 'machine') return machineGraphKind;
  return specKind === 'flow' ? 'flow' : 'machine';
}

/** Demo marquee: AABB overlap against screen rects (partial hit, not fully-contained). */
export function marqueeOverlaps(
  box: { x1: number; y1: number; x2: number; y2: number },
  rect: { left: number; top: number; right: number; bottom: number },
): boolean {
  const x1 = Math.min(box.x1, box.x2);
  const y1 = Math.min(box.y1, box.y2);
  const x2 = Math.max(box.x1, box.x2);
  const y2 = Math.max(box.y1, box.y2);
  return !(rect.right < x1 || rect.left > x2 || rect.bottom < y1 || rect.top > y2);
}
