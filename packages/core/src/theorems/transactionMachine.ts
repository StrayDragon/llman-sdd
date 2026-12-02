// Human interactive write transaction state machine (validation r190).
// Pure topology only: zero I/O, zero clock, zero randomness. Every async step is
// an abstract actor slot injected later through `machine.provide({ actors })` by
// the CLI runtime, so this module stays inside the core purity theorem.
//
// Written in XState v6 style: contracts live under `schemas`, transitions are
// single object/function values with explicit target literals, and the branch
// node is a `choice` state. Every state carries `meta.specState` naming its r190
// row so the spec topology can be diffed against this machine in tests.
import { createAsyncLogic, setup, types } from 'xstate';

// Every state name in this machine, in declaration order. The r190 spec table is
// the source of truth; tests diff these two sets both ways.
export const THEOREM_TRANSACTION_SPEC_STATES = [
  'TTY交互门禁检查',
  '拒绝并输出升级提示',
  '环境探针与预演',
  '报告S8并打印原生建议',
  '副本编辑与向导录入',
  '纯域YAML与ID校验',
  '放弃草稿原锁未动',
  'Diff与免责声明确认',
  '提权解锁并原子覆写',
  '回滚自动重锁原文件',
  '立即重锁并复核锁态',
  '高危告警并打印原生锁命令',
  '[结束:已安全重锁]',
  '[结束:取消或待人工恢复]',
] as const;

export type TheoremTransactionSpecState = (typeof THEOREM_TRANSACTION_SPEC_STATES)[number];

// The two r190 terminal states.
export const THEOREM_TRANSACTION_FINAL_STATES = [
  '[结束:已安全重锁]',
  '[结束:取消或待人工恢复]',
] as const;

// The gate that MUST sit between human confirmation and any disk unlock.
export const THEOREM_CONFIRM_STATE = 'Diff与免责声明确认';

// Upper bound on draft-edit rounds; a draft that never validates abandons safely.
export const MAX_EDIT_ROUNDS = 5;

// Transaction context: the draft under edit and the human's answers.
export interface TheoremTransactionContext {
  // Why the transaction stopped; consumed by the CLI exit renderer.
  reason: string;
  // Non-empty when the draft failed pure validation.
  validationIssues: string[];
  // Number of edit rounds so far (informational only, never a loop bound).
  editRounds: number;
}

// Event payload map. The public union below is derived from it so the two stay
// in sync; v6 event schemas are keyed by event type.
interface TheoremTransactionEventMap {
  START: {};
  TTY_OK: {};
  TTY_DENIED: {};
  PROBE_OK: {};
  PROBE_S8: {};
  DRAFT_READY: {};
  VALIDATION_FAILED: { issues: string[] };
  VERIFY_FAILED: { issues: string[] };
  CONFIRM: {};
  CANCEL: {};
  ABANDON: {};
  PRIVILEGE_CANCELLED: {};
  WRITE_FAILED: { reason: string };
  WRITE_OK: {};
  RELOCK_OK: {};
  RELOCK_FAILED: {};
}

export type TheoremTransactionEvent = {
  [K in keyof TheoremTransactionEventMap]: { type: K } & TheoremTransactionEventMap[K];
}[keyof TheoremTransactionEventMap];

// Abstract actor slots. The CLI runtime provides the real implementations; the
// tests provide 0ms mocks. Each returns data only (no side effect on context).
export interface TheoremTransactionActors {
  // stdin.isTTY && stdout.isTTY.
  checkTty: () => Promise<boolean>;
  // Native OS lock capability probe (S8 detection).
  probeLockCapability: () => Promise<boolean>;
  // Interactive wizard or temp-copy $EDITOR round-trip. Resolves the issues found.
  collectDraft: () => Promise<string[]>;
  // Unified diff + disclaimer confirmation; false means the human cancelled.
  confirmDiff: () => Promise<boolean>;
  // Milliseconds-long privilege unlock + atomic overwrite; false means cancelled.
  unlockAndWrite: () => Promise<boolean>;
  // Roll the original file back and re-lock it.
  rollbackAndRelock: () => Promise<boolean>;
  // Re-apply the OS lock and inspect() the result.
  relockAndInspect: () => Promise<boolean>;
}

// The resolved value of an invoked actor's done event (undefined for user events).
function doneOutput(event: unknown): unknown {
  if (typeof event !== 'object' || event === null) return undefined;
  return 'output' in event ? (event as { output: unknown }).output : undefined;
}

// The issue list a draft round delivered, whatever shape carried it.
function issuesFrom(event: unknown): string[] {
  const output = doneOutput(event);
  return Array.isArray(output) ? (output as string[]) : [];
}

