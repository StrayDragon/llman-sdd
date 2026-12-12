import { describe, expect, test } from 'bun:test';

import {
  assignMacroEdgePorts,
  computeAdaptiveLaneSpacing,
  computeMacroEdgeLaneOffsets,
  extractPhysicalCorridors,
  type MacroRect,
} from '../../../apps/studio/src/routing/multiGraph.ts';
import {
  countPolyObstacleHits,
  rectsOverlap,
  resolveOnPathLabelPosition,
  routeMacroEdgesBatch,
  shortenMacroEdgeLabel,
  type Point2D,
  type RectBox,
} from '../../../apps/studio/src/routing/obstacleRouter.ts';

function pointToPolylineDist(pt: Point2D, poly: readonly Point2D[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length - 1; i += 1) {
    const a = poly[i]!;
    const b = poly[i + 1]!;
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const lenSq = vx * vx + vy * vy;
    const t =
      lenSq < 1e-6
        ? 0
        : Math.max(0, Math.min(1, ((pt[0] - a[0]) * vx + (pt[1] - a[1]) * vy) / lenSq));
    const px = a[0] + t * vx;
    const py = a[1] + t * vy;
    best = Math.min(best, Math.hypot(pt[0] - px, pt[1] - py));
  }
  return best;
}

describe('Studio macro routing: physical corridors, dynamic ports, Hanan A*, and on-path labels', () => {
  test('extracts real physical corridors and compresses lane spacing adaptively without touching card borders', () => {
    const rects: Record<string, MacroRect> = {
      r1c1: { x: 0, y: 0, w: 254, h: 158 },
      r1c2: { x: 286, y: 0, w: 254, h: 158 },
      r2c1: { x: 0, y: 190, w: 254, h: 158 },
      r2c2: { x: 286, y: 190, w: 254, h: 158 },
    };

    const corridors = extractPhysicalCorridors(rects);
    const xCorridor = corridors.find((c) => c.axis === 'x');
    const yCorridor = corridors.find((c) => c.axis === 'y');
    expect(xCorridor).toBeDefined();
    expect(yCorridor).toBeDefined();
    expect(xCorridor!.width).toBe(32);
    expect(yCorridor!.width).toBe(32);

    const wideDelta = computeAdaptiveLaneSpacing(120, 3, 14);
    expect(wideDelta).toBe(14);

    const narrowDelta = computeAdaptiveLaneSpacing(32, 4, 14);
    expect(narrowDelta).toBeGreaterThan(0);
    expect(narrowDelta).toBeLessThan(14);
    const halfSpan = ((4 - 1) / 2) * narrowDelta;
    expect(halfSpan).toBeLessThanOrEqual(32 / 2 - 8 + 1e-6);

    const offsets = computeMacroEdgeLaneOffsets(
      [
        { id: 'e1', source: 'r1c1', target: 'r2c1' },
        { id: 'e2', source: 'r1c2', target: 'r2c2' },
        { id: 'e3', source: 'r1c1', target: 'r2c2' },
      ],
      rects,
    );
    expect(offsets.get('e1')).not.toBe(offsets.get('e2'));
    expect(offsets.get('e2')).not.toBe(offsets.get('e3'));
    for (const val of offsets.values()) {
      expect(Math.abs(val)).toBeLessThanOrEqual(8 + 0.2);
    }
  });

  test('spreads multiple edges on the same card side across [22%, 78%] sorted by opposite center', () => {
    const rects: Record<string, MacroRect> = {
      hub: { x: 0, y: 200, w: 254, h: 158 },
      topTarget: { x: 360, y: 0, w: 254, h: 158 },
      midTarget: { x: 360, y: 200, w: 254, h: 158 },
      botTarget: { x: 360, y: 400, w: 254, h: 158 },
    };

    const { assignments, slotsByNode } = assignMacroEdgePorts(
      [
        { id: 'e-bot', source: 'hub', target: 'botTarget' },
        { id: 'e-top', source: 'hub', target: 'topTarget' },
        { id: 'e-mid', source: 'hub', target: 'midTarget' },
      ],
      rects,
    );

    const aTop = assignments.get('e-top')!;
    const aMid = assignments.get('e-mid')!;
    const aBot = assignments.get('e-bot')!;

    expect(aTop.sourceOffsetPct).toBe(22);
    expect(aMid.sourceOffsetPct).toBe(50);
    expect(aBot.sourceOffsetPct).toBe(78);
    expect(aTop.sourcePoint[1]).toBeLessThan(aMid.sourcePoint[1]);
    expect(aMid.sourcePoint[1]).toBeLessThan(aBot.sourcePoint[1]);

    expect(aTop.targetOffsetPct).toBe(50);
    expect(aTop.targetHandle).toBe('left-target');
    expect(slotsByNode.get('hub')?.length).toBe(3);
    expect(slotsByNode.get('topTarget')).toBeUndefined();
  });

  test('Hanan Grid A* batch router dodges all non-endpoint cards, separates co-corridor edges, and preserves manual bends', () => {
    const rects: Record<string, MacroRect> = {
      a: { x: 40, y: 40, w: 254, h: 158 },
      blocker: { x: 340, y: 40, w: 254, h: 158 },
      b: { x: 640, y: 40, w: 254, h: 158 },
      c: { x: 40, y: 260, w: 254, h: 158 },
      d: { x: 340, y: 260, w: 254, h: 158 },
      e: { x: 640, y: 260, w: 254, h: 158 },
    };
    const rawEdges = [
      { id: 'm1', source: 'a', target: 'b', label: '@req:r10 跨卡引用' },
      { id: 'm2', source: 'a', target: 'e', label: '@req:r11 对角契约' },
      { id: 'm3', source: 'c', target: 'b', label: '@req:r12 反向跨行' },
      { id: 'm4', source: 'c', target: 'e', label: '@req:r13 底层引用' },
    ];
    const { assignments } = assignMacroEdgePorts(rawEdges, rects);
    const batchInputs = rawEdges.map((e) => {
      const p = assignments.get(e.id)!;
      return {
        ...e,
        sourceSide: p.sourceSide,
        targetSide: p.targetSide,
        sourcePoint: p.sourcePoint,
        targetPoint: p.targetPoint,
      };
    });

    const routed = routeMacroEdgesBatch(batchInputs, rects);
    expect(routed.size).toBe(4);

    for (const e of rawEdges) {
      const res = routed.get(e.id)!;
      const nonEndpointObs: RectBox[] = Object.entries(rects)
        .filter(([id]) => id !== e.source && id !== e.target)
        .map(([, r]) => ({ x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h }));
      expect(countPolyObstacleHits(res.samplePts, nonEndpointObs)).toBe(0);
      expect(pointToPolylineDist([res.lx, res.ly], res.samplePts)).toBeLessThanOrEqual(2);
    }

    const r1 = routed.get('m1')!;
    const r4 = routed.get('m4')!;
    expect(r1.d).not.toBe(r4.d);

    const reversedRouted = routeMacroEdgesBatch([...batchInputs].reverse(), rects);
    for (const e of rawEdges) {
      expect(reversedRouted.get(e.id)?.lx).toBe(routed.get(e.id)?.lx);
      expect(reversedRouted.get(e.id)?.ly).toBe(routed.get(e.id)?.ly);
      expect(reversedRouted.get(e.id)?.d).toBe(routed.get(e.id)?.d);
    }

    const manualRouted = routeMacroEdgesBatch(
      [{ ...batchInputs[0]!, manualOffset: { dx: 40, dy: -30 } }],
      rects,
    );
    expect(manualRouted.get('m1')?.d).toContain('Q ');
  });

  test('on-path label solver stays strictly on the curve and falls back to short @req label under congestion', () => {
    const path: Point2D[] = [
      [0, 100],
      [400, 100],
    ];
    const placed: RectBox[] = [{ x1: 110, y1: 86, x2: 290, y2: 114 }];
    const obstacles: RectBox[] = [
      { x1: 20, y1: 86, x2: 105, y2: 114 },
      { x1: 295, y1: 86, x2: 380, y2: 114 },
    ];

    const res = resolveOnPathLabelPosition({
      samplePts: path,
      label: '引用 @req:r147 长规则标题描述文本',
      placedLabels: placed,
      obstacles,
    });

    expect(res.ly).toBe(100);
    expect(res.t).toBeGreaterThanOrEqual(0.22);
    expect(res.t).toBeLessThanOrEqual(0.78);
    expect(pointToPolylineDist([res.lx, res.ly], path)).toBeLessThanOrEqual(1);
    expect(shortenMacroEdgeLabel('引用 @req:r147 长规则标题描述文本')).toBe('@req:r147');

    const placedClean: RectBox[] = [];
    const l1 = resolveOnPathLabelPosition({
      samplePts: path,
      label: '@req:r1',
      placedLabels: placedClean,
      obstacles: [],
    });
    const l2 = resolveOnPathLabelPosition({
      samplePts: path,
      label: '@req:r2',
      placedLabels: placedClean,
      obstacles: [],
    });
    expect(rectsOverlap(l1.box, l2.box, 2)).toBe(false);
    expect(l1.ly).toBe(100);
    expect(l2.ly).toBe(100);
  });
});
