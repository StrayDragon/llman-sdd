import { describe, expect, test } from 'bun:test';

import { parseCapability, resolveGraphScope, validateAllSpecs } from '@llman-sdd/core';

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
