import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { buildDemoStudioWebDrafts } from '@llman-sdd/core';

import { renderMermaidDiagram } from '../../apps/studio/src/components/ChangeDagPanel.tsx';
import { anchorConfirmPopover } from '../../apps/studio/src/components/confirmPopoverAnchor.ts';
import { anchorPropertyPanel } from '../../apps/studio/src/components/propertyPanelAnchor.ts';
import {
  buildMetaPatch,
  isMetaPatchNoop,
  normalizeMetaDraftValue,
} from '../../apps/studio/src/components/propertyPanelCommit.ts';
import {
  buildExclusiveDomainGroups,
  layoutMainViewWithGroups,
} from '../../apps/studio/src/routing/domainGroups.ts';
import {
  countPolyObstacleHits,
  rectsOverlap,
  resolveLabelPosition,
  officialPathHitSamples,
  routeObstacleAwareEdge,
  type RectBox,
  type Segment2D,
} from '../../apps/studio/src/routing/obstacleRouter.ts';
import { createMachineSimulationSession } from '../../apps/studio/src/simulate/xstateCompiler.ts';

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectFiles(full));
    else if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('studio-web property draft & confirm popover anchors (r196, r197)', () => {
  test('property draft aggregates dirty fields and skips no-op patches', () => {
    expect(
      buildMetaPatch(['summary', 'bind', 'done'], {
        summary: ' 人类备注 ',
        bind: '',
        done: '完成标准',
      }),
    ).toEqual({ summary: '人类备注', bind: undefined, done: '完成标准' });
    expect(buildMetaPatch(['event', 'condition'], { event: '', condition: ' 金额>0 ' })).toEqual({
      event: '流转',
      condition: '金额>0',
    });
    expect(normalizeMetaDraftValue('event', '   ')).toBe('流转');
    expect(isMetaPatchNoop({ summary: 'x' }, { summary: 'x' })).toBe(true);
    expect(isMetaPatchNoop({ summary: 'x' }, { summary: 'y' })).toBe(false);
    expect(isMetaPatchNoop({ event: '流转' }, { event: '流转' })).toBe(true);
  });

  test('confirm popover prefers right, flips left, then below/above, and clamps inside the viewport', () => {
    const viewport = { width: 1440, height: 900 };
    const panel = { width: 320, height: 360 };
    const right = anchorConfirmPopover({
      anchor: { left: 100, top: 100, right: 180, bottom: 140 },
      panel,
      viewport,
    });
    expect(right.placement).toBe('right');
    expect(right.left).toBe(188);
    expect(right.top).toBe(100);

    const left = anchorConfirmPopover({
      anchor: { left: 1300, top: 100, right: 1380, bottom: 140 },
      panel,
      viewport,
    });
    expect(left.placement).toBe('left');
    expect(left.left).toBe(972);

    const below = anchorConfirmPopover({
      anchor: { left: 20, top: 100, right: 1400, bottom: 140 },
      panel,
      viewport,
    });
    expect(below.placement).toBe('below');
    expect(below.top).toBe(148);

    const above = anchorConfirmPopover({
      anchor: { left: 20, top: 700, right: 1400, bottom: 740 },
      panel,
      viewport,
    });
    expect(above.placement).toBe('above');
    expect(above.top).toBe(332);

    const clamped = anchorConfirmPopover({
      anchor: { left: 10, top: 10, right: 20, bottom: 20 },
      panel: { width: 320, height: 360 },
      viewport: { width: 300, height: 300 },
    });
    expect(clamped.placement).toBe('clamped');
    expect(clamped.left).toBe(12);
    expect(clamped.top).toBe(12);
  });
});

