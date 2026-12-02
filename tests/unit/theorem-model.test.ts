// Model-based reachability gate for the r190 theorem transaction machine.
// Generated paths must witness every stable state; transient states (always and
// choice nodes) never rest, so the hand-written r190 path tests cover them.
import { describe, expect, test } from 'bun:test';

import { theoremTransactionMachine } from '@llman-sdd/core';
import { assertTestCoverage, testPaths } from '@xstate/test/paths';

const empty = () => ({});
const boolOutcome = (rng: () => number) => ({ ok: true as const, output: rng() > 0.5 });
const listOutcome = (rng: () => number) => ({
  ok: true as const,
  output: rng() > 0.5 ? [] : ['broken'],
});

const events = {
  START: empty,
  TTY_OK: empty,
  TTY_DENIED: empty,
  PROBE_OK: empty,
  PROBE_S8: empty,
  DRAFT_READY: empty,
  VALIDATION_FAILED: () => ({ issues: ['broken'] }),
  VERIFY_FAILED: () => ({ issues: ['broken'] }),
  CONFIRM: empty,
  CANCEL: empty,
  ABANDON: empty,
  PRIVILEGE_CANCELLED: empty,
  WRITE_FAILED: () => ({ reason: 'EIO' }),
  WRITE_OK: empty,
  RELOCK_OK: empty,
  RELOCK_FAILED: empty,
};

// Actor outcomes steer both branches of every boolean gate.
const outcomes = {
  checkTty: boolOutcome,
  probeLockCapability: boolOutcome,
  collectDraft: listOutcome,
  confirmDiff: boolOutcome,
  unlockAndWrite: boolOutcome,
  rollbackAndRelock: boolOutcome,
  relockAndInspect: boolOutcome,
};

describe('r190 model reachability', () => {
  test('generated paths witness every stable state', async () => {
    const { coverage, results } = await testPaths(theoremTransactionMachine, {
      pathGenerator: 'shortest',
      events,
      outcomes,
      samples: 5,
    });
    expect(results.length).toBeGreaterThan(0);
    assertTestCoverage(coverage, { states: 1 });
  });
});
