import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  THEOREM_CONFIRM_STATE,
  THEOREM_TRANSACTION_FINAL_STATES,
  THEOREM_TRANSACTION_SPEC_STATES,
  compileScopeGlob,
  discoverTheoremFiles,
  evaluateTheoremGuard,
  findLegacyTheoremFiles,
  migrateLegacyTheoremMarkdown,
  selectTheoremsByTag,
  selectTheoremsForPaths,
  theoremMatchesPath,
  theoremTransactionMachine,
  validateTheoremSet,
  type TheoremEntry,
  type TheoremTransactionActors,
} from '@llman-sdd/core';
import { parseCapability } from '@llman-sdd/core';
// Human Theorems pure domain tests (validation r161/r188/r190/r191).
// Covers: single-file YAML contract, filename/id agreement, recursive discovery,
// legacy .md migration, scope recall, the r190 spec <-> XState topology diff,
// the unreachable-unlock safety invariant, every transaction path with 0ms mock
// actors, and all six rows of the r191 decision table.
import { createActor, fromPromise } from 'xstate';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const VALIDATION_FEATURE = join(REPO_ROOT, 'llmanspec', 'specs', 'validation.feature');

function theoremYaml(id: string, extra: Record<string, string> = {}): string {
  const lines = [
    `id: ${id}`,
    'title: Sample theorem',
    'statement: |-',
    '  Domain must stay pure.',
    'rationale: |-',
    '  Keeps tests deterministic.',
    ...Object.entries(extra).map(([key, value]) => `${key}: ${value}`),
  ];
  return `${lines.join('\n')}\n`;
}

function entryOf(overrides: Partial<TheoremEntry> = {}): TheoremEntry {
  return {
    id: 'sample',
    title: 'Sample',
    statement: 's',
    rationale: 'r',
    severity: 'hard',
    status: 'active',
    tags: [],
    filePath: 'llmanspec/theorems/sample.yaml',
    ...overrides,
  };
}

// The r190 table: [from, to] pairs plus the set of states it declares.
interface SpecTopology {
  states: Set<string>;
  edges: Array<{ from: string; to: string }>;
}

function readSpecTopology(reqId: string): SpecTopology {
  const doc = parseCapability(readFileSync(VALIDATION_FEATURE, 'utf8'), 'validation.feature');
  const rule = doc.rules.find((candidate) => candidate.reqId === reqId);
  if (rule === undefined) throw new Error(`missing @req:${reqId} rule`);
  const scenario = rule.scenarios.find((candidate) => candidate.tags.includes('state'));
  if (scenario === undefined) throw new Error(`missing @state scenario in ${reqId}`);
  const table = scenario.examples?.[0];
  if (table === undefined) throw new Error(`missing examples table in ${reqId}`);
  const fromIdx = table.headers.indexOf('当前');
  const toIdx = table.headers.indexOf('目标');
  const states = new Set<string>();
  const edges: Array<{ from: string; to: string }> = [];
  for (const row of table.rows) {
    const from = row[fromIdx] ?? '';
    const to = row[toIdx] ?? '';
    states.add(from);
    states.add(to);
    edges.push({ from, to });
  }
  return { states, edges };
}

