import { describe, expect, test } from 'bun:test';

import { buildForestGraph, parseCapability, type SpecIndexItem } from '@llman-sdd/core';

import {
  buildExclusiveDomainGroups,
  layoutMainViewWithGroups,
} from '../../../apps/studio/src/routing/domainGroups.ts';
import {
  computeExpandedCapabilityLayout,
  formatKindBreakdown,
  isExpandableMultiGraph,
  specMatchesLegendFilter,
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

    // Single @state with non-rN reqId must NOT be miscounted as doc or composite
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
      'flow:2',
      'machine:1',
      'decision:1',
      'doc:2',
    ]);

    expect(specMatchesLegendFilter(checkout, new Set(['composite']))).toBe(true);
    expect(specMatchesLegendFilter(inventory, new Set(['composite']))).toBe(false);
    expect(specMatchesLegendFilter(inventory, new Set(['machine']))).toBe(true);

    const exp = computeExpandedCapabilityLayout(checkout);
    expect(exp.placements.length).toBe(5);
    expect(exp.internalEdges.length).toBe(2);
    const mainPos = exp.placements.find((p) => p.item.reqId === 'r2')!;
    const payPos = exp.placements.find((p) => p.item.reqId === 'r3')!;
    expect(mainPos.dx).toBeLessThan(payPos.dx);

    // Expanded container size flows cleanly without overlapping sibling cards
    const { groups, ungroupedIds } = buildExclusiveDomainGroups(specs, new Set());
    const layout = layoutMainViewWithGroups(specs, groups, ungroupedIds, new Set(), {}, 'map', {
      [checkout.id]: { w: exp.width, h: exp.height },
    });
    const cPos = layout.specPositions[checkout.id]!;
    const iPos = layout.specPositions[inventory.id]!;
    expect(iPos.x).toBeGreaterThanOrEqual(cPos.x + exp.width);
  });
});
