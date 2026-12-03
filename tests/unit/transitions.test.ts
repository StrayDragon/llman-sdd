import { describe, expect, test } from 'bun:test';

import {
  parseCapability,
  parseNestRef,
  resolveGraphScope,
  validateAllSpecs,
} from '@llman-sdd/core';

const HEADER = `# language: zh-CN
# purpose: t
功能: t

`;

function specWith(body: string): string {
  return `${HEADER}  @req:r1
  规则: r
${body}`;
}

const VALID_STATE_TABLE = `    @state
    场景大纲: toggle
      例子:
        | 当前 | 触发 | 目标 |
        | on | off | off |
        | off | on | on |
`;

const ISLAND_TABLE = `    场景大纲: island
      例子:
        | 当前 | 触发 | 目标 |
        | a | e1 | b |
        | c | e2 | d |
`;

const ISLAND_EN = `    @state
    场景大纲: island
      例子:
        | from | event | to |
        | a | e1 | b |
        | c | e2 | d |
`;

function reportOf(body: string): { failed: boolean; text: string } {
  const doc = parseCapability(specWith(body), 't.feature');
  const report = validateAllSpecs([{ fileName: 'llmanspec/specs/t.feature', doc }]);
  return { failed: report.failed, text: report.lines.join('\n') };
}

describe('graph whitelist scoping (r104)', () => {
  test('untagged island table passes without graph ERROR', () => {
    const { failed, text } = reportOf(ISLAND_TABLE);
    expect(failed).toBe(false);
    expect(text).not.toContain('/transitions/');
    expect(text).not.toContain('unreachable state');
  });

  test('@state tagged island fails unreachable', () => {
    const { failed, text } = reportOf(
      `    @state\n${ISLAND_TABLE.replace('场景大纲', '场景大纲')}`,
    );
    expect(failed).toBe(true);
    expect(text).toContain('unreachable state');
  });

  test('@state missing column fails E1', () => {
    const body = `    @state
    场景大纲: partial
      例子:
        | 当前 | 目标 |
        | a | b |
`;
    const { failed, text } = reportOf(body);
    expect(failed).toBe(true);
    expect(text).toContain('requires a runnable non-empty Examples table');
  });

  test('conflicting @flow and @state tags ERROR', () => {
    const { failed, text } = reportOf(`    @flow @state\n${VALID_STATE_TABLE}`);
    expect(failed).toBe(true);
    expect(text).toContain('conflicting');
  });

  test('valid 0-step Chinese @state table passes', () => {
    const { failed } = reportOf(VALID_STATE_TABLE);
    expect(failed).toBe(false);
  });

  test('English from/event/to on @state fails unsupported column headers', () => {
    const { failed, text } = reportOf(ISLAND_EN);
    expect(failed).toBe(true);
    expect(text).toContain('unsupported column headers');
  });

  test('placeholder GWT steps on dialect outline fail', () => {
    const body = `    @state
    场景大纲: bad
      假如 x
      当 y
      那么 z
      例子:
        | 当前 | 触发 | 目标 |
        | on | off | off |
        | off | on | on |
`;
    const { failed, text } = reportOf(body);
    expect(failed).toBe(true);
    expect(text).toContain('dialect outline must not carry placeholder steps');
  });
});

describe('transition auto-discovery removed', () => {
  test('untagged tables are skipped even when headers look like edges', () => {
    const doc = parseCapability(
      specWith(`    场景大纲: partial
      例子:
        | 当前 | 触发 | 目标 |
        | a | e | b |
`),
      't.feature',
    );
    const sc = doc.rules[0]?.scenarios[0];
    expect(sc).toBeDefined();
    expect(resolveGraphScope(sc!)).toBe('skip');
  });
});

describe('E4 deadlock/trap invariant (r127)', () => {
  test('legal pure cycle passes', () => {
    const { failed, text } = reportOf(`    @state
    场景大纲: cycle
      例子:
        | 当前 | 触发 | 目标 |
        | on | toggle | off |
        | off | toggle | on |
`);
    expect(failed).toBe(false);
    expect(text).not.toContain('cannot return to the initial state');
  });

  test('absorbing state is a trap', () => {
    const { failed, text } = reportOf(`    @state
    场景大纲: absorb
      例子:
        | 当前 | 触发 | 目标 |
        | A | go | B |
        | B | stay | B |
`);
    expect(failed).toBe(true);
    expect(text).toContain('cannot return to the initial state');
  });
});

describe('@decision_table D1/D2', () => {
  test('D1 rejects too-small table', () => {
    const body = `    @decision_table
    场景大纲: dt
      例子:
        | c1 | out |
        | a | x |
`;
    const { failed, text } = reportOf(body);
    expect(failed).toBe(true);
    expect(text).toContain('decision table');
  });
});

describe('spec-side reference prefix is mandatory (strict @req:)', () => {
  const flowTable = (verify: string) => `    @flow
    场景大纲: flow
      例子:
        | 当前步骤 | 分支 | 下一步 | 验证 |
        | a | go | b | ${verify} |
        | b | end | [结束:done] |  |
`;

  const nodesTable = (ref: string) => `    @nodes
    场景大纲: nodes
      例子:
        | 节点 | 引用 |
        | 子机 | ${ref} |
`;

  test('parseNestRef accepts only the @req: prefix', () => {
    expect(parseNestRef('@req:r12')?.reqId).toBe('r12');
    expect(parseNestRef('@req:r12#审批主流程')?.scenarioName).toBe('审批主流程');
    expect(parseNestRef('@req:r12#"带空格 场景"')?.scenarioName).toBe('带空格 场景');
    expect(parseNestRef('r12')?.reqId).toBe('');
    expect(parseNestRef('@llmanspec:req:r12')?.reqId).toBe('');
  });

  test('parseNestRef rejects stray quotes and a leading space after #', () => {
    for (const bad of [
      '@req:r1#foo"bar',
      '@req:r1# foo',
      '@req:r1#',
      '@req:r1# "x"',
      '@req:r1#""',
    ]) {
      expect(parseNestRef(bad)?.reqId).toBe('');
    }
  });

  test('@flow 验证 rejects bare rN and the source-anchor form', () => {
    for (const bad of ['r12', '@llmanspec:req:r12', '@req:r1#foo"bar', '@req:r1# foo']) {
      const { failed, text } = reportOf(flowTable(bad));
      expect(failed).toBe(true);
      expect(text).toContain('verify pointer syntax');
    }
  });

  test('@nodes 引用 rejects malformed pointers by falling back to a leaf', () => {
    expect(reportOf(nodesTable('r12')).text).toContain('A1');
    expect(reportOf(nodesTable('@llmanspec:req:r12')).text).toContain('A1');
    expect(reportOf(nodesTable('@req:r12')).text).not.toContain('A1');
  });
});