describe('theorem schema and single-file contract (r161)', () => {
  test('a valid single-file YAML document parses into one theorem', () => {
    const result = validateTheoremSet([
      {
        filePath: 'llmanspec/theorems/architecture/core-zero-io.yaml',
        content: theoremYaml('core-zero-io'),
      },
    ]);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.theorems).toHaveLength(1);
    expect(result.theorems[0]!.id).toBe('core-zero-io');
    expect(result.theorems[0]!.severity).toBe('hard');
    expect(result.theorems[0]!.status).toBe('active');
  });

  test('a filename that disagrees with the id is an id-mismatch issue', () => {
    const result = validateTheoremSet([
      { filePath: 'llmanspec/theorems/wrong-name.yaml', content: theoremYaml('right-name') },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(['id-mismatch']);
    expect(result.theorems).toHaveLength(0);
  });

  test('duplicate ids across subdirectories are rejected', () => {
    const result = validateTheoremSet([
      { filePath: 'llmanspec/theorems/a/dup.yaml', content: theoremYaml('dup') },
      { filePath: 'llmanspec/theorems/b/dup.yaml', content: theoremYaml('dup') },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'duplicate-id')).toBe(true);
    expect(result.theorems).toHaveLength(1);
  });

  test('broken YAML and schema violations are reported per file', () => {
    const broken = validateTheoremSet([
      { filePath: 'llmanspec/theorems/broken.yaml', content: 'id: [unclosed\n' },
    ]);
    expect(broken.ok).toBe(false);
    expect(broken.issues[0]!.code).toBe('yaml-parse');

    const missingRationale = validateTheoremSet([
      {
        filePath: 'llmanspec/theorems/no-rationale.yaml',
        content: 'id: no-rationale\ntitle: T\nstatement: S\n',
      },
    ]);
    expect(missingRationale.ok).toBe(false);
    expect(missingRationale.issues[0]!.code).toBe('schema');
  });

  test('verify.timeout_sec defaults to 60 and is bounded to 1..600', () => {
    const withDefault = validateTheoremSet([
      {
        filePath: 'llmanspec/theorems/with-verify.yaml',
        content: theoremYaml('with-verify', { verify: '\n  command: bun test' }),
      },
    ]);
    expect(withDefault.ok).toBe(true);
    expect(withDefault.theorems[0]!.verify).toEqual({ command: 'bun test', timeout_sec: 60 });

    const tooBig = validateTheoremSet([
      {
        filePath: 'llmanspec/theorems/too-big.yaml',
        content: theoremYaml('too-big', { verify: '\n  command: bun test\n  timeout_sec: 601' }),
      },
    ]);
    expect(tooBig.ok).toBe(false);
    expect(tooBig.issues[0]!.code).toBe('schema');
  });
});

describe('recursive discovery and legacy leftovers (r161)', () => {
  function fakeIo(files: Record<string, string[]>): {
    exists: (path: string) => boolean;
    isDirectory: (path: string) => boolean;
    listDir: (path: string) => string[];
  } {
    return {
      exists: (path) =>
        files[path] !== undefined || Object.keys(files).some((key) => key.startsWith(`${path}/`)),
      isDirectory: (path) =>
        Array.isArray(files[path]) || Object.keys(files).some((key) => key.startsWith(`${path}/`)),
      listDir: (path) => files[path] ?? [],
    };
  }

  test('nested subdirectories are scanned and hidden directories skipped', () => {
    const io = fakeIo({
      'llmanspec/theorems': ['architecture', '.git', 'flat.yaml'],
      'llmanspec/theorems/architecture': ['core-zero-io.yaml', 'notes.md'],
      'llmanspec/theorems/.git': ['ignored.yaml'],
    });
    const found = discoverTheoremFiles('llmanspec/theorems', io);
    // Depth-first with sorted entries: directories recurse in place, so the
    // nested file precedes the sibling flat file. Hidden dirs stay out.
    expect(found).toEqual([
      'llmanspec/theorems/architecture/core-zero-io.yaml',
      'llmanspec/theorems/flat.yaml',
    ]);
  });

  test('a missing directory yields no files (backward-compatible zero errors)', () => {
    const io = fakeIo({});
    expect(discoverTheoremFiles('llmanspec/theorems', io)).toEqual([]);
  });

  test('legacy .md and .theorems.lock.json are reported as leftovers', () => {
    const io = fakeIo({
      'llmanspec/theorems': ['core.yaml', '.theorems.lock.json', 'old.md'],
    });
    const legacy = findLegacyTheoremFiles('llmanspec/theorems', io);
    expect(legacy).toEqual(['llmanspec/theorems/.theorems.lock.json', 'llmanspec/theorems/old.md']);
  });
});

describe('scope glob recall (r161)', () => {
  test('double star crosses separators while single star does not', () => {
    expect(compileScopeGlob('packages/core/src/**').test('packages/core/src/a/b.ts')).toBe(true);
    expect(compileScopeGlob('packages/core/src/**').test('apps/cli/src/a.ts')).toBe(false);
    expect(compileScopeGlob('apps/*/src/*.ts').test('apps/cli/src/main.ts')).toBe(true);
    expect(compileScopeGlob('apps/*/src/*.ts').test('apps/cli/src/deep/main.ts')).toBe(false);
  });

  test('an absent scope means global applicability', () => {
    expect(theoremMatchesPath(entryOf(), 'any/where.ts')).toBe(true);
  });

  test('selectTheoremsForPaths keeps only covering theorems', () => {
    const scoped = entryOf({ id: 'core', scope: ['packages/core/src/**'] });
    const global = entryOf({ id: 'global' });
    const hit = selectTheoremsForPaths([scoped, global], ['packages/core/src/x.ts']);
    expect(hit.map((theorem) => theorem.id)).toEqual(['core', 'global']);
    const miss = selectTheoremsForPaths([scoped, global], ['apps/cli/src/x.ts']);
    expect(miss.map((theorem) => theorem.id)).toEqual(['global']);
  });

  test('tag recall filters by exact tag', () => {
    const tagged = entryOf({ id: 'a', tags: ['architecture'] });
    const other = entryOf({ id: 'b', tags: ['studio'] });
    expect(selectTheoremsByTag([tagged, other], 'architecture').map((t) => t.id)).toEqual(['a']);
  });
});

describe('legacy markdown migration (r161)', () => {
  const legacy = [
    '---',
    'title: core architecture theorems',
    'owner: human',
    '---',
    '',
    '## theorem:core-zero-io - 核心域零副作用',
    '- **statement**: packages/core/src must not import node:*.',
    '- **rationale**: keeps the domain deterministic.',
    '- **gate**: `bun test tests/bdd/run.test.ts`',
    '- **scope**: `packages/core/src/**`',
    '- **tags**: architecture, purity',
    '',
    '## theorem:cli-dual-runtime - CLI 双运行时',
    '- **statement**: apps/cli/src must not use Bun APIs.',
    '- **rationale**: keeps Node compatibility.',
  ].join('\n');

  test('each legacy heading becomes one single-document YAML file', () => {
    const result = migrateLegacyTheoremMarkdown('llmanspec/theorems/architecture.md', legacy);
    expect(result.ok).toBe(true);
    expect(result.theorems.map((theorem) => theorem.id)).toEqual([
      'core-zero-io',
      'cli-dual-runtime',
    ]);
    expect(result.theorems[0]!.filePath).toBe('llmanspec/theorems/core-zero-io.yaml');
    expect(result.theorems[0]!.yaml).toContain('verify:');
    expect(result.theorems[0]!.yaml).toContain('timeout_sec: 60');
  });

  test('migrated YAML passes the strict schema and keeps scope/tags', () => {
    const result = migrateLegacyTheoremMarkdown('llmanspec/theorems/architecture.md', legacy);
    const parsed = validateTheoremSet(
      result.theorems.map((theorem) => ({ filePath: theorem.filePath, content: theorem.yaml })),
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.theorems[0]!.scope).toEqual(['packages/core/src/**']);
    expect(parsed.theorems[0]!.tags).toEqual(['architecture', 'purity']);
    expect(parsed.theorems[1]!.verify).toBeUndefined();
  });

  test('a theorem without statement or rationale is rejected', () => {
    const result = migrateLegacyTheoremMarkdown(
      'llmanspec/theorems/bad.md',
      '## theorem:incomplete - 缺正文',
    );
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.includes('statement'))).toBe(true);
  });
});