describe('studio-web frontend pure logic, routing axioms & pele smoke (r147, r148)', () => {
  test('obstacle-aware corridor router produces zero card hits & zero label overlaps', () => {
    const obstacles: RectBox[] = [
      { x1: 40, y1: 280, x2: 300, y2: 440 },
      { x1: 40, y1: 550, x2: 300, y2: 710 },
      { x1: 40, y1: 820, x2: 300, y2: 980 },
    ];
    const placedSegs: Segment2D[] = [];
    const placedLabels: RectBox[] = [];

    const routed = routeObstacleAwareEdge({
      sx: 170,
      sy: 200,
      tx: 170,
      ty: 1120,
      preset: 'bezier',
      obstacles,
      endpoints: { ax: 170, ay: 135, bx: 170, by: 1185, hwA: 128, hhA: 65, hwB: 128, hhB: 65 },
      placedSegments: placedSegs,
    });
    expect(countPolyObstacleHits(routed.samplePts, obstacles)).toBe(0);
    expect(routed.detoured).toBe(true);

    // Label repulsion ensures zero overlap between colliding label positions
    const l1 = resolveLabelPosition(500, 300, 110, 22, placedLabels, []);
    const l2 = resolveLabelPosition(500, 300, 110, 22, placedLabels, []);
    expect(
      rectsOverlap(
        { x1: l1.lx - 55, y1: l1.ly - 11, x2: l1.lx + 55, y2: l1.ly + 11 },
        { x1: l2.lx - 55, y1: l2.ly - 11, x2: l2.lx + 55, y2: l2.ly + 11 },
        0,
      ),
    ).toBe(false);

    // Manual drag offset overrides auto corridor smoothly
    const manual = routeObstacleAwareEdge({
      sx: 100,
      sy: 100,
      tx: 400,
      ty: 100,
      preset: 'bezier',
      manualOffset: { dx: 0, dy: -60 },
    });
    expect(manual.ly).toBeLessThan(100);

    const clear = routeObstacleAwareEdge({
      sx: 0,
      sy: 0,
      tx: 80,
      ty: 0,
      preset: 'bezier',
      obstacles: [{ x1: 200, y1: 200, x2: 260, y2: 260 }],
    });
    expect(clear.detoured).toBe(false);
  });

  test('drawn cubic/chord samples force a corridor when the visible path crosses a card', () => {
    const card: RectBox = { x1: 180, y1: 80, x2: 420, y2: 220 };
    const samples = officialPathHitSamples({
      sx: 50,
      sy: 40,
      tx: 520,
      ty: 280,
      sourcePos: 'bottom',
      targetPos: 'top',
      preset: 'bezier',
    });
    expect(countPolyObstacleHits(samples, [card])).toBeGreaterThan(0);
    const routed = routeObstacleAwareEdge({
      sx: 50,
      sy: 40,
      tx: 520,
      ty: 280,
      preset: 'bezier',
      obstacles: [card],
      hitSamples: samples,
      endpoints: { ax: 50, ay: 0, bx: 520, by: 320, hwA: 80, hhA: 40, hwB: 80, hhB: 40 },
    });
    expect(routed.detoured).toBe(true);
    expect(countPolyObstacleHits(routed.samplePts, [card])).toBe(0);
  });

  test('property panel anchors to the right of a node and stays inside the viewport (r179)', () => {
    const pos = anchorPropertyPanel({
      focus: { x: 200, y: 140, width: 160, height: 56 },
      viewport: { width: 1280, height: 800 },
      panel: { width: 300, height: 420 },
    });
    expect(pos.left).toBeGreaterThanOrEqual(360);
    expect(pos.left + 300).toBeLessThanOrEqual(1280);
    expect(pos.top + 420).toBeLessThanOrEqual(800);
    expect(pos.top).toBeGreaterThanOrEqual(0);
  });

  test('XState v6 compiler enforces guard switches and records microstep trace', () => {
    const [l1] = buildDemoStudioWebDrafts();
    const machine = l1!.current!;
    const sim = createMachineSimulationSession(machine);

    const uidOf = (name: string): string => machine.states.find((s) => s.name === name)!.uid;
    expect(sim.currentStateUid()).toBe(uidOf('启动与工作区就绪'));

    expect(sim.send('打开主视图或深链').transitioned).toBe(true);
    expect(sim.send('进入规格编辑').transitioned).toBe(true);
    expect(sim.send('打开世界线与对比').transitioned).toBe(true);
    expect(sim.currentStateUid()).toBe(uidOf('世界线与验收闭环'));

    // Guard '门禁全绿' defaults to false -> transition MUST be blocked
    const blocked = sim.send('校验通过保存变更');
    expect(blocked.transitioned).toBe(false);
    expect(sim.currentStateUid()).toBe(uidOf('世界线与验收闭环'));

    // Enable guard -> transition succeeds and appears in trace
    sim.setGuard('门禁全绿', true);
    const allowed = sim.send('校验通过保存变更');
    expect(allowed.transitioned).toBe(true);
    expect(sim.currentStateUid()).toBe(uidOf('写保护与保存变更'));
    expect(sim.getTrace().length).toBe(4);
    sim.stop();
  });

  test('reserved @xstate. condition names fail fast', () => {
    const [l1] = buildDemoStudioWebDrafts();
    const machine = l1!.current!;
    const reserved = {
      ...machine,
      transitions: machine.transitions.map((t, i) =>
        i === 0 ? { ...t, condition: '@xstate.not' } : t,
      ),
    };
    expect(() => createMachineSimulationSession(reserved)).toThrow('@xstate.not');
  });

  test('obsidianmd/pele renders Mermaid flowchart synchronously to SVG', () => {
    const res = renderMermaidDiagram(
      'flowchart TD\n  C1["domain-core"] --> C3["web-workbench"]\n  C3 --> C5["forest-tabs"]',
    );
    expect(res.error).toBeNull();
    expect(res.svg).toContain('<svg');
    expect(res.svg).toContain('</svg>');
  });

  test('Axiom 6 production purity: apps/studio/src has zero colorful emoji abuse and zero DEMO-SIM/placeholder UI strings', () => {
    const studioSrc = join(import.meta.dirname, '..', '..', 'apps', 'studio', 'src');
    const files = collectFiles(studioSrc);
    expect(files.length).toBeGreaterThan(5);
    const forbidden =
      /🌿|🤖|✅|🔴|🟡|⛔|📌|\[DEMO-SIM\]|槽位预留|RAG 语义 · 预留|window\.prompt\(/u;
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const m = forbidden.exec(content);
      if (m) violations.push(`${file}: found "${m[0]}"`);
    }
    expect(violations).toEqual([]);
  });

  test('Axiom 5 exclusive domain groups assign every spec at most once with non-overlapping bands', () => {
    const mockSpecs = [
      'spec-grammar',
      'spec-validation',
      'change-branching',
      'change-archive',
      'cli-surface',
      'cli-output',
      'init-templates',
      'skills-distribution',
      'studio-ir',
      'studio-workbench',
      'theorem-guard',
      'config-schema',
      'review-freeze',
      'monorepo-architecture',
    ].map((id) => ({
      id,
      title: id,
      file: `llmanspec/specs/${id}.feature`,
      kind: (id === 'studio-workbench' ? 'machine' : 'doc') as 'machine' | 'doc',
      hardness: 'tested' as const,
      ruleCount: 3,
      scenarioCount: 3,
      decisionTableCount: 0,
      machineKeys: [],
      summary: id,
      reqPreview: [],
      tags: [],
      stale: false,
    }));
    const { groups, ungroupedIds } = buildExclusiveDomainGroups(mockSpecs, new Set());
    expect(groups.length).toBe(7);
    expect(ungroupedIds.length).toBe(0);
    // Exclusive membership: every spec appears in exactly one group
    const seen = new Set<string>();
    for (const g of groups) {
      for (const m of g.memberIds) {
        expect(seen.has(m)).toBe(false);
        seen.add(m);
      }
    }
    expect(seen.size).toBe(mockSpecs.length);

    // Non-overlapping group frames
    const layout = layoutMainViewWithGroups(mockSpecs, groups, ungroupedIds, new Set(), {}, 'map');
    for (let i = 0; i < layout.groupBoxes.length; i += 1) {
      for (let j = i + 1; j < layout.groupBoxes.length; j += 1) {
        const a = layout.groupBoxes[i]!;
        const b = layout.groupBoxes[j]!;
        expect(
          rectsOverlap(
            { x1: a.x, y1: a.y, x2: a.x + a.width, y2: a.y + a.height },
            { x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height },
            0,
          ),
        ).toBe(false);
      }
    }
  });
});
