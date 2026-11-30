import { describe, expect, test } from 'bun:test';

import {
  canvasGraphKind,
  marqueeOverlaps,
  primaryMachineKey,
  specOpensOnGraphCanvas,
} from '../../../apps/studio/src/routing/specOpen.ts';

describe('spec open routing (demo: machine/flow → canvas, doc/decision → table)', () => {
  test('flow cards with extracted machines open the graph canvas, not the rule table', () => {
    expect(
      specOpensOnGraphCanvas({
        kind: 'flow',
        machineKeys: ['studio-web/r143/Studio Web 主态流转'],
      }),
    ).toBe(true);
    expect(specOpensOnGraphCanvas({ kind: 'machine', machineKeys: ['cli/r1/x'] })).toBe(true);
    expect(specOpensOnGraphCanvas({ kind: 'doc', machineKeys: [] })).toBe(false);
    expect(specOpensOnGraphCanvas({ kind: 'decision', machineKeys: [] })).toBe(false);
    expect(specOpensOnGraphCanvas({ kind: 'flow', machineKeys: [] })).toBe(false);
  });

  test('primary machine key prefers the host capability prefix', () => {
    expect(
      primaryMachineKey({
        id: 'studio-web',
        kind: 'machine',
        machineKeys: ['nested/r1/sub', 'studio-web/r143/Studio Web 主态流转'],
      }),
    ).toBe('studio-web/r143/Studio Web 主态流转');
  });

  test('flow-kind cards prefer a flow graph when both dialects exist', () => {
    const kinds: Record<string, 'machine' | 'flow'> = {
      'studio-web/r143/Studio Web 主态流转': 'machine',
      'studio-web/r185/哈希过期谁赢': 'flow',
    };
    expect(
      primaryMachineKey(
        {
          id: 'studio-web',
          kind: 'flow',
          machineKeys: ['studio-web/r143/Studio Web 主态流转', 'studio-web/r185/哈希过期谁赢'],
        },
        (k) => kinds[k],
      ),
    ).toBe('studio-web/r185/哈希过期谁赢');
  });

  test('flow cards skip keys that have no live IR so 进入 Tab never opens an empty canvas', () => {
    expect(
      primaryMachineKey(
        {
          id: 'studio-web',
          kind: 'flow',
          machineKeys: [
            'studio-web/r143/Studio Web 主态流转',
            'studio-web/r185/单人四步与 Studio 微调',
          ],
        },
        (k) => (k.includes('r143') ? 'machine' : undefined),
        (k) => k.includes('r185'),
      ),
    ).toBe('studio-web/r185/单人四步与 Studio 微调');
  });

  test('flow cards skip explicit machines when leftover draft omitted graphKind', () => {
    const kinds: Record<string, 'machine' | 'flow' | undefined> = {
      'studio-web/r143/Studio Web 主态流转': 'machine',
      'studio-web/r185/单人四步与 Studio 微调': undefined,
    };
    expect(
      primaryMachineKey(
        {
          id: 'studio-web',
          kind: 'flow',
          machineKeys: [
            'studio-web/r143/Studio Web 主态流转',
            'studio-web/r185/单人四步与 Studio 微调',
          ],
        },
        (k) => kinds[k],
      ),
    ).toBe('studio-web/r185/单人四步与 Studio 微调');
  });

  test('canvas dialect inherits forest kind when leftover IR dropped graphKind', () => {
    expect(canvasGraphKind('flow')).toBe('flow');
    expect(canvasGraphKind('machine', 'flow')).toBe('machine');
    expect(canvasGraphKind(undefined, 'flow')).toBe('flow');
    expect(canvasGraphKind(undefined, 'machine')).toBe('machine');
  });

  test('marquee uses partial overlap like the demo hit-test', () => {
    const box = { x1: 10, y1: 10, x2: 40, y2: 40 };
    expect(marqueeOverlaps(box, { left: 30, top: 30, right: 80, bottom: 80 })).toBe(true);
    expect(marqueeOverlaps(box, { left: 50, top: 50, right: 80, bottom: 80 })).toBe(false);
  });
});