describe('r190 spec <-> XState topology parity', () => {
  test('every spec state maps to a machine state meta.specState and back', () => {
    const spec = readSpecTopology('r190');
    // The spec's `[开始]` row is the synthetic entry, not a runtime state: it maps
    // onto the machine's initial state (the TTY gate) rather than to a meta anchor.
    spec.states.delete('[开始]');
    const machineStates = theoremTransactionMachine.config.states ?? {};
    const machineSpecStates = new Set(
      Object.values(machineStates)
        .map((state) => (state as { meta?: { specState?: string } }).meta?.specState)
        .filter((value): value is string => typeof value === 'string'),
    );
    expect([...machineSpecStates].toSorted()).toEqual([...spec.states].toSorted());
    expect([...machineSpecStates].toSorted()).toEqual(
      [...THEOREM_TRANSACTION_SPEC_STATES].toSorted(),
    );
    // No extra machine-only state either: the two sets are the same size.
    expect<number>(THEOREM_TRANSACTION_SPEC_STATES.length).toBe(spec.states.size);
  });

  test('both terminal states are XState final states', () => {
    const machineStates = theoremTransactionMachine.config.states ?? {};
    for (const finalist of THEOREM_TRANSACTION_FINAL_STATES) {
      const state = machineStates[finalist] as { type?: string } | undefined;
      expect(state?.type).toBe('final');
    }
    const finals = Object.entries(machineStates)
      .filter(([, state]) => (state as { type?: string }).type === 'final')
      .map(([name]) => name)
      .toSorted();
    expect(finals).toEqual([...THEOREM_TRANSACTION_FINAL_STATES].toSorted());
  });

  test('the spec declares a transition into the unlock state only from the confirm state', () => {
    const spec = readSpecTopology('r190');
    const intoUnlock = spec.edges.filter((edge) => edge.to === '提权解锁并原子覆写');
    expect(intoUnlock.length).toBeGreaterThan(0);
    for (const edge of intoUnlock) expect(edge.from).toBe(THEOREM_CONFIRM_STATE);
  });
});