// The pure topology. Transitions are single functions; guards are inline boolean
// checks so the machine carries no side effects.
export const theoremTransactionMachine = setup({
  schemas: {
    context: types<TheoremTransactionContext>(),
    events: {
      START: types<{}>(),
      TTY_OK: types<{}>(),
      TTY_DENIED: types<{}>(),
      PROBE_OK: types<{}>(),
      PROBE_S8: types<{}>(),
      DRAFT_READY: types<{}>(),
      VALIDATION_FAILED: types<{ issues: string[] }>(),
      VERIFY_FAILED: types<{ issues: string[] }>(),
      CONFIRM: types<{}>(),
      CANCEL: types<{}>(),
      ABANDON: types<{}>(),
      PRIVILEGE_CANCELLED: types<{}>(),
      WRITE_FAILED: types<{ reason: string }>(),
      WRITE_OK: types<{}>(),
      RELOCK_OK: types<{}>(),
      RELOCK_FAILED: types<{}>(),
    },
    meta: types<{ specState: string }>(),
  },
  actors: {
    checkTty: createAsyncLogic({ schemas: { output: types<boolean>() }, run: async () => true }),
    probeLockCapability: createAsyncLogic({
      schemas: { output: types<boolean>() },
      run: async () => true,
    }),
    collectDraft: createAsyncLogic({
      schemas: { output: types<string[]>() },
      run: async () => [],
    }),
    confirmDiff: createAsyncLogic({
      schemas: { output: types<boolean>() },
      run: async () => false,
    }),
    unlockAndWrite: createAsyncLogic({
      schemas: { output: types<boolean>() },
      run: async () => false,
    }),
    rollbackAndRelock: createAsyncLogic({
      schemas: { output: types<boolean>() },
      run: async () => true,
    }),
    relockAndInspect: createAsyncLogic({
      schemas: { output: types<boolean>() },
      run: async () => true,
    }),
  },
}).createMachine({
  id: 'theoremTransaction',
  initial: 'TTY交互门禁检查',
  context: { reason: '', validationIssues: [], editRounds: 0 },
  states: {
    TTY交互门禁检查: {
      meta: { specState: 'TTY交互门禁检查' },
      invoke: {
        src: 'checkTty',
        onDone: ({ event }) =>
          doneOutput(event) === true
            ? { target: '环境探针与预演' }
            : { target: '拒绝并输出升级提示' },
        onError: { target: '拒绝并输出升级提示' },
      },
    },
    拒绝并输出升级提示: {
      meta: { specState: '拒绝并输出升级提示' },
      always: { target: '[结束:取消或待人工恢复]' },
    },
    环境探针与预演: {
      meta: { specState: '环境探针与预演' },
      invoke: {
        src: 'probeLockCapability',
        onDone: ({ event }) =>
          doneOutput(event) === true
            ? { target: '副本编辑与向导录入' }
            : { target: '报告S8并打印原生建议' },
        onError: { target: '报告S8并打印原生建议' },
      },
    },
    报告S8并打印原生建议: {
      meta: { specState: '报告S8并打印原生建议' },
      always: { target: '[结束:取消或待人工恢复]' },
    },
    副本编辑与向导录入: {
      meta: { specState: '副本编辑与向导录入' },
      invoke: {
        src: 'collectDraft',
        onDone: ({ event, context }) => ({
          target: '纯域YAML与ID校验',
          context: { validationIssues: issuesFrom(event), editRounds: context.editRounds + 1 },
        }),
        onError: { target: '放弃草稿原锁未动' },
      },
      on: { ABANDON: { target: '放弃草稿原锁未动' } },
    },
    纯域YAML与ID校验: {
      meta: { specState: '纯域YAML与ID校验' },
      // Pure decision node: the draft arrived with its issue list already
      // attached by the collectDraft actor, so no I/O happens here.
      type: 'choice',
      choice: ({ context }) => {
        if (context.validationIssues.length === 0) return { target: 'Diff与免责声明确认' };
        // Safety bound: a draft that never validates must be abandonable,
        // never an unbounded retry loop.
        if (context.editRounds >= MAX_EDIT_ROUNDS) return { target: '放弃草稿原锁未动' };
        return { target: '副本编辑与向导录入' };
      },
    },
    放弃草稿原锁未动: {
      meta: { specState: '放弃草稿原锁未动' },
      always: { target: '[结束:取消或待人工恢复]' },
    },
    Diff与免责声明确认: {
      meta: { specState: 'Diff与免责声明确认' },
      // The validated draft is clean by the time this state is entered.
      entry: () => ({ context: { validationIssues: [] } }),
      invoke: {
        src: 'confirmDiff',
        onDone: ({ event }) =>
          doneOutput(event) === true
            ? { target: '提权解锁并原子覆写' }
            : { target: '放弃草稿原锁未动' },
        onError: { target: '放弃草稿原锁未动' },
      },
      on: { CANCEL: { target: '放弃草稿原锁未动' } },
    },
    提权解锁并原子覆写: {
      meta: { specState: '提权解锁并原子覆写' },
      invoke: {
        src: 'unlockAndWrite',
        onDone: ({ event }) =>
          doneOutput(event) === true
            ? { target: '立即重锁并复核锁态' }
            : { target: '放弃草稿原锁未动' },
        onError: { target: '回滚自动重锁原文件' },
      },
      on: { PRIVILEGE_CANCELLED: { target: '放弃草稿原锁未动' } },
    },
    回滚自动重锁原文件: {
      meta: { specState: '回滚自动重锁原文件' },
      invoke: {
        src: 'rollbackAndRelock',
        onDone: { target: '[结束:取消或待人工恢复]' },
        onError: { target: '[结束:取消或待人工恢复]' },
      },
    },
    立即重锁并复核锁态: {
      meta: { specState: '立即重锁并复核锁态' },
      invoke: {
        src: 'relockAndInspect',
        onDone: ({ event }) =>
          doneOutput(event) === true
            ? { target: '[结束:已安全重锁]' }
            : { target: '高危告警并打印原生锁命令' },
        onError: { target: '高危告警并打印原生锁命令' },
      },
    },
    高危告警并打印原生锁命令: {
      meta: { specState: '高危告警并打印原生锁命令' },
      always: { target: '[结束:取消或待人工恢复]' },
    },
    '[结束:已安全重锁]': {
      type: 'final',
      meta: { specState: '[结束:已安全重锁]' },
    },
    '[结束:取消或待人工恢复]': {
      type: 'final',
      meta: { specState: '[结束:取消或待人工恢复]' },
    },
  },
});
