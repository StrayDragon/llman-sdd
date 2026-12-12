import { describe, expect, test } from 'bun:test';

import { buildForestGraph, parseCapability, type SpecIndexItem } from '@llman-sdd/core';

import {
  buildExclusiveDomainGroups,
  layoutMainViewWithGroups,
} from '../../../apps/studio/src/routing/domainGroups.ts';
import {
  ALL_LEGEND_KINDS,
  computeExpandedCapabilityLayout,
  computeLegendKindCounts,
  computeMacroEdgeLaneOffsets,
  formatKindBreakdown,
  isExpandableMultiGraph,
  legendFilterMode,
  pickMacroEdgeHandles,
  soloLegendKindFilter,
  specMatchesLegendFilter,
  toggleLegendKindFilter,
} from '../../../apps/studio/src/routing/multiGraph.ts';
import { specOpensOnGraphCanvas } from '../../../apps/studio/src/routing/specOpen.ts';

const COMPOSITE_FEATURE = `# language: zh-CN
功能: order-checkout

  @req:r1
  规则: 订单金额与库存基础校验
    下单金额必须大于零。

    场景: 校验金额
      假如 待提交订单
      当 提交订单
      那么 拒绝建单

  @req:r2
  规则: 订单结账主流程
    主流程。

    @flow
    场景大纲: 结账主流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 提交订单 | 通过 | 支付处理 |
        | 支付处理 | 退款 | 退款补偿 |

    @nodes
    场景大纲: 节点说明
      例子:
        | 节点 | 引用 |
        | 支付处理 | @req:r3 |
        | 退款补偿 | @req:r4 |

  @req:r3
  规则: 支付状态机
    支付状态流转。

    @state
    场景大纲: 支付单状态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 待支付 | 扣款 | 已支付 |

  @req:r4
  规则: 退款补偿子流程
    退款子流程。

    @flow
    场景大纲: 退款补偿流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 发起退款 | 成功 | [结束:已退款] |

  @req:r5
  规则: 风控放行决策表
    风控矩阵。

    @decision_table
    场景大纲: 风控判定矩阵
      例子:
        | 信用等级 | 金额 | 判定结果 |
        | 高 | 低 | 自动放行 |
        | 低 | 高 | 拦截拒绝 |

  @req:r6
  规则: 账单导出格式
    导出 UTF-8 CSV。
`;

const SINGLE_MACHINE_FEATURE = `# language: zh-CN
功能: inventory-service

  @req:inv1
  规则: 库存预占状态机
    库存预占与释放。

    @state
    场景大纲: 库存预占状态流转
      例子:
        | 当前 | 触发 | 目标 |
        | 可售 | 锁定 | 已预占 |
`;