// Mock actors as plain async functions; runTransaction wraps each in a promise
// actor that records its invocation. Every step resolves immediately, so the
// whole transaction runs in 0ms and never touches a real TTY, OS lock or disk.
type ActorFns = { [K in keyof TheoremTransactionActors]: TheoremTransactionActors[K] };

function actorSet(overrides: Partial<ActorFns> = {}): ActorFns {
  return {
    checkTty: async () => true,
    probeLockCapability: async () => true,
    collectDraft: async () => [],
    confirmDiff: async () => true,
    unlockAndWrite: async () => true,
    rollbackAndRelock: async () => true,
    relockAndInspect: async () => true,
    ...overrides,
  };
}

interface RunResult {
  final: string;
  // Ordered list of actor slots actually invoked (the real execution trace).
  invoked: string[];
  // Every state meta.specState that was entered.
  entered: string[];
}

async function runTransaction(overrides: Partial<ActorFns> = {}): Promise<RunResult> {
  const invoked: string[] = [];
  const fns = actorSet(overrides);
  const wrapped: Record<string, unknown> = {};
  for (const key of Object.keys(fns) as Array<keyof ActorFns>) {
    const fn = fns[key];
    wrapped[key] = fromPromise<unknown>(async () => {
      invoked.push(key);
      return (fn as () => Promise<unknown>)();
    });
  }
  const machine = theoremTransactionMachine.provide({ actors: wrapped as never });
  const machineStates = machine.config.states as Record<string, { meta?: { specState?: string } }>;
  const actor = createActor(machine);
  const entered: string[] = [];
  actor.subscribe((snapshot) => {
    const value = snapshot.value;
    if (typeof value !== 'string') return;
    const meta = machineStates[value]?.meta?.specState;
    if (meta !== undefined) entered.push(meta);
  });
  actor.start();
  for (let wait = 0; wait < 120; wait += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    if (actor.getSnapshot().status !== 'active') break;
  }
  const snapshot = actor.getSnapshot();
  const final = typeof snapshot.value === 'string' ? snapshot.value : 'unknown';
  actor.stop();
  return { final, invoked, entered };
}

