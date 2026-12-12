import { describe, expect, test } from 'bun:test';

import {
  contrastRatio,
  MIN_NON_TEXT_CONTRAST,
  STUDIO_CONTRAST_PALETTES,
} from '../../../apps/studio/src/ergonomics/contrast.js';
import {
  hashEdgeColorIndex,
  MACHINE_EDGE_INK_PALETTE,
  routeMachineEdgesBatch,
} from '../../../apps/studio/src/routing/machineEdgeRouter.js';
import {
  estimateEdgeLabelWidth,
  type Point2D,
  type RectBox,
  rectsOverlap,
  segIntersectsRect,
} from '../../../apps/studio/src/routing/obstacleRouter.js';

function distPointToSeg(px: number, py: number, a: Point2D, b: Point2D): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - a[0], py - a[1]);
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / lenSq));
  return Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t));
}

function distPointToPolyline(px: number, py: number, poly: readonly Point2D[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < poly.length; i += 1) {
    best = Math.min(best, distPointToSeg(px, py, poly[i - 1]!, poly[i]!));
  }
  return best;
}

describe('routeMachineEdgesBatch (state machine & flow clarity)', () => {
  const skillsNodes: Record<string, RectBox> = {
    uninjected: { x1: 40, y1: 280, x2: 236, y2: 332 },
    injected: { x1: 375, y1: 280, x2: 571, y2: 332 },
    behind: { x1: 710, y1: 60, x2: 906, y2: 112 },
    missing: { x1: 710, y1: 255, x2: 906, y2: 307 },
    ahead: { x1: 710, y1: 450, x2: 906, y2: 502 },
    ready: { x1: 710, y1: 645, x2: 906, y2: 697 },
    keepOld: { x1: 1045, y1: 140, x2: 1241, y2: 192 },
    noSkills: { x1: 1045, y1: 335, x2: 1241, y2: 387 },
    blocked: { x1: 1045, y1: 530, x2: 1241, y2: 582 },
  };

  const skillsEdges = [
    {
      id: 'e1',
      from: 'uninjected',
      to: 'injected',
      label: 'repo-root 实例运行 init',
      eventKey: 'repo-root 实例运行 init',
    },
    {
      id: 'e2',
      from: 'injected',
      to: 'behind',
      label: 'CLI 版本递增 (主次变化)',
      eventKey: 'CLI 版本递增 (主次变化)',
    },
    {
      id: 'e3',
      from: 'injected',
      to: 'missing',
      label: '技能目录被删除',
      eventKey: '技能目录被删除',
    },
    {
      id: 'e4',
      from: 'injected',
      to: 'ahead',
      label: 'CLI 版本回退 (技能超前)',
      eventKey: 'CLI 版本回退 (技能超前)',
    },
    {
      id: 'e5',
      from: 'injected',
      to: 'ready',
      label: '主次版本一致且无异常',
      eventKey: '主次版本一致且无异常',
    },
    { id: 'e6', from: 'behind', to: 'keepOld', label: '暂不更新', eventKey: '暂不更新' },
    { id: 'e7', from: 'missing', to: 'noSkills', label: '接受降级运行', eventKey: '接受降级运行' },
    { id: 'e8', from: 'ahead', to: 'blocked', label: '暂不处理', eventKey: '暂不处理' },
    { id: 'b1', from: 'behind', to: 'injected', label: 'init --update', eventKey: 'init --update' },
    {
      id: 'b2',
      from: 'missing',
      to: 'injected',
      label: 'init --update',
      eventKey: 'init --update',
    },
    {
      id: 'b3',
      from: 'ahead',
      to: 'injected',
      label: '升级 CLI 或 init --update 降级',
      eventKey: '升级 CLI 或 init --update 降级',
    },
  ];

  test('classifies back-edges, routes via outer/inter-row corridors, groups bus, and keeps labels on-path without overlap', () => {
    const res = routeMachineEdgesBatch({
      nodes: skillsNodes,
      edges: skillsEdges,
      direction: 'LR',
      preset: 'bezier',
    });

    expect(res.routes.size).toBe(skillsEdges.length);

    for (const id of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8']) {
      const r = res.routes.get(id)!;
      expect(r.isBackEdge).toBe(false);
      expect(r.sourceSide).toBe('right');
      expect(r.targetSide).toBe('left');
      expect(r.obstacleFree).toBe(true);
    }

    const b1 = res.routes.get('b1')!;
    const b2 = res.routes.get('b2')!;
    const b3 = res.routes.get('b3')!;
    expect(b1.isBackEdge).toBe(true);
    expect(b2.isBackEdge).toBe(true);
    expect(b3.isBackEdge).toBe(true);
    expect(b1.sourceSide).toBe('top');
    expect(b1.targetSide).toBe('top');
    expect(b2.sourceSide).toBe('top');
    expect(b2.targetSide).toBe('top');
    expect(b3.sourceSide).toBe('bottom');
    expect(b3.targetSide).toBe('bottom');
    expect(b1.obstacleFree).toBe(true);
    expect(b2.obstacleFree).toBe(true);
    expect(b3.obstacleFree).toBe(true);

    expect(b1.busGroupId).toBeDefined();
    expect(b1.busGroupId).toBe(b2.busGroupId);
    expect(b3.busGroupId).toBeUndefined();

    const injectedPorts = res.nodePorts.get('injected') ?? [];
    const rightPorts = injectedPorts.filter((p) => p.side === 'right' && p.type === 'source');
    expect(rightPorts.length).toBe(4);
    expect(rightPorts[0]!.pct).toBe(22);
    expect(rightPorts[3]!.pct).toBe(78);
    const leftPorts = injectedPorts.filter((p) => p.side === 'left' && p.type === 'target');
    expect(leftPorts.length).toBe(1);
    expect(leftPorts[0]!.pct).toBe(50);

    const labelBoxes: RectBox[] = [];
    const cardBoxes = Object.values(skillsNodes);
    for (const edge of skillsEdges) {
      const r = res.routes.get(edge.id)!;
      const dist = distPointToPolyline(r.lx, r.ly, r.polyline);
      expect(dist).toBeLessThanOrEqual(edge.id === 'e1' ? 56 : 2);
      const w = estimateEdgeLabelWidth(edge.label);
      const box: RectBox = { x1: r.lx - w / 2, y1: r.ly - 11, x2: r.lx + w / 2, y2: r.ly + 11 };
      for (const c of cardBoxes) {
        expect(rectsOverlap(box, c, 0)).toBe(false);
      }
      for (const prev of labelBoxes) {
        expect(rectsOverlap(box, prev, 0)).toBe(false);
      }
      labelBoxes.push(box);
    }
  });

  test('detours long-range forward edge around intermediate card cleanly', () => {
    const nodes: Record<string, RectBox> = {
      a: { x1: 40, y1: 200, x2: 236, y2: 252 },
      mid: { x1: 375, y1: 200, x2: 571, y2: 252 },
      c: { x1: 710, y1: 200, x2: 906, y2: 252 },
    };
    const res = routeMachineEdgesBatch({
      nodes,
      edges: [{ id: 'jump', from: 'a', to: 'c', label: '跳过中间态' }],
      direction: 'LR',
      preset: 'straight',
    });
    const r = res.routes.get('jump')!;
    expect(r.isBackEdge).toBe(false);
    expect(r.obstacleFree).toBe(true);
    expect(r.polyline.length).toBeGreaterThan(2);
  });

  test('supports TB direction with left/right outer back-edge corridors', () => {
    const nodes: Record<string, RectBox> = {
      s0: { x1: 200, y1: 40, x2: 396, y2: 92 },
      s1: { x1: 200, y1: 235, x2: 396, y2: 287 },
      s2: { x1: 200, y1: 430, x2: 396, y2: 482 },
    };
    const res = routeMachineEdgesBatch({
      nodes,
      edges: [
        { id: 'f1', from: 's0', to: 's1', label: '下一步' },
        { id: 'f2', from: 's1', to: 's2', label: '继续' },
        { id: 'bk', from: 's2', to: 's0', label: '重试' },
      ],
      direction: 'TB',
      preset: 'smoothstep',
    });
    const f1 = res.routes.get('f1')!;
    const bk = res.routes.get('bk')!;
    expect(f1.sourceSide).toBe('bottom');
    expect(f1.targetSide).toBe('top');
    expect(bk.isBackEdge).toBe(true);
    expect(['left', 'right']).toContain(bk.sourceSide);
    expect(bk.obstacleFree).toBe(true);
  });

  test('routes same-column bidirectional edges in LR and same-row edges in TB as parallel peer edges without hairpin bends', () => {
    const lrNodes: Record<string, RectBox> = {
      sim: { x1: 420, y1: 60, x2: 616, y2: 112 },
      edit: { x1: 420, y1: 240, x2: 616, y2: 292 },
      worldline: { x1: 420, y1: 420, x2: 616, y2: 472 },
      start: { x1: 80, y1: 240, x2: 276, y2: 292 },
    };
    const lrRes = routeMachineEdgesBatch({
      nodes: lrNodes,
      edges: [
        {
          id: 'toSim',
          from: 'edit',
          to: 'sim',
          fromLabel: '画布直编与草稿态',
          toLabel: '推演试跑态',
          label: '启动单步推演',
        },
        {
          id: 'exitSim',
          from: 'sim',
          to: 'edit',
          fromLabel: '推演试跑态',
          toLabel: '画布直编与草稿态',
          label: '退出推演',
        },
        {
          id: 'toWl',
          from: 'edit',
          to: 'worldline',
          fromLabel: '画布直编与草稿态',
          toLabel: '世界线与验收闭环',
          label: '打开世界线与对比',
        },
        {
          id: 'backEdit',
          from: 'worldline',
          to: 'edit',
          fromLabel: '世界线与验收闭环',
          toLabel: '画布直编与草稿态',
          label: '回到画布继续微调',
        },
        {
          id: 'trueBack',
          from: 'edit',
          to: 'start',
          fromLabel: '画布直编与草稿态',
          toLabel: '启动与工作区就绪',
          label: '切换工作区或标签',
        },
      ],
      direction: 'LR',
      preset: 'smoothstep',
    });

    const toSim = lrRes.routes.get('toSim')!;
    const exitSim = lrRes.routes.get('exitSim')!;
    const toWl = lrRes.routes.get('toWl')!;
    const backEdit = lrRes.routes.get('backEdit')!;
    const trueBack = lrRes.routes.get('trueBack')!;

    expect(toSim.isBackEdge).toBe(false);
    expect(toSim.sourceSide).toBe('top');
    expect(toSim.targetSide).toBe('bottom');
    expect(exitSim.isBackEdge).toBe(false);
    expect(exitSim.sourceSide).toBe('bottom');
    expect(exitSim.targetSide).toBe('top');

    expect(toWl.isBackEdge).toBe(false);
    expect(toWl.sourceSide).toBe('bottom');
    expect(toWl.targetSide).toBe('top');
    expect(backEdit.isBackEdge).toBe(false);
    expect(backEdit.sourceSide).toBe('top');
    expect(backEdit.targetSide).toBe('bottom');

    expect(trueBack.isBackEdge).toBe(true);
    expect(trueBack.sourceSide).toBe('top');
    expect(trueBack.targetSide).toBe('top');

    for (const pt of toSim.polyline) {
      expect(pt[1]).toBeGreaterThanOrEqual(lrNodes.sim!.y2 - 1);
      expect(pt[1]).toBeLessThanOrEqual(lrNodes.edit!.y1 + 1);
    }
    for (const pt of exitSim.polyline) {
      expect(pt[1]).toBeGreaterThanOrEqual(lrNodes.sim!.y2 - 1);
      expect(pt[1]).toBeLessThanOrEqual(lrNodes.edit!.y1 + 1);
    }
    expect(Math.abs(toSim.polyline[0]![0] - exitSim.polyline[0]![0])).toBeGreaterThan(40);

    const tbNodes: Record<string, RectBox> = {
      left: { x1: 60, y1: 200, x2: 256, y2: 252 },
      right: { x1: 380, y1: 200, x2: 576, y2: 252 },
    };
    const tbRes = routeMachineEdgesBatch({
      nodes: tbNodes,
      edges: [
        { id: 'lr', from: 'left', to: 'right', label: '向右' },
        { id: 'rl', from: 'right', to: 'left', label: '向左' },
      ],
      direction: 'TB',
      preset: 'smoothstep',
    });
    expect(tbRes.routes.get('lr')!.isBackEdge).toBe(false);
    expect(tbRes.routes.get('lr')!.sourceSide).toBe('right');
    expect(tbRes.routes.get('lr')!.targetSide).toBe('left');
    expect(tbRes.routes.get('rl')!.isBackEdge).toBe(false);
    expect(tbRes.routes.get('rl')!.sourceSide).toBe('left');
    expect(tbRes.routes.get('rl')!.targetSide).toBe('right');
  });

  test('outer-top back-edge path and label avoid boundary header pill extraObstacles', () => {
    const nodes: Record<string, RectBox> = {
      boot: { x1: 120, y1: 160, x2: 316, y2: 212 },
      nav: { x1: 420, y1: 160, x2: 616, y2: 212 },
    };
    const headerPill: RectBox = { x1: 76, y1: 92, x2: 490, y2: 120 };
    const res = routeMachineEdgesBatch({
      nodes,
      edges: [
        { id: 'fwd', from: 'boot', to: 'nav', label: '打开主视图或深链' },
        { id: 'ret', from: 'nav', to: 'boot', label: '切换工作区或标签' },
      ],
      direction: 'LR',
      preset: 'bezier',
      extraObstacles: [headerPill],
    });
    const ret = res.routes.get('ret')!;
    expect(ret.isBackEdge).toBe(true);
    expect(ret.obstacleFree).toBe(true);
    for (let i = 1; i < ret.polyline.length; i += 1) {
      expect(
        segIntersectsRect(
          ret.polyline[i - 1]![0],
          ret.polyline[i - 1]![1],
          ret.polyline[i]![0],
          ret.polyline[i]![1],
          headerPill,
        ),
      ).toBe(false);
    }
    const labelW = estimateEdgeLabelWidth('切换工作区或标签');
    const labelBox: RectBox = {
      x1: ret.lx - labelW / 2,
      y1: ret.ly - 11,
      x2: ret.lx + labelW / 2,
      y2: ret.ly + 11,
    };
    expect(rectsOverlap(labelBox, headerPill, 0)).toBe(false);
  });

  test('assigns WCAG-compliant architectural ink palette deterministically with bus unity and adjacent-port anti-collision', () => {
    expect(MACHINE_EDGE_INK_PALETTE.length).toBeGreaterThanOrEqual(6);
    expect(MACHINE_EDGE_INK_PALETTE.length).toBeLessThanOrEqual(8);
    const reserved = new Set(['#dc2626', '#15803d', '#2f54eb']);
    for (const hex of MACHINE_EDGE_INK_PALETTE) {
      expect(reserved.has(hex.toLowerCase())).toBe(false);
      expect(contrastRatio(hex, STUDIO_CONTRAST_PALETTES.linear.canvasBg)).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_CONTRAST,
      );
      expect(contrastRatio(hex, STUDIO_CONTRAST_PALETTES.washi.canvasBg)).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_CONTRAST,
      );
    }

    const busRes = routeMachineEdgesBatch({
      nodes: skillsNodes,
      edges: skillsEdges,
      direction: 'LR',
      preset: 'bezier',
    });
    const b1 = busRes.routes.get('b1')!;
    const b2 = busRes.routes.get('b2')!;
    expect(b1.busGroupId).toBeDefined();
    expect(b1.color).toBe(b2.color);
    expect(b1.colorIndex).toBe(b2.colorIndex);

    const nodes: Record<string, RectBox> = {
      src: { x1: 60, y1: 180, x2: 256, y2: 232 },
      t1: { x1: 420, y1: 80, x2: 616, y2: 132 },
      t2: { x1: 420, y1: 280, x2: 616, y2: 332 },
    };
    const targetIdx = hashEdgeColorIndex('S|T1|alpha');
    let collidingLabel = 'beta';
    for (let k = 0; k < 200; k += 1) {
      const cand = 'beta-' + String(k);
      if (hashEdgeColorIndex('S|T2|' + cand) === targetIdx) {
        collidingLabel = cand;
        break;
      }
    }
    expect(hashEdgeColorIndex('S|T2|' + collidingLabel)).toBe(targetIdx);

    const antiCollideRes = routeMachineEdgesBatch({
      nodes,
      edges: [
        { id: 'c1', from: 'src', to: 't1', fromLabel: 'S', toLabel: 'T1', label: 'alpha' },
        { id: 'c2', from: 'src', to: 't2', fromLabel: 'S', toLabel: 'T2', label: collidingLabel },
      ],
      direction: 'LR',
      preset: 'bezier',
    });
    const r1 = antiCollideRes.routes.get('c1')!;
    const r2 = antiCollideRes.routes.get('c2')!;
    expect(r1.color).not.toBe(r2.color);
    expect(r2.colorIndex).toBe((r1.colorIndex + 1) % MACHINE_EDGE_INK_PALETTE.length);

    const repeatRes = routeMachineEdgesBatch({
      nodes,
      edges: [
        { id: 'c1', from: 'src', to: 't1', fromLabel: 'S', toLabel: 'T1', label: 'alpha' },
        { id: 'c2', from: 'src', to: 't2', fromLabel: 'S', toLabel: 'T2', label: collidingLabel },
      ],
      direction: 'LR',
      preset: 'bezier',
    });
    expect(repeatRes.routes.get('c1')!.color).toBe(r1.color);
    expect(repeatRes.routes.get('c2')!.color).toBe(r2.color);
  });

  test('adapts back-edge path geometry across bezier, smoothstep, and straight presets', () => {
    const nodes: Record<string, RectBox> = {
      s0: { x1: 200, y1: 60, x2: 396, y2: 112 },
      s1: { x1: 200, y1: 260, x2: 396, y2: 312 },
      s2: { x1: 200, y1: 460, x2: 396, y2: 512 },
    };
    const edges = [
      { id: 'f1', from: 's0', to: 's1', label: '下一步' },
      { id: 'f2', from: 's1', to: 's2', label: '继续' },
      { id: 'bk', from: 's2', to: 's0', label: '返回重试' },
    ];
    const bez = routeMachineEdgesBatch({ nodes, edges, direction: 'TB', preset: 'bezier' });
    const orth = routeMachineEdgesBatch({ nodes, edges, direction: 'TB', preset: 'smoothstep' });
    const str = routeMachineEdgesBatch({ nodes, edges, direction: 'TB', preset: 'straight' });

    expect(bez.routes.get('bk')!.d).toContain(' C ');
    expect(bez.routes.get('bk')!.obstacleFree).toBe(true);
    expect(orth.routes.get('bk')!.d).toContain(' Q ');
    expect(orth.routes.get('bk')!.obstacleFree).toBe(true);
    expect(str.routes.get('bk')!.d).toContain(' L ');
    expect(str.routes.get('bk')!.d).not.toContain(' C ');
    expect(str.routes.get('bk')!.d).not.toContain(' Q ');
    expect(str.routes.get('bk')!.obstacleFree).toBe(true);
  });

  test('flips blocked back-edge to clear opposite corridor and never penetrates source/target cards across all presets', () => {
    const assertNoCardPenetrationAndValidPortDir = (
      nodes: Record<string, RectBox>,
      route: {
        from: string;
        to: string;
        sourceSide: 'top' | 'bottom' | 'left' | 'right';
        targetSide: 'top' | 'bottom' | 'left' | 'right';
        polyline: readonly Point2D[];
      },
    ) => {
      const poly = route.polyline;
      expect(poly.length).toBeGreaterThanOrEqual(2);
      const first = poly[0]!;
      const second = poly[1]!;
      const penult = poly[poly.length - 2]!;
      const last = poly[poly.length - 1]!;
      const checkOutward = (a: Point2D, b: Point2D, side: 'top' | 'bottom' | 'left' | 'right') => {
        if (side === 'top') expect(b[1]).toBeLessThan(a[1]);
        else if (side === 'bottom') expect(b[1]).toBeGreaterThan(a[1]);
        else if (side === 'left') expect(b[0]).toBeLessThan(a[0]);
        else expect(b[0]).toBeGreaterThan(a[0]);
      };
      checkOutward(first, second, route.sourceSide);
      checkOutward(last, penult, route.targetSide);

      const inset = (b: RectBox): RectBox => ({
        x1: b.x1 + 2,
        y1: b.y1 + 2,
        x2: b.x2 - 2,
        y2: b.y2 - 2,
      });
      const srcInner = inset(nodes[route.from]!);
      const tgtInner = inset(nodes[route.to]!);
      for (let i = 0; i < poly.length - 1; i += 1) {
        const a = poly[i]!;
        const b = poly[i + 1]!;
        expect(segIntersectsRect(a[0], a[1], b[0], b[1], srcInner)).toBe(false);
        expect(segIntersectsRect(a[0], a[1], b[0], b[1], tgtInner)).toBe(false);
      }
    };

    const worldlineNodes: Record<string, RectBox> = {
      open: { x1: 140, y1: 270, x2: 336, y2: 355 },
      view: { x1: 475, y1: 173, x2: 671, y2: 258 },
      usedFile: { x1: 475, y1: 368, x2: 671, y2: 453 },
      design: { x1: 810, y1: 240, x2: 1006, y2: 325 },
      agent4: { x1: 1145, y1: 270, x2: 1341, y2: 355 },
      conflict: { x1: 1480, y1: 270, x2: 1676, y2: 355 },
    };
    const worldlineEdges = [
      { id: 'e1', from: 'open', to: 'view', label: '无语义差' },
      { id: 'e2', from: 'open', to: 'usedFile', label: '有语义差' },
      { id: 'e3', from: 'view', to: 'design', label: '开始改图' },
      { id: 'e4', from: 'usedFile', to: 'design', label: '开始改图' },
      { id: 'e5', from: 'design', to: 'agent4', label: '生成Prompt' },
      { id: 'b1', from: 'agent4', to: 'usedFile', label: '磁盘更新且未改图' },
      { id: 'e6', from: 'agent4', to: 'conflict', label: '磁盘更新且已改图' },
      { id: 'b2', from: 'conflict', to: 'design', label: '做完了' },
    ];

    for (const preset of ['bezier', 'smoothstep', 'straight'] as const) {
      const res = routeMachineEdgesBatch({
        nodes: worldlineNodes,
        edges: worldlineEdges,
        direction: 'LR',
        preset,
      });
      const b1 = res.routes.get('b1')!;
      expect(b1.isBackEdge).toBe(true);
      expect(b1.sourceSide).toBe('bottom');
      expect(b1.targetSide).toBe('bottom');
      expect(b1.obstacleFree).toBe(true);
      for (const route of res.routes.values()) {
        assertNoCardPenetrationAndValidPortDir(worldlineNodes, route);
      }
    }

    const boxedNodes: Record<string, RectBox> = {
      target: { x1: 200, y1: 240, x2: 396, y2: 310 },
      blockTop: { x1: 200, y1: 120, x2: 396, y2: 190 },
      blockBottom: { x1: 200, y1: 360, x2: 396, y2: 430 },
      mid: { x1: 520, y1: 220, x2: 716, y2: 330 },
      src: { x1: 840, y1: 240, x2: 1036, y2: 310 },
    };
    const boxedRes = routeMachineEdgesBatch({
      nodes: boxedNodes,
      edges: [{ id: 'forced', from: 'src', to: 'target', label: '绕行回边' }],
      direction: 'LR',
      preset: 'bezier',
    });
    const forced = boxedRes.routes.get('forced')!;
    expect(forced.isBackEdge).toBe(true);
    expect(forced.obstacleFree).toBe(true);
    assertNoCardPenetrationAndValidPortDir(boxedNodes, forced);
  });
});
