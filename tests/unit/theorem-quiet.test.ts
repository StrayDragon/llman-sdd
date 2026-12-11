import { describe, expect, test } from 'bun:test';

import type { TheoremCheckResult } from '../../apps/cli/src/commands/theorem.ts';
import { quietAction } from '../../apps/cli/src/theorems/quiet.ts';

function result(over: Partial<TheoremCheckResult> = {}): TheoremCheckResult {
  return {
    ok: true,
    theoremCount: 3,
    stateCode: 'S2_LOCKED_STRONG',
    failures: [],
    ...over,
  };
}

describe('quietAction', () => {
  test('silent when nothing is lockable or everything is strongly locked', () => {
    for (const stateCode of ['S0_ABSENT', 'S1_EMPTY', 'S2_LOCKED_STRONG']) {
      expect(quietAction(result({ stateCode }), [])).toEqual({ kind: 'silent' });
    }
  });

  test('reminder for degraded lock states', () => {
    for (const stateCode of [
      'S3_LOCKED_WEAK',
      'S4_UNLOCKED',
      'S5_SPLIT_BRAIN',
      'S8_UNSUPPORTED_FS',
    ]) {
      const action = quietAction(result({ stateCode }), []);
      expect(action.kind).toBe('reminder');
      if (action.kind !== 'reminder') throw new Error('expected reminder');
      expect(action.message).toContain(`项目定理 (theorem) 校验：${stateCode}`);
      expect(action.message).toMatch(/lock|锁/u);
    }
  });

  test('S5 reminder lists culprits', () => {
    const action = quietAction(result({ stateCode: 'S5_SPLIT_BRAIN' }), ['a.yaml']);
    expect(action.kind).toBe('reminder');
    if (action.kind !== 'reminder') throw new Error('expected reminder');
    expect(action.message).toContain('(a.yaml)');
  });

  test('failures keep the full report', () => {
    expect(
      quietAction(result({ ok: false, stateCode: 'S6_SCHEMA_INVALID', failures: ['x'] }), []),
    ).toEqual({ kind: 'report' });
  });

  test('unknown state never hides output', () => {
    expect(quietAction(result({ stateCode: 'S9_UNKNOWN' }), [])).toEqual({ kind: 'report' });
  });
});