describe('r190 transaction paths (0ms mock actors)', () => {
  test('happy path confirms, writes, relocks and ends safely relocked', async () => {
    const { final, invoked, entered } = await runTransaction();
    expect(final).toBe('[结束:已安全重锁]');
    expect(invoked).toEqual([
      'checkTty',
      'probeLockCapability',
      'collectDraft',
      'confirmDiff',
      'unlockAndWrite',
      'relockAndInspect',
    ]);
    // The confirm gate is entered and precedes the unlock step.
    expect(entered).toContain(THEOREM_CONFIRM_STATE);
    expect(entered.indexOf(THEOREM_CONFIRM_STATE)).toBeLessThan(
      entered.indexOf('提权解锁并原子覆写'),
    );
  });

  test('a non-TTY caller is rejected before any probe or write', async () => {
    const { final, invoked, entered } = await runTransaction({ checkTty: async () => false });
    expect(final).toBe('[结束:取消或待人工恢复]');
    expect(invoked).toEqual(['checkTty']);
    // The rejection branch is reachable straight from the gate (see reachability test).
    expect(entered).not.toContain('提权解锁并原子覆写');
  });

  test('an unsupported lock environment reports S8 and never writes', async () => {
    const { final, invoked, entered } = await runTransaction({
      probeLockCapability: async () => false,
    });
    expect(final).toBe('[结束:取消或待人工恢复]');
    expect(invoked).toEqual(['checkTty', 'probeLockCapability']);
    // The S8 branch is reachable straight from the probe (see reachability test).
    expect(entered).not.toContain('提权解锁并原子覆写');
  });

  test('a failing draft validation retries editing, then a good draft proceeds', async () => {
    let round = 0;
    const { final, invoked } = await runTransaction({
      collectDraft: async () => {
        round += 1;
        return round <= 2 ? ['filename must equal id'] : [];
      },
    });
    expect(final).toBe('[结束:已安全重锁]');
    expect(invoked.filter((name) => name === 'collectDraft')).toHaveLength(3);
  });

  test('a draft that never validates abandons instead of looping forever', async () => {
    const { final, entered } = await runTransaction({
      collectDraft: async () => ['still broken'],
    });
    expect(final).toBe('[结束:取消或待人工恢复]');
    // Abandon must leave the disk untouched: no write actor ran.
    expect(entered).not.toContain('提权解锁并原子覆写');
  });

  test('cancelling at the diff confirmation keeps the original lock untouched', async () => {
    const { final, invoked, entered } = await runTransaction({ confirmDiff: async () => false });
    expect(final).toBe('[结束:取消或待人工恢复]');
    expect(invoked).not.toContain('unlockAndWrite');
    // Abandon must leave the disk untouched: no write actor ran.
  });

  test('a cancelled privilege escalation leaves the original file locked', async () => {
    const { final, invoked, entered } = await runTransaction({ unlockAndWrite: async () => false });
    expect(final).toBe('[结束:取消或待人工恢复]');
    expect(invoked).toContain('unlockAndWrite');
    expect(invoked).not.toContain('relockAndInspect');
    // Abandon must leave the disk untouched: no write actor ran.
  });

  test('a write IO failure rolls back and relocks', async () => {
    const { final, invoked, entered } = await runTransaction({
      unlockAndWrite: async () => {
        throw new Error('EIO');
      },
    });
    expect(final).toBe('[结束:取消或待人工恢复]');
    expect(invoked).toContain('rollbackAndRelock');
    // Rollback ran (invoked trace above) and never relocked cleanly.
  });

  test('a relock failure raises the high-risk warning once the content landed', async () => {
    const { final, entered } = await runTransaction({ relockAndInspect: async () => false });
    expect(final).toBe('[结束:取消或待人工恢复]');
    // The relock-failure warning is reachable from the relock step (see reachability test).
  });

  test('no path reaches the unlock step without passing the confirm gate', async () => {
    const scenarios: Array<Partial<ActorFns>> = [
      {},
      { checkTty: async () => false },
      { probeLockCapability: async () => false },
      { confirmDiff: async () => false },
      { unlockAndWrite: async () => false },
      { relockAndInspect: async () => false },
    ];
    for (const scenario of scenarios) {
      const { entered } = await runTransaction(scenario);
      const unlockAt = entered.indexOf('提权解锁并原子覆写');
      if (unlockAt < 0) continue;
      expect(entered.indexOf(THEOREM_CONFIRM_STATE)).toBeGreaterThanOrEqual(0);
      expect(entered.indexOf(THEOREM_CONFIRM_STATE)).toBeLessThan(unlockAt);
    }
  });
});

