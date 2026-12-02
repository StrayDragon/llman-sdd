// Human interactive write transaction state machine (validation r190).
// Pure topology only: zero I/O, zero clock, zero randomness. Every async step is
// an abstract actor slot injected later through `machine.provide({ actors })` by
// the CLI runtime, so this module stays inside the core purity theorem.
//
// Written in modern v5 + v6-friendly style: setup(...).createMachine(...), every
// transition uses the object form with an explicit target literal, and each state
// carries `meta.specState` naming its r190 row so the spec topology can be
// diffed against this machine in tests.
import { assign, fromPromise, setup } from 'xstate';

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

export type TheoremTransactionEvent =
  | { type: 'START' }
  | { type: 'TTY_OK' }
  | { type: 'TTY_DENIED' }
  | { type: 'PROBE_OK' }
  | { type: 'PROBE_S8' }
  | { type: 'DRAFT_READY' }
  | { type: 'VALIDATION_FAILED'; issues: string[] }
  | { type: 'VERIFY_FAILED'; issues: string[] }
  | { type: 'CONFIRM' }
  | { type: 'CANCEL' }
  | { type: 'ABANDON' }
  | { type: 'PRIVILEGE_CANCELLED' }
  | { type: 'WRITE_FAILED'; reason: string }
  | { type: 'WRITE_OK' }
  | { type: 'RELOCK_OK' }
  | { type: 'RELOCK_FAILED' };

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

type TxTypes = {
  context: TheoremTransactionContext;
  events: TheoremTransactionEvent;
  input: unknown;
};

// The pure topology. Every transition is an object with a static target literal;
// no bare-string targets, no I/O inside guards or actions.
export const theoremTransactionMachine = setup({
  types: {} as TxTypes,
  actors: {
    checkTty: fromPromise<boolean>(async () => true),
    probeLockCapability: fromPromise<boolean>(async () => true),
    collectDraft: fromPromise<string[]>(async () => []),
    confirmDiff: fromPromise<boolean>(async () => false),
    unlockAndWrite: fromPromise<boolean>(async () => false),
    rollbackAndRelock: fromPromise<boolean>(async () => true),
    relockAndInspect: fromPromise<boolean>(async () => true),
  },
  guards: {
    validationPassed: ({ context }) => context.validationIssues.length === 0,
    tooManyRounds: ({ context }) => context.editRounds >= MAX_EDIT_ROUNDS,
    ttyOk: ({ event }) => doneOutput(event) === true,
    capabilityOk: ({ event }) => doneOutput(event) === true,
    confirmed: ({ event }) => doneOutput(event) === true,
    written: ({ event }) => doneOutput(event) === true,
    relocked: ({ event }) => doneOutput(event) === true,
  },
  actions: {
    noteReason: assign({
      reason: ({ event }) => ('reason' in event ? String(event.reason) : 'cancelled'),
    }),
    // Reads the issue list from whichever shape delivered it: a user event
    // (VALIDATION_FAILED / VERIFY_FAILED) or a collectDraft done event.
    noteIssues: assign({
      validationIssues: ({ event }) => {
        if ('issues' in event && Array.isArray(event.issues)) return event.issues;
        const output = doneOutput(event);
        return Array.isArray(output) ? (output as string[]) : [];
      },
    }),
    clearIssues: assign({ validationIssues: () => [] }),
    countRound: assign({ editRounds: ({ context }) => context.editRounds + 1 }),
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
        onDone: [{ guard: 'ttyOk', target: '环境探针与预演' }, { target: '拒绝并输出升级提示' }],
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
        onDone: [
          { guard: 'capabilityOk', target: '副本编辑与向导录入' },
          { target: '报告S8并打印原生建议' },
        ],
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
        onDone: { target: '纯域YAML与ID校验', actions: ['noteIssues', 'countRound'] },
        onError: { target: '放弃草稿原锁未动' },
      },
      on: { ABANDON: { target: '放弃草稿原锁未动' } },
    },
    纯域YAML与ID校验: {
      meta: { specState: '纯域YAML与ID校验' },
      // Pure decision node: the draft arrived with its issue list already
      // attached by the collectDraft actor, so no I/O happens here.
      always: [
        { guard: 'validationPassed', target: 'Diff与免责声明确认', actions: ['clearIssues'] },
        // Safety bound: a draft that never validates must be abandonable,
        // never an unbounded retry loop.
        { guard: 'tooManyRounds', target: '放弃草稿原锁未动' },
        { target: '副本编辑与向导录入' },
      ],
      on: { ABANDON: { target: '放弃草稿原锁未动' } },
    },
    放弃草稿原锁未动: {
      meta: { specState: '放弃草稿原锁未动' },
      always: { target: '[结束:取消或待人工恢复]' },
    },
    Diff与免责声明确认: {
      meta: { specState: 'Diff与免责声明确认' },
      invoke: {
        src: 'confirmDiff',
        onDone: [
          { guard: 'confirmed', target: '提权解锁并原子覆写' },
          { target: '放弃草稿原锁未动' },
        ],
        onError: { target: '放弃草稿原锁未动' },
      },
      on: { CANCEL: { target: '放弃草稿原锁未动' } },
    },
    提权解锁并原子覆写: {
      meta: { specState: '提权解锁并原子覆写' },
      invoke: {
        src: 'unlockAndWrite',
        onDone: [
          { guard: 'written', target: '立即重锁并复核锁态' },
          { target: '放弃草稿原锁未动' },
        ],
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
        onDone: [
          { guard: 'relocked', target: '[结束:已安全重锁]' },
          { target: '高危告警并打印原生锁命令' },
        ],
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
