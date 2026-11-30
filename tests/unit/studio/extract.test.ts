import { describe, expect, test } from 'bun:test';

import {
  createMachineDraft,
  createStudioStateDoc,
  extractStudioMachines,
  fillMissingExtractedMachines,
  markMachineRemoved,
  parseCapability,
  type SpecEntry,
} from '@llman-sdd/core';

const ZH_ORDER_SPEC = `# language: zh-CN
# purpose: 订单流转规范

功能: order

  @req:r1
  规则: 订单主状态机
    订单 MUST 遵循状态流转。

    @state
    场景大纲: 订单生命周期
      例子:
        | 当前 | 触发 | 条件 | 目标 |
        | 待支付 | 付款 | 余额足够 | 已支付 |
        | 已支付 | 发货 |  | 已发货 |

    场景大纲: 无 tag 的普通参数表
      例子:
        | 当前 | 触发 | 目标 |
        | a | e | b |

    @flow
    @state
    场景大纲: 冲突标签应跳过
      例子:
        | 当前 | 触发 | 目标 |
        | x | e | y |
`;

const ZH_JOB_SPEC = `# language: zh-CN
# purpose: Job lifecycle spec

功能: job

  @req:r2
  规则: 任务流转
    Jobs MUST transition deterministically.

    @state
    场景大纲: job lifecycle
      例子:
        | 当前 | 触发 | 目标 |
        | idle | run | running |
        | running | finish | done |
`;

function entryOf(fileName: string, source: string, specId: string): SpecEntry {
  return {
    fileName,
    specId,
    doc: parseCapability(source, fileName),
  };
}

describe('studio/extract (r128)', () => {
  test('extracts Chinese transition tables, preserves column families, and skips untagged/conflicting outlines', () => {
    const entries = [
      entryOf('llmanspec/specs/order.feature', ZH_ORDER_SPEC, 'order'),
      entryOf('llmanspec/specs/job.feature', ZH_JOB_SPEC, 'job'),
    ];
    const extracted = extractStudioMachines(entries);
    expect(extracted).toHaveLength(2);

    const order = extracted[0]!;
    expect(order.machine.machineKey).toBe('order/r1/订单生命周期');
    expect(order.machine.columns).toEqual({
      source: '当前',
      label: '触发',
      target: '目标',
      condition: '条件',
    });
    expect(order.machine.states.map((s) => s.name)).toEqual(['待支付', '已支付', '已发货']);
    expect(order.machine.initialStateUid).toBe('s1');
    expect(order.machine.transitions).toHaveLength(2);
    expect(order.machine.transitions[0]?.condition).toBe('余额足够');
    expect(order.machine.transitions[1]?.condition).toBeUndefined();
    expect(order.draft.mode).toBe('modify');
    expect(order.draft.baseline).toEqual(order.machine);
    expect(order.draft.current).toEqual(order.machine);
    expect(order.draft.sourceFile).toBe('llmanspec/specs/order.feature');

    const job = extracted[1]!;
    expect(job.machine.machineKey).toBe('job/r2/job lifecycle');
    expect(job.machine.columns).toEqual({ source: '当前', label: '触发', target: '目标' });
    expect(job.machine.states.map((s) => s.name)).toEqual(['idle', 'running', 'done']);
  });

  test('supports 0 -> 1 create draft with null baseline and remove mode marking', () => {
    const created = createMachineDraft({
      capability: 'refund',
      reqId: 'r900',
      ruleTitle: '退款状态流转',
      scenarioName: '退款流程',
      states: [{ name: '申请中', initial: true }, { name: '已退款' }, { name: '已拒绝' }],
      transitions: [
        { from: '申请中', event: '通过', condition: '风控通过', to: '已退款' },
        { from: '申请中', event: '拒绝', to: '已拒绝' },
      ],
    });

    expect(created.mode).toBe('create');
    expect(created.baseline).toBeNull();
    expect(created.sourceFile).toBe('llmanspec/specs/refund.feature');
    expect(created.current?.columns).toEqual({
      source: '当前',
      label: '触发',
      target: '目标',
      condition: '条件',
    });
    expect(created.current?.initialStateUid).toBe('s1');

    const modified = {
      ...created,
      mode: 'modify' as const,
      baseline: created.current,
    };
    const removed = markMachineRemoved(modified);
    expect(removed.mode).toBe('remove');
    expect(removed.current).toBeNull();
    expect(removed.baseline).not.toBeNull();
  });

  test('leftover draft is filled with extracted machines it does not yet contain', () => {
    const entries = [
      entryOf('llmanspec/specs/order.feature', ZH_ORDER_SPEC, 'order'),
      entryOf('llmanspec/specs/job.feature', ZH_JOB_SPEC, 'job'),
    ];
    const extracted = extractStudioMachines(entries);
    const leftoverOnly = extracted.filter((m) => m.machine.capability === 'order');
    const leftover = createStudioStateDoc({
      id: 'workspace-draft',
      title: 'leftover',
      createdAt: '2026-11-30T00:00:00.000Z',
      drafts: leftoverOnly.map((m) => m.draft),
    });
    const filled = fillMissingExtractedMachines(leftover, extracted);
    expect(Object.keys(leftover.machines)).toEqual(['order/r1/订单生命周期']);
    expect(Object.keys(filled.machines).sort()).toEqual([
      'job/r2/job lifecycle',
      'order/r1/订单生命周期',
    ]);
  });
});
