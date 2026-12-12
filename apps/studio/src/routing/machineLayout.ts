/**
 * Pure deterministic Sugiyama-inspired layered layout for State Machine & Flow views.
 * Supports LR / TB orientation, barycenter crossing minimization, and serpentine wrapping
 * when a long chain exceeds `maxNodesPerLine`.
 */
import type { StudioMachineIR } from '@llman-sdd/core/studio';

export type MachineLayoutDirection = 'LR' | 'TB';
export type MachineMaxPerLine = null | 4 | 5 | 6;

export interface MachineLayoutOptions {
  direction?: MachineLayoutDirection;
  maxNodesPerLine?: MachineMaxPerLine;
}

export function computeMachineLayout(
  machine: StudioMachineIR,
  options?: MachineLayoutOptions,
): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  if (machine.states.length === 0) return out;

  const direction: MachineLayoutDirection = options?.direction ?? 'LR';
  const maxPerLine: MachineMaxPerLine = options?.maxNodesPerLine ?? null;

  const initUid =
    machine.initialStateUid ?? machine.transitions[0]?.fromUid ?? machine.states[0]!.uid;

  const depthOf = new Map<string, number>([[initUid, 0]]);
  const queue: string[] = [initUid];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const d = depthOf.get(cur) ?? 0;
    for (const tr of machine.transitions) {
      if (tr.fromUid === cur && !depthOf.has(tr.toUid)) {
        depthOf.set(tr.toUid, d + 1);
        queue.push(tr.toUid);
      }
    }
  }
  const maxDepth = Math.max(0, ...depthOf.values());
  for (const s of machine.states) {
    if (!depthOf.has(s.uid)) depthOf.set(s.uid, maxDepth + 1);
  }

  const byRank = new Map<number, string[]>();
  const origIndex = new Map<string, number>();
  machine.states.forEach((s, idx) => {
    origIndex.set(s.uid, idx);
    const rank = depthOf.get(s.uid) ?? 0;
    const list = byRank.get(rank) ?? [];
    list.push(s.uid);
    byRank.set(rank, list);
  });

  const ranksSorted = [...byRank.keys()].toSorted((a, b) => a - b);

  const orderWithinRank = (rankIdx: number, neighborRankIdx: number, incoming: boolean): void => {
    const rankKey = ranksSorted[rankIdx];
    const neighborKey = ranksSorted[neighborRankIdx];
    if (rankKey === undefined || neighborKey === undefined) return;
    const nodes = byRank.get(rankKey);
    const neighbors = byRank.get(neighborKey);
    if (!nodes || !neighbors || nodes.length <= 1) return;

    const neighborPos = new Map<string, number>();
    neighbors.forEach((uid, i) => neighborPos.set(uid, i));

    const scoreOf = (uid: string): number => {
      let sum = 0;
      let cnt = 0;
      for (const tr of machine.transitions) {
        const other = incoming
          ? tr.toUid === uid
            ? tr.fromUid
            : null
          : tr.fromUid === uid
            ? tr.toUid
            : null;
        if (!other) continue;
        const pos = neighborPos.get(other);
        if (pos !== undefined) {
          sum += pos;
          cnt += 1;
        }
      }
      if (cnt === 0) return origIndex.get(uid) ?? 0;
      return sum / cnt;
    };

    nodes.sort((a, b) => {
      const diff = scoreOf(a) - scoreOf(b);
      if (Math.abs(diff) > 1e-6) return diff;
      return (origIndex.get(a) ?? 0) - (origIndex.get(b) ?? 0);
    });
  };

  for (let sweep = 0; sweep < 2; sweep += 1) {
    for (let i = 1; i < ranksSorted.length; i += 1) {
      orderWithinRank(i, i - 1, true);
    }
    for (let i = ranksSorted.length - 2; i >= 0; i -= 1) {
      orderWithinRank(i, i + 1, false);
    }
  }

  interface VisualRank {
    uids: string[];
    attachedToHub?: string;
  }
  const visualRanks: VisualRank[] = [];
  for (let i = 0; i < ranksSorted.length; i += 1) {
    const rank = ranksSorted[i]!;
    const uids = byRank.get(rank)!;
    const prevRank = i > 0 ? ranksSorted[i - 1]! : -1;
    const prevUids = prevRank >= 0 ? (byRank.get(prevRank) ?? []) : [];
    const hubUid = prevUids.length === 1 ? prevUids[0]! : null;
    const allLoopBackToHub =
      direction === 'LR' &&
      maxPerLine === null &&
      hubUid !== null &&
      uids.length === 2 &&
      uids.every((u) => machine.transitions.some((t) => t.fromUid === u && t.toUid === hubUid));

    if (allLoopBackToHub && hubUid) {
      visualRanks.push({ uids, attachedToHub: hubUid });
    } else {
      visualRanks.push({ uids });
    }
  }

  const primaryRanks = visualRanks.filter((r) => !r.attachedToHub);
  const wrapLimit =
    maxPerLine !== null && maxPerLine >= 2 && primaryRanks.length > maxPerLine ? maxPerLine : null;

  if (direction === 'LR') {
    const colStep = 335;
    const rowStep = 195;
    const baseCenterY = 270;

    if (wrapLimit === null) {
      let visualCol = 0;
      for (const vr of visualRanks) {
        if (vr.attachedToHub && out[vr.attachedToHub]) {
          const hubX = out[vr.attachedToHub]!.x;
          out[vr.uids[0]!] = { x: hubX, y: baseCenterY - rowStep };
          out[vr.uids[1]!] = { x: hubX, y: baseCenterY + rowStep };
          continue;
        }
        const x = 140 + visualCol * colStep;
        const totalH = (vr.uids.length - 1) * rowStep;
        vr.uids.forEach((uid, idx) => {
          out[uid] = { x, y: Math.round(baseCenterY - totalH / 2 + idx * rowStep) };
        });
        visualCol += 1;
      }
      return out;
    }

    const bandCount = Math.ceil(primaryRanks.length / wrapLimit);
    let cursorY = 120;
    for (let b = 0; b < bandCount; b += 1) {
      const slice = primaryRanks.slice(b * wrapLimit, (b + 1) * wrapLimit);
      const maxNodesInBand = Math.max(1, ...slice.map((r) => r.uids.length));
      const bandHeight = Math.max(1, maxNodesInBand) * rowStep;
      const bandCenterY = cursorY + bandHeight / 2;
      const reversed = b % 2 === 1;

      slice.forEach((vr, idxInBand) => {
        const colIdx = reversed ? wrapLimit - 1 - idxInBand : idxInBand;
        const x = 140 + colIdx * colStep;
        const totalH = (vr.uids.length - 1) * rowStep;
        vr.uids.forEach((uid, nIdx) => {
          out[uid] = { x, y: Math.round(bandCenterY - totalH / 2 + nIdx * rowStep) };
        });
      });

      cursorY += bandHeight + 110;
    }
    return out;
  }

  const rowStep = 195;
  const colStep = 265;
  const baseCenterX = 460;

  if (wrapLimit === null) {
    primaryRanks.forEach((vr, rowIdx) => {
      const y = 110 + rowIdx * rowStep;
      const totalW = (vr.uids.length - 1) * colStep;
      vr.uids.forEach((uid, idx) => {
        out[uid] = { x: Math.round(baseCenterX - totalW / 2 + idx * colStep), y };
      });
    });
    return out;
  }

  const bandCount = Math.ceil(primaryRanks.length / wrapLimit);
  let cursorX = 140;
  for (let b = 0; b < bandCount; b += 1) {
    const slice = primaryRanks.slice(b * wrapLimit, (b + 1) * wrapLimit);
    const maxNodesInBand = Math.max(1, ...slice.map((r) => r.uids.length));
    const bandWidth = Math.max(1, maxNodesInBand) * colStep;
    const bandCenterX = cursorX + bandWidth / 2;
    const reversed = b % 2 === 1;

    slice.forEach((vr, idxInBand) => {
      const rowIdx = reversed ? wrapLimit - 1 - idxInBand : idxInBand;
      const y = 110 + rowIdx * rowStep;
      const totalW = (vr.uids.length - 1) * colStep;
      vr.uids.forEach((uid, nIdx) => {
        out[uid] = { x: Math.round(bandCenterX - totalW / 2 + nIdx * colStep), y };
      });
    });

    cursorX += bandWidth + 110;
  }
  return out;
}
