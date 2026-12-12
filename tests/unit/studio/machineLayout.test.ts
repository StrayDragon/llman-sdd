import { describe, expect, test } from 'bun:test';

import type { StudioMachineIR } from '@llman-sdd/core/studio';

import { computeMachineLayout } from '../../../apps/studio/src/routing/machineLayout.ts';
import {
  countPolyObstacleHits,
  routeObstacleAwareEdge,
  type RectBox,
} from '../../../apps/studio/src/routing/obstacleRouter.ts';

function makeChainMachine(count: number): StudioMachineIR {
  const states = Array.from({ length: count }, (_, i) => ({
    uid: 's' + String(i + 1),
    name: 'State ' + String(i + 1),
  }));
  const transitions = Array.from({ length: count - 1 }, (_, i) => ({
    uid: 'e' + String(i + 1),
    fromUid: 's' + String(i + 1),
    toUid: 's' + String(i + 2),
    event: 'next_' + String(i + 1),
  }));
  return {
    machineKey: 'demo#chain',
    capability: 'demo',
    reqId: 'r1',
    ruleTitle: 'Chain',
    scenarioName: 'Chain flow',
    graphKind: 'flow',
    initialStateUid: 's1',
    columns: { source: '前置步骤', label: '分支动作', target: '后续步骤' },
    states,
    transitions,
  };
}

describe('Studio machineLayout & corridor laneOffset routing', () => {
  test('computeMachineLayout supports LR vs TB orientation', () => {
    const m = makeChainMachine(3);
    const lr = computeMachineLayout(m, { direction: 'LR', maxNodesPerLine: null });
    expect(lr.s2!.x).toBeGreaterThan(lr.s1!.x);
    expect(lr.s3!.x).toBeGreaterThan(lr.s2!.x);
    expect(lr.s1!.y).toBe(lr.s2!.y);

    const tb = computeMachineLayout(m, { direction: 'TB', maxNodesPerLine: null });
    expect(tb.s2!.y).toBeGreaterThan(tb.s1!.y);
    expect(tb.s3!.y).toBeGreaterThan(tb.s2!.y);
    expect(tb.s1!.x).toBe(tb.s2!.x);
  });

  test('computeMachineLayout wraps long chains in serpentine bands when maxNodesPerLine is set', () => {
    const m = makeChainMachine(6);
    const wrappedLr = computeMachineLayout(m, { direction: 'LR', maxNodesPerLine: 4 });
    expect(wrappedLr.s4!.x).toBeGreaterThan(wrappedLr.s1!.x);
    expect(wrappedLr.s5!.y).toBeGreaterThan(wrappedLr.s4!.y);
    expect(wrappedLr.s6!.x).toBeLessThan(wrappedLr.s5!.x);

    const wrappedTb = computeMachineLayout(m, { direction: 'TB', maxNodesPerLine: 4 });
    expect(wrappedTb.s4!.y).toBeGreaterThan(wrappedTb.s1!.y);
    expect(wrappedTb.s5!.x).toBeGreaterThan(wrappedTb.s4!.x);
    expect(wrappedTb.s6!.y).toBeLessThan(wrappedTb.s5!.y);
  });

  test('routeObstacleAwareEdge applies distinct laneOffset corridors with zero obstacle hits', () => {
    const obstacles: RectBox[] = [{ x1: 200, y1: 260, x2: 360, y2: 360 }];
    const laneNeg = routeObstacleAwareEdge({
      sx: 100,
      sy: 100,
      tx: 500,
      ty: 200,
      preset: 'smoothstep',
      laneOffset: -14,
      obstacles,
    });
    const lanePos = routeObstacleAwareEdge({
      sx: 100,
      sy: 100,
      tx: 500,
      ty: 200,
      preset: 'smoothstep',
      laneOffset: 14,
      obstacles,
    });
    expect(laneNeg.detoured).toBe(true);
    expect(lanePos.detoured).toBe(true);
    expect(laneNeg.d).not.toBe(lanePos.d);
    expect(countPolyObstacleHits(laneNeg.samplePts, obstacles)).toBe(0);
    expect(countPolyObstacleHits(lanePos.samplePts, obstacles)).toBe(0);
  });
});