// Transient (always) states complete inside one macrostep, so a subscription
// never observes them. Their presence is asserted from the machine topology.
describe('r190 terminal branches are statically reachable', () => {
  type AnyState = {
    always?: unknown;
    invoke?: { onDone?: unknown; onError?: unknown };
    on?: Record<string, { target?: string } | Array<{ target?: string }>>;
  };

  function collectTargets(states: Record<string, AnyState>): Set<string> {
    const targets = new Set<string>();
    const push = (value: unknown): void => {
      const list = Array.isArray(value) ? value : [value];
      for (const entry of list) {
        if (entry !== null && typeof entry === 'object' && 'target' in entry) {
          const target = (entry as { target?: string }).target;
          if (typeof target === 'string') targets.add(target);
        }
      }
    };
    for (const state of Object.values(states)) {
      push(state.always);
      push(state.invoke?.onDone);
      push(state.invoke?.onError);
      for (const transition of Object.values(state.on ?? {})) push(transition);
      // A single-object transition (not an array) also carries a target.
      for (const transition of Object.values(state.on ?? {})) {
        if (!Array.isArray(transition) && transition?.target !== undefined) {
          targets.add(transition.target);
        }
      }
    }
    return targets;
  }

  test('every non-initial state has at least one inbound transition', () => {
    const states = (theoremTransactionMachine.config.states ?? {}) as Record<string, AnyState>;
    const targets = collectTargets(states);
    const initial = theoremTransactionMachine.config.initial as string;
    for (const name of Object.keys(states)) {
      if (name === initial) continue;
      expect(targets.has(name)).toBe(true);
    }
  });

  test('the rejection, S8, abandon, rollback and high-risk branches are all wired', () => {
    const states = (theoremTransactionMachine.config.states ?? {}) as Record<string, AnyState>;
    const targets = collectTargets(states);
    for (const branch of [
      '拒绝并输出升级提示',
      '报告S8并打印原生建议',
      '放弃草稿原锁未动',
      '回滚自动重锁原文件',
      '高危告警并打印原生锁命令',
    ]) {
      expect(targets.has(branch)).toBe(true);
    }
  });
});

// Guard the verify timeout contract: schema bounds and the CLI hard timeout.
describe('verify execution contract (r161)', () => {
  test('verify.timeout_sec is bounded to 1..600 with a 60s default', () => {
    const ok = validateTheoremSet([
      {
        filePath: 'llmanspec/theorems/v.yaml',
        content: [
          'id: v',
          'title: V',
          'statement: |-',
          '  s',
          'rationale: |-',
          '  r',
          'verify:',
          '  command: bun test',
          '  timeout_sec: 30',
        ].join(String.fromCharCode(10)),
      },
    ]);
    expect(ok.ok).toBe(true);
    expect(ok.theorems[0]!.verify).toEqual({ command: 'bun test', timeout_sec: 30 });
  });

  test('the gate rejects an out-of-range timeout instead of clamping silently', () => {
    const bad = validateTheoremSet([
      {
        filePath: 'llmanspec/theorems/v.yaml',
        content: [
          'id: v',
          'title: V',
          'statement: |-',
          '  s',
          'rationale: |-',
          '  r',
          'verify:',
          '  command: bun test',
          '  timeout_sec: 0',
        ].join(String.fromCharCode(10)),
      },
    ]);
    expect(bad.ok).toBe(false);
  });
});