describe('Studio multi-graph composite projection & L1 layout', () => {
  test('classifies mixed multi-graph capability as composite with nests/nestedBy and exact kindCounts', () => {
    const entries = [
      {
        fileName: 'llmanspec/specs/order-checkout.feature',
        doc: parseCapability(COMPOSITE_FEATURE, 'llmanspec/specs/order-checkout.feature'),
      },
      {
        fileName: 'llmanspec/specs/inventory-service.feature',
        doc: parseCapability(SINGLE_MACHINE_FEATURE, 'llmanspec/specs/inventory-service.feature'),
      },
    ];

    const forest = buildForestGraph(entries);
    const checkout = forest.nodes.find((n) => n.id === 'order-checkout');
    const inventory = forest.nodes.find((n) => n.id === 'inventory-service');

    expect(checkout?.kind).toBe('composite');
    expect(checkout?.kindCounts).toEqual({ flow: 2, machine: 1, decision: 1, doc: 2 });
    expect(checkout?.graphItems?.length).toBe(5);

    const mainFlow = checkout?.graphItems?.find((i) => i.reqId === 'r2');
    const payState = checkout?.graphItems?.find((i) => i.reqId === 'r3');
    const refundFlow = checkout?.graphItems?.find((i) => i.reqId === 'r4');
    expect(mainFlow?.nests).toEqual([payState!.machineKey!, refundFlow!.machineKey!]);
    expect(payState?.nestedBy).toEqual([mainFlow!.machineKey!]);
    expect(refundFlow?.nestedBy).toEqual([mainFlow!.machineKey!]);

    expect(inventory?.kind).toBe('machine');
    expect(inventory?.kindCounts).toEqual({ flow: 0, machine: 1, decision: 0, doc: 0 });
    expect(inventory?.graphItems?.length).toBe(1);
  });

  test('multiGraph helpers compute left-to-right nested layout, breakdown chips, and exact legend filter', () => {
    const entries = [
      {
        fileName: 'llmanspec/specs/order-checkout.feature',
        doc: parseCapability(COMPOSITE_FEATURE, 'llmanspec/specs/order-checkout.feature'),
      },
      {
        fileName: 'llmanspec/specs/inventory-service.feature',
        doc: parseCapability(SINGLE_MACHINE_FEATURE, 'llmanspec/specs/inventory-service.feature'),
      },
    ];
    const forest = buildForestGraph(entries);
    const specs: SpecIndexItem[] = forest.nodes.map((n) => ({
      id: n.id,
      title: n.title,
      file: n.file,
      kind: n.kind,
      hardness: n.hardness,
      ruleCount: n.ruleCount,
      scenarioCount: n.scenarioCount,
      decisionTableCount: n.decisionTableCount,
      machineKeys: n.machineKeys,
      ...(n.graphItems ? { graphItems: n.graphItems } : {}),
      ...(n.kindCounts ? { kindCounts: n.kindCounts } : {}),
      summary: n.summary,
      reqPreview: n.reqPreview,
      tags: n.tags,
      stale: false,
    }));

    const checkout = specs.find((s) => s.id === 'order-checkout')!;
    const inventory = specs.find((s) => s.id === 'inventory-service')!;

    expect(isExpandableMultiGraph(checkout)).toBe(true);
    expect(isExpandableMultiGraph(inventory)).toBe(false);
    expect(specOpensOnGraphCanvas(checkout)).toBe(true);
    expect(formatKindBreakdown(checkout).map((c) => `${c.kind}:${c.count}`)).toEqual([
      'machine:1',
      'flow:2',
      'decision:1',
      'doc:2',
    ]);

    expect(specMatchesLegendFilter(checkout, new Set(['doc']))).toBe(true);
    expect(specMatchesLegendFilter(inventory, new Set(['doc']))).toBe(false);
    expect(specMatchesLegendFilter(inventory, new Set(['machine']))).toBe(true);

    const exp = computeExpandedCapabilityLayout(checkout);
    expect(exp.placements.length).toBe(4);
    expect(exp.footerDocItem?.kind).toBe('doc');
    expect(exp.internalEdges.length).toBe(2);
    const mainPos = exp.placements.find((p) => p.item.reqId === 'r2')!;
    const payPos = exp.placements.find((p) => p.item.reqId === 'r3')!;
    expect(mainPos.dx).toBeLessThan(payPos.dx);

    const flowOnlyExp = computeExpandedCapabilityLayout(checkout, {
      kindFilter: new Set(['flow']),
    });
    expect(flowOnlyExp.placements.every((p) => p.item.kind === 'flow')).toBe(true);
    expect(flowOnlyExp.placements.length).toBe(2);
    expect(flowOnlyExp.footerDocItem).toBeUndefined();

    const docSoloExp = computeExpandedCapabilityLayout(checkout, {
      kindFilter: new Set(['doc']),
    });
    expect(docSoloExp.placements.length).toBe(1);
    expect(docSoloExp.placements[0]?.item.kind).toBe('doc');
    expect(docSoloExp.footerDocItem).toBeUndefined();

    const { groups, ungroupedIds } = buildExclusiveDomainGroups(specs, new Set());
    const layout = layoutMainViewWithGroups(specs, groups, ungroupedIds, new Set(), {}, 'map', {
      [checkout.id]: { w: exp.width, h: exp.height },
    });
    const cPos = layout.specPositions[checkout.id]!;
    const iPos = layout.specPositions[inventory.id]!;
    expect(iPos.x).toBeGreaterThanOrEqual(cPos.x + exp.width);

    const scopedCounts = computeLegendKindCounts([checkout]);
    expect(scopedCounts).toEqual({ machine: 1, flow: 2, decision: 1, doc: 1 });
    const fullCounts = computeLegendKindCounts([checkout, inventory]);
    expect(fullCounts).toEqual({ machine: 2, flow: 2, decision: 1, doc: 1 });
    expect(specMatchesLegendFilter(checkout, new Set(['flow']))).toBe(true);
    expect(specMatchesLegendFilter(inventory, new Set(['flow']))).toBe(false);
  });

  test('legend filter solo & toggle 3-state transitions (r193)', () => {
    const all = new Set(ALL_LEGEND_KINDS);
    expect(legendFilterMode(all)).toBe('all');

    const partial = toggleLegendKindFilter(all, 'doc');
    expect(legendFilterMode(partial)).toBe('partial');
    expect(partial.has('doc')).toBe(false);

    const backToAll = toggleLegendKindFilter(partial, 'doc');
    expect(legendFilterMode(backToAll)).toBe('all');

    const soloFlow = soloLegendKindFilter(all, 'flow');
    expect(legendFilterMode(soloFlow)).toBe('solo');
    expect([...soloFlow]).toEqual(['flow']);

    const soloMachine = soloLegendKindFilter(soloFlow, 'machine');
    expect(legendFilterMode(soloMachine)).toBe('solo');
    expect([...soloMachine]).toEqual(['machine']);

    const unsolo = soloLegendKindFilter(soloMachine, 'machine');
    expect(legendFilterMode(unsolo)).toBe('all');

    const soloToPartial = toggleLegendKindFilter(soloFlow, 'doc');
    expect(legendFilterMode(soloToPartial)).toBe('partial');
    expect([...soloToPartial].toSorted()).toEqual(['doc', 'flow']);

    const partialToSolo = soloLegendKindFilter(partial, 'decision');
    expect(legendFilterMode(partialToSolo)).toBe('solo');
    expect([...partialToSolo]).toEqual(['decision']);
  });

  test('pickMacroEdgeHandles selects nearest facing handles for expanded containers (r200)', () => {
    const leftExpanded = { x: 0, y: 0, w: 500, h: 320 };
    const rightCard = { x: 560, y: 80, w: 254, h: 158 };
    expect(pickMacroEdgeHandles(leftExpanded, rightCard)).toEqual({
      sourceHandle: 'right-source',
      targetHandle: 'left-target',
    });
    expect(pickMacroEdgeHandles(rightCard, leftExpanded)).toEqual({
      sourceHandle: 'left-source',
      targetHandle: 'right-target',
    });

    const topCard = { x: 100, y: 0, w: 254, h: 158 };
    const bottomExpanded = { x: 80, y: 240, w: 500, h: 320 };
    expect(pickMacroEdgeHandles(topCard, bottomExpanded)).toEqual({
      sourceHandle: 'bottom-source',
      targetHandle: 'top-target',
    });
    expect(pickMacroEdgeHandles(bottomExpanded, topCard)).toEqual({
      sourceHandle: 'top-source',
      targetHandle: 'bottom-target',
    });
  });

  test('single-row expanded group widens to 272px, aligns to 158px height, and widens subcards to 240px', () => {
    const singleRowSpec: Pick<SpecIndexItem, 'id' | 'graphItems'> = {
      id: 'single-row-cap',
      graphItems: [
        {
          id: 'r1#flow',
          kind: 'flow',
          title: '超长主流程标题验证双行展示',
          reqId: 'r1',
          stateCount: 4,
        },
        { id: 'doc', kind: 'doc', title: '常规业务规则', reqId: null, ruleCount: 3 },
      ],
    };
    const exp = computeExpandedCapabilityLayout(singleRowSpec);
    expect(exp.width).toBe(272);
    expect(exp.height).toBe(158);
    expect(exp.placements.length).toBe(1);
    expect(exp.placements[0]?.w).toBe(240);
    expect(exp.footerDocItem?.kind).toBe('doc');
  });

  test('computeMacroEdgeLaneOffsets separates co-corridor edges and keeps isolated edges at 0', () => {
    const rects = {
      a: { x: 0, y: 0, w: 254, h: 158 },
      b: { x: 400, y: 0, w: 254, h: 158 },
      c: { x: 0, y: 200, w: 254, h: 158 },
      d: { x: 400, y: 200, w: 254, h: 158 },
      e: { x: 0, y: 800, w: 254, h: 158 },
      f: { x: 0, y: 1200, w: 254, h: 158 },
    };
    const offsets = computeMacroEdgeLaneOffsets(
      [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'c', target: 'd' },
        { id: 'e3', source: 'e', target: 'f' },
      ],
      rects,
      14,
    );
    expect(offsets.get('e1')).toBe(-7);
    expect(offsets.get('e2')).toBe(7);
    expect(offsets.get('e3')).toBe(0);
  });

  test('layoutMainViewWithGroups honors maxCols and single-column domainLayout options', () => {
    const mkSpec = (id: string): SpecIndexItem => ({
      id,
      title: id,
      file: 'llmanspec/specs/' + id + '.feature',
      kind: 'doc',
      hardness: 'doc',
      ruleCount: 1,
      scenarioCount: 1,
      decisionTableCount: 0,
      machineKeys: [],
      summary: '',
      reqPreview: [],
      tags: [],
      stale: false,
    });
    const specs = [
      mkSpec('alpha-1'),
      mkSpec('alpha-2'),
      mkSpec('alpha-3'),
      mkSpec('alpha-4'),
      mkSpec('beta-1'),
      mkSpec('beta-2'),
      mkSpec('gamma-1'),
      mkSpec('gamma-2'),
      mkSpec('delta-1'),
      mkSpec('delta-2'),
    ];
    const { groups, ungroupedIds } = buildExclusiveDomainGroups(specs, new Set());
    expect(groups.length).toBe(4);

    const single = layoutMainViewWithGroups(
      specs,
      groups,
      ungroupedIds,
      new Set(),
      {},
      'map',
      undefined,
      { maxCols: 3, domainLayout: 'single' },
    );
    expect(single.specPositions['alpha-4']!.y).toBeGreaterThan(single.specPositions['alpha-1']!.y);
    const groupXs = new Set(single.groupBoxes.map((b) => b.x));
    expect(groupXs.size).toBe(1);

    const masonry = layoutMainViewWithGroups(
      specs,
      groups,
      ungroupedIds,
      new Set(),
      {},
      'map',
      undefined,
      { maxCols: 'auto', domainLayout: 'masonry' },
    );
    const masonryXs = new Set(masonry.groupBoxes.map((b) => b.x));
    expect(masonryXs.size).toBe(2);
  });
});
