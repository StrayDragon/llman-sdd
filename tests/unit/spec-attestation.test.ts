import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  ATTESTATION_FILE_REL,
  ATTESTATION_MAX_ENTRIES,
  ATTESTATION_MAX_TTL_MS,
  ATTESTATION_MIN_TTL_MS,
  buildAttestationSlotKey,
  computeAdaptiveTtlMs,
  emptyAttestationStore,
  evaluateSpecAttestation,
  formatAttestationReuseSummary,
  formatAttestationRunLine,
  formatLocalTimestamp,
  formatLocalTimestampSameDay,
  matchesAttestationIgnore,
  normalizeAttestationIgnore,
  parseAttestationStore,
  upsertAttestationRecord,
  validateSpecCheckFlags,
  type AttestationRecord,
} from '@llman-sdd/core';

import {
  computeReadOnlyWorkspaceHash,
  detectCiContext,
  makeAttestedHarnessRunner,
} from '../../apps/cli/src/specAttestation.ts';

const CLI_ENTRY = resolve(import.meta.dir, '../../apps/cli/src/main.ts');

function runGit(cwd: string, args: string[]): void {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  }
}

function runCli(
  cwd: string,
  args: string[],
  envOverrides: Record<string, string | undefined> = {},
) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    'CI',
    'GITHUB_ACTIONS',
    'GITHUB_RUN_ID',
    'GITHUB_JOB',
    'GITHUB_RUN_ATTEMPT',
    'GITLAB_CI',
    'CI_JOB_ID',
    'BUILDKITE',
    'CIRCLECI',
    'LLMAN_SDD_CI_RUN_ID',
    'LLMAN_SDD_HARNESS_ACTIVE',
  ]) {
    delete env[key];
  }
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return spawnSync('bun', [CLI_ENTRY, ...args], { cwd, encoding: 'utf8', env });
}

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function initGitRepo(dir: string): void {
  runGit(dir, ['init', '-b', 'main']);
  runGit(dir, ['config', 'user.name', 'Test User']);
  runGit(dir, ['config', 'user.email', 'test@example.com']);
}

function makeRecord(overrides: Partial<AttestationRecord> = {}): AttestationRecord {
  const slotKey = overrides.slotKey ?? 'slot-1';
  return {
    slotKey,
    instanceRelPath: '.',
    kind: 'check',
    expandedCommand: 'bun test',
    workspaceHash: 'abc1234567890',
    ignorePatterns: ['llmanspec/changes/**', 'llmanspec/changes_deferred/**'],
    source: 'validate --check',
    durationMs: 10_000,
    finishedAtMs: 1_000_000,
    ttlMs: ATTESTATION_MIN_TTL_MS,
    ciRunId: null,
    ...overrides,
  };
}

describe('spec-attestation core pure logic', () => {
  test('computeAdaptiveTtlMs clamps between 15m and 2h with 1.7x multiplier', () => {
    expect(computeAdaptiveTtlMs(0)).toBe(ATTESTATION_MIN_TTL_MS);
    expect(computeAdaptiveTtlMs(5_000)).toBe(ATTESTATION_MIN_TTL_MS);
    expect(computeAdaptiveTtlMs(14 * 60 * 1000)).toBe(Math.round(14 * 60 * 1000 * 1.7));
    expect(computeAdaptiveTtlMs(90 * 60 * 1000)).toBe(ATTESTATION_MAX_TTL_MS);
  });

  test('normalizeAttestationIgnore merges defaults and matchesAttestationIgnore matches globs', () => {
    const patterns = normalizeAttestationIgnore(['./docs/generated/**', ' /notes/*.md ']);
    expect(patterns).toContain('llmanspec/changes/**');
    expect(patterns).toContain('llmanspec/changes_deferred/**');
    expect(patterns).toContain('docs/generated/**');
    expect(patterns).toContain('notes/*.md');

    expect(matchesAttestationIgnore('llmanspec/changes/foo/tasks.md', patterns)).toBe(true);
    expect(matchesAttestationIgnore('docs/generated/a/b.html', patterns)).toBe(true);
    expect(matchesAttestationIgnore('notes/readme.md', patterns)).toBe(true);
    expect(matchesAttestationIgnore('notes/sub/readme.md', patterns)).toBe(false);
    expect(matchesAttestationIgnore('src/app.ts', patterns)).toBe(false);
  });

  test('upsertAttestationRecord overwrites matching slot, prunes expired, and caps at 16 entries', () => {
    const now = 10_000_000;
    let store = emptyAttestationStore();
    store = upsertAttestationRecord(
      store,
      makeRecord({ slotKey: 'expired-slot', finishedAtMs: now - ATTESTATION_MIN_TTL_MS - 1 }),
      now,
    );
    expect(store.records.length).toBe(0);

    for (let i = 0; i < ATTESTATION_MAX_ENTRIES + 4; i += 1) {
      store = upsertAttestationRecord(
        store,
        makeRecord({ slotKey: `slot-${i}`, finishedAtMs: now + i }),
        now + i,
      );
    }
    expect(store.records.length).toBe(ATTESTATION_MAX_ENTRIES);
    expect(store.records[0]?.slotKey).toBe(`slot-${ATTESTATION_MAX_ENTRIES + 3}`);

    store = upsertAttestationRecord(
      store,
      makeRecord({ slotKey: 'slot-10', workspaceHash: 'updated-hash', finishedAtMs: now + 100 }),
      now + 100,
    );
    expect(store.records.filter((r) => r.slotKey === 'slot-10').length).toBe(1);
    expect(store.records.find((r) => r.slotKey === 'slot-10')?.workspaceHash).toBe('updated-hash');
  });

  test('validateSpecCheckFlags enforces CI rejection and mutual exclusion', () => {
    const ciDefer = validateSpecCheckFlags({
      isCi: true,
      forceCheck: false,
      deferSpecCheck: true,
      noCheck: false,
    });
    expect(ciDefer.ok).toBe(false);
    expect(ciDefer.message).toBe(
      'CI 环境禁止使用 --defer-spec-check（CI 必须执行完整规格 (spec) 检查）',
    );
    expect(
      validateSpecCheckFlags({
        isCi: false,
        forceCheck: false,
        deferSpecCheck: true,
        noCheck: false,
      }).ok,
    ).toBe(true);
    const forceDefer = validateSpecCheckFlags({
      isCi: false,
      forceCheck: true,
      deferSpecCheck: true,
      noCheck: false,
    });
    expect(forceDefer.ok).toBe(false);
    expect(forceDefer.message).toBe('--force-check 与 --defer-spec-check 不能同时使用');
    expect(
      validateSpecCheckFlags({
        isCi: false,
        forceCheck: true,
        deferSpecCheck: false,
        noCheck: true,
      }).ok,
    ).toBe(false);
    expect(
      validateSpecCheckFlags({
        isCi: false,
        forceCheck: false,
        deferSpecCheck: true,
        noCheck: true,
      }).ok,
    ).toBe(false);
  });

  test('evaluateSpecAttestation handles reuse, tree mismatch, expiry, corruption, and CI RunId isolation', () => {
    const now = 2_000_000;
    const rec = makeRecord({
      slotKey: 'k1',
      workspaceHash: 'h1',
      finishedAtMs: now - 5_000,
      ttlMs: 60_000,
    });
    const store = { version: 1 as const, records: [rec] };

    const reuse = evaluateSpecAttestation({
      store,
      storeCorrupted: false,
      slotKey: 'k1',
      workspaceHash: 'h1',
      workspaceUnavailableReason: null,
      isNonGit: false,
      forceCheck: false,
      isCi: false,
      ciRunId: null,
      nowMs: now,
    });
    expect(reuse.kind).toBe('reuse');

    const mismatch = evaluateSpecAttestation({
      store,
      storeCorrupted: false,
      slotKey: 'k1',
      workspaceHash: 'h2',
      workspaceUnavailableReason: null,
      isNonGit: false,
      forceCheck: false,
      isCi: false,
      ciRunId: null,
      nowMs: now,
    });
    expect(mismatch.kind).toBe('run');

    const expired = evaluateSpecAttestation({
      store,
      storeCorrupted: false,
      slotKey: 'k1',
      workspaceHash: 'h1',
      workspaceUnavailableReason: null,
      isNonGit: false,
      forceCheck: false,
      isCi: false,
      ciRunId: null,
      nowMs: now + 70_000,
      tzOffsetMinutes: 540,
    });
    expect(expired.kind).toBe('run');
    expect(expired.reason).toContain('验收凭证已过期（有效至 ');
    expect(expired.reason).toContain('+09:00）');

    const ciRec = makeRecord({
      slotKey: 'k1',
      workspaceHash: 'h1',
      finishedAtMs: now - 1_000,
      ttlMs: 60_000,
      ciRunId: 'gh:42:1:test',
    });
    const ciStore = { version: 1 as const, records: [ciRec] };
    expect(
      evaluateSpecAttestation({
        store: ciStore,
        storeCorrupted: false,
        slotKey: 'k1',
        workspaceHash: 'h1',
        workspaceUnavailableReason: null,
        isNonGit: false,
        forceCheck: false,
        isCi: true,
        ciRunId: 'gh:42:1:test',
        nowMs: now,
      }).kind,
    ).toBe('reuse');
    expect(
      evaluateSpecAttestation({
        store: ciStore,
        storeCorrupted: false,
        slotKey: 'k1',
        workspaceHash: 'h1',
        workspaceUnavailableReason: null,
        isNonGit: false,
        forceCheck: false,
        isCi: true,
        ciRunId: 'gh:99:1:test',
        nowMs: now,
      }).kind,
    ).toBe('run');
    expect(
      evaluateSpecAttestation({
        store,
        storeCorrupted: false,
        slotKey: 'k1',
        workspaceHash: 'h1',
        workspaceUnavailableReason: null,
        isNonGit: false,
        forceCheck: false,
        isCi: true,
        ciRunId: 'gh:42:1:test',
        nowMs: now,
      }).kind,
    ).toBe('run');

    expect(parseAttestationStore('{not valid json').corrupted).toBe(true);
    expect(
      buildAttestationSlotKey({
        instanceRelPath: '.',
        kind: 'check',
        expandedCommand: 'bun test',
        ignorePatterns: ['a'],
      }),
    ).not.toBe(
      buildAttestationSlotKey({
        instanceRelPath: '.',
        kind: 'check',
        expandedCommand: 'bun test',
        ignorePatterns: ['a', 'b'],
      }),
    );
  });

  test('formatLocalTimestamp and formatLocalTimestampSameDay support multiple timezones and day boundaries', () => {
    const utcMs = Date.UTC(2026, 11, 13, 5, 12, 20);
    expect(formatLocalTimestamp(utcMs, 0)).toBe('2026-12-13 05:12:20+00:00');
    expect(formatLocalTimestamp(utcMs, 540)).toBe('2026-12-13 14:12:20+09:00');
    expect(formatLocalTimestamp(utcMs, -300)).toBe('2026-12-13 00:12:20-05:00');
    expect(formatLocalTimestamp(utcMs, 330)).toBe('2026-12-13 10:42:20+05:30');

    const sameDayExpires = utcMs + 15 * 60 * 1000;
    expect(formatLocalTimestampSameDay(sameDayExpires, utcMs, 540)).toBe('14:27:20');
    const lateUtcMs = Date.UTC(2026, 11, 13, 14, 55, 0);
    const nextDayExpires = lateUtcMs + 15 * 60 * 1000;
    expect(formatLocalTimestampSameDay(nextDayExpires, lateUtcMs, 540)).toBe(
      '2026-12-14 00:10:00+09:00',
    );
  });

  test('formatAttestationReuseSummary merges check+dangling into one natural-language line with clickable path', () => {
    const issuedCheck = Date.UTC(2026, 11, 13, 5, 12, 19);
    const issuedDangling = Date.UTC(2026, 11, 13, 5, 12, 20);
    const checkRec = makeRecord({
      slotKey: 's-check',
      kind: 'check',
      workspaceHash: '3b8f7fc499999999',
      source: 'validate --check',
      durationMs: 90_000,
      finishedAtMs: issuedCheck,
      ttlMs: 15 * 60 * 1000,
    });
    const danglingRec = makeRecord({
      slotKey: 's-dangling',
      kind: 'dangling',
      workspaceHash: '3b8f7fc499999999',
      source: 'validate --check',
      durationMs: 1_000,
      finishedAtMs: issuedDangling,
      ttlMs: 15 * 60 * 1000,
    });

    const merged = formatAttestationReuseSummary(
      [
        { kind: 'check', record: checkRec, remainingMs: 13 * 60 * 1000 + 52_000 },
        { kind: 'dangling', record: danglingRec, remainingMs: 13 * 60 * 1000 + 53_000 },
      ],
      { tzOffsetMinutes: 540 },
    );
    expect(merged).toEqual([
      '[INFO] 复用规格 (spec) 验收凭证（check, dangling）：树 3b8f7fc4，由 validate --check 于 2026-12-13 14:12:20+09:00 通过（耗时 1m31s），有效至 14:27:19（剩余 13m52s） · .llman-sdd/attestations.json',
    ]);
    expect(merged[0]).not.toMatch(/\b(kind|tree|路径)=/u);

    const single = formatAttestationReuseSummary(
      [{ kind: 'dangling', record: danglingRec, remainingMs: 13 * 60 * 1000 + 53_000 }],
      { tzOffsetMinutes: 540 },
    );
    expect(single[0]).toStartWith('[INFO] 复用规格 (spec) 验收凭证（dangling）：');
    expect(single[0]).toEndWith(' · .llman-sdd/attestations.json');

    const diffSource = formatAttestationReuseSummary(
      [
        { kind: 'check', record: checkRec, remainingMs: 60_000 },
        {
          kind: 'dangling',
          record: { ...danglingRec, source: 'change archive' },
          remainingMs: 60_000,
        },
      ],
      { tzOffsetMinutes: 540 },
    );
    expect(diffSource.length).toBe(2);

    const runLine = formatAttestationRunLine(
      'check',
      '验收凭证已过期（有效至 2026-12-13 14:27:20+09:00）',
    );
    expect(runLine).toBe(
      '[INFO] 执行规格 (spec) 检查（check）：验收凭证已过期（有效至 2026-12-13 14:27:20+09:00） · .llman-sdd/attestations.json',
    );
  });
});

describe('spec-attestation read-only Git fingerprinting & runner', () => {
  test('dirty-before-commit hash equals clean-after-commit hash and ignores llmanspec/changes/**', () => {
    const dir = makeTempDir('llman-sdd-attest-git-');
    try {
      initGitRepo(dir);
      mkdirSync(join(dir, 'src'), { recursive: true });
      mkdirSync(join(dir, 'llmanspec/changes/c1'), { recursive: true });
      writeFileSync(join(dir, 'src/index.ts'), 'export const x = 1;\n', 'utf8');
      writeFileSync(join(dir, 'llmanspec/changes/c1/tasks.md'), '- [ ] T1\n', 'utf8');
      runGit(dir, ['add', '-A']);
      runGit(dir, ['commit', '-m', 'init']);

      writeFileSync(join(dir, 'src/index.ts'), 'export const x = 2;\n', 'utf8');
      const dirtyBefore = computeReadOnlyWorkspaceHash(dir);
      expect(dirtyBefore.status).toBe('ok');

      runGit(dir, ['add', '-A']);
      runGit(dir, ['commit', '-m', 'update x']);
      const cleanAfter = computeReadOnlyWorkspaceHash(dir);
      expect(cleanAfter.status).toBe('ok');
      if (dirtyBefore.status === 'ok' && cleanAfter.status === 'ok') {
        expect(cleanAfter.hash).toBe(dirtyBefore.hash);
      }

      writeFileSync(join(dir, 'llmanspec/changes/c1/tasks.md'), '- [x] T1\n', 'utf8');
      const afterTaskTick = computeReadOnlyWorkspaceHash(dir);
      expect(afterTaskTick.status).toBe('ok');
      if (cleanAfter.status === 'ok' && afterTaskTick.status === 'ok') {
        expect(afterTaskTick.hash).toBe(cleanAfter.hash);
      }

      mkdirSync(join(dir, 'docs/generated'), { recursive: true });
      writeFileSync(join(dir, 'docs/generated/out.txt'), 'v1\n', 'utf8');
      const withIgnoreV1 = computeReadOnlyWorkspaceHash(dir, ['docs/generated/**']);
      writeFileSync(join(dir, 'docs/generated/out.txt'), 'v2\n', 'utf8');
      const withIgnoreV2 = computeReadOnlyWorkspaceHash(dir, ['docs/generated/**']);
      expect(withIgnoreV1.status).toBe('ok');
      expect(withIgnoreV2.status).toBe('ok');
      if (withIgnoreV1.status === 'ok' && withIgnoreV2.status === 'ok') {
        expect(withIgnoreV2.hash).toBe(withIgnoreV1.hash);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('non-Git directory falls back silently without creating .llman-sdd/attestations.json', () => {
    const dir = makeTempDir('llman-sdd-attest-nongit-');
    try {
      const fp = computeReadOnlyWorkspaceHash(dir);
      expect(fp.status).toBe('non-git');

      let runs = 0;
      const runner = makeAttestedHarnessRunner({
        inner: {
          run: () => {
            runs += 1;
            return { exitCode: 0, output: '' };
          },
        },
        instanceRoot: dir,
        source: 'validate --check',
        forceCheck: false,
        ci: { isCi: false, ciRunId: null },
      });
      runner.run('echo ok', dir, 'check');
      runner.run('echo ok', dir, 'check');
      expect(runs).toBe(2);
      expect(existsSync(join(dir, ATTESTATION_FILE_REL))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('makeAttestedHarnessRunner reuses across commit, writes idempotent .llman-sdd/.gitignore, and respects --force-check', () => {
    const dir = makeTempDir('llman-sdd-attest-runner-');
    try {
      initGitRepo(dir);
      writeFileSync(join(dir, 'app.ts'), 'export const a = 1;\n', 'utf8');
      runGit(dir, ['add', '-A']);
      runGit(dir, ['commit', '-m', 'init']);

      let runs = 0;
      const inner = {
        run: () => {
          runs += 1;
          return { exitCode: 0, output: '' };
        },
      };

      const r1 = makeAttestedHarnessRunner({
        inner,
        instanceRoot: dir,
        source: 'validate --check',
        forceCheck: false,
        ci: { isCi: false, ciRunId: null },
      });
      expect(r1.run('bun test', dir, 'check').exitCode).toBe(0);
      expect(runs).toBe(1);
      expect(existsSync(join(dir, ATTESTATION_FILE_REL))).toBe(true);
      expect(readFileSync(join(dir, '.llman-sdd/.gitignore'), 'utf8')).toBe('*\n');

      const r2Logs: string[] = [];
      const r2 = makeAttestedHarnessRunner({
        inner,
        instanceRoot: dir,
        source: 'change archive',
        forceCheck: false,
        ci: { isCi: false, ciRunId: null },
        tzOffsetMinutes: 540,
        log: (line) => r2Logs.push(line),
      });
      expect(r2.run('bun test', dir, 'check').exitCode).toBe(0);
      expect(runs).toBe(1);
      expect(r2.run('bun run check:dangling', dir, 'dangling').exitCode).toBe(0);
      r2.flush();
      expect(runs).toBe(2);
      expect(r2Logs.length).toBe(2);
      expect(r2Logs[0]).toContain('[INFO] 复用规格 (spec) 验收凭证（check）：');
      expect(r2Logs[0]).toEndWith(' · .llman-sdd/attestations.json');
      expect(r2Logs[1]).toContain('[INFO] 执行规格 (spec) 检查（dangling）：');
      expect(r2Logs[1]).toEndWith(' · .llman-sdd/attestations.json');

      const r3Logs: string[] = [];
      const r3 = makeAttestedHarnessRunner({
        inner,
        instanceRoot: dir,
        source: 'change archive',
        forceCheck: false,
        ci: { isCi: false, ciRunId: null },
        tzOffsetMinutes: 540,
        log: (line) => r3Logs.push(line),
      });
      expect(r3.run('bun test', dir, 'check').exitCode).toBe(0);
      expect(r3.run('bun run check:dangling', dir, 'dangling').exitCode).toBe(0);
      r3.flush();
      expect(runs).toBe(2);
      expect(r3Logs.length).toBe(2);

      const rForce = makeAttestedHarnessRunner({
        inner,
        instanceRoot: dir,
        source: 'validate --check',
        forceCheck: true,
        ci: { isCi: false, ciRunId: null },
        log: () => {},
      });
      expect(rForce.run('bun test', dir, 'check').exitCode).toBe(0);
      expect(rForce.run('bun run check:dangling', dir, 'dangling').exitCode).toBe(0);
      rForce.flush();
      expect(runs).toBe(4);

      const rMergedLogs: string[] = [];
      const rMerged = makeAttestedHarnessRunner({
        inner,
        instanceRoot: dir,
        source: 'validate --check',
        forceCheck: false,
        ci: { isCi: false, ciRunId: null },
        tzOffsetMinutes: 540,
        log: (line) => rMergedLogs.push(line),
      });
      expect(rMerged.run('bun test', dir, 'check').exitCode).toBe(0);
      expect(rMerged.run('bun run check:dangling', dir, 'dangling').exitCode).toBe(0);
      rMerged.flush();
      expect(runs).toBe(4);
      expect(rMergedLogs.length).toBe(1);
      expect(rMergedLogs[0]).toContain('[INFO] 复用规格 (spec) 验收凭证（check, dangling）：');
      expect(rMergedLogs[0]).toEndWith(' · .llman-sdd/attestations.json');

      writeFileSync(join(dir, 'app.ts'), 'export const a = 2;\n', 'utf8');
      const rAfterEdit = makeAttestedHarnessRunner({
        inner,
        instanceRoot: dir,
        source: 'validate --check',
        forceCheck: false,
        ci: { isCi: false, ciRunId: null },
        log: () => {},
      });
      expect(rAfterEdit.run('bun test', dir, 'check').exitCode).toBe(0);
      rAfterEdit.flush();
      expect(runs).toBe(5);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('detectCiContext extracts GitHub Actions and GitLab CI run IDs', () => {
    expect(detectCiContext({})).toEqual({ isCi: false, ciRunId: null });
    expect(
      detectCiContext({
        CI: 'true',
        GITHUB_ACTIONS: 'true',
        GITHUB_RUN_ID: '12345',
        GITHUB_RUN_ATTEMPT: '2',
        GITHUB_JOB: 'qa',
      }),
    ).toEqual({ isCi: true, ciRunId: 'gh:12345:2:qa' });
    expect(detectCiContext({ GITLAB_CI: 'true', CI_JOB_ID: '999' })).toEqual({
      isCi: true,
      ciRunId: 'gl:999',
    });
  });

  test('CLI validate --check reuses attestation and rejects --defer-spec-check in CI with exit 2', () => {
    const dir = makeTempDir('llman-sdd-attest-cli-');
    try {
      initGitRepo(dir);
      mkdirSync(join(dir, 'llmanspec/specs'), { recursive: true });
      writeFileSync(
        join(dir, 'llmanspec/config.yaml'),
        'schema: spec-driven\nspecs:\n  check_command: "echo 1 >> run-count.log"\n  check_dangling_bdd_command: "echo d >> run-count.log"\n',
        'utf8',
      );
      writeFileSync(
        join(dir, 'llmanspec/specs/sample.feature'),
        [
          '# language: zh-CN',
          '# purpose: 示例能力',
          '@spec:sample',
          '功能: sample',
          '',
          '  @req:r1',
          '  规则: 校验凭证复用',
          '',
          '    场景: 基本场景',
          '      假如 仓库存在示例规格',
          '      当 执行校验',
          '      那么 校验通过',
        ].join('\n') + '\n',
        'utf8',
      );
      writeFileSync(join(dir, '.gitignore'), 'run-count.log\n', 'utf8');
      runGit(dir, ['add', '-A']);
      runGit(dir, ['commit', '-m', 'init']);

      const res1 = runCli(dir, ['validate', '--specs', '--check']);
      if (res1.status !== 0) {
        throw new Error(`validate failed: stdout=${res1.stdout} stderr=${res1.stderr}`);
      }
      expect(res1.status).toBe(0);
      expect(res1.stderr).toContain('[INFO] 执行规格 (spec) 检查（check）：');
      expect(res1.stderr).toContain(' · .llman-sdd/attestations.json');
      expect(readFileSync(join(dir, 'run-count.log'), 'utf8').trim().split('\n').length).toBe(2);

      const res2 = runCli(dir, ['validate', '--specs', '--check']);
      expect(res2.status).toBe(0);
      const reuseLines = res2.stderr
        .split('\n')
        .filter((line) => line.includes('[INFO] 复用规格 (spec) 验收凭证'));
      expect(reuseLines.length).toBe(1);
      expect(reuseLines[0]).toContain('复用规格 (spec) 验收凭证（check, dangling）：');
      expect(reuseLines[0]).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}/u);
      expect(reuseLines[0]).toEndWith(' · .llman-sdd/attestations.json');
      expect(readFileSync(join(dir, 'run-count.log'), 'utf8').trim().split('\n').length).toBe(2);

      const resDeferLocal = runCli(dir, ['validate', '--specs', '--check', '--defer-spec-check']);
      expect(resDeferLocal.status).toBe(0);
      expect(resDeferLocal.stderr).toContain(
        '[INFO] 规格 (spec) 检查已延后至 CI（--defer-spec-check，本地不签发验收凭证，待 CI 终审）',
      );
      expect(readFileSync(join(dir, 'run-count.log'), 'utf8').trim().split('\n').length).toBe(2);

      const resDeferCi = runCli(dir, ['validate', '--specs', '--check', '--defer-spec-check'], {
        CI: 'true',
      });
      expect(resDeferCi.status).toBe(2);

      mkdirSync(join(dir, 'llmanspec/changes/demo-c1'), { recursive: true });
      writeFileSync(
        join(dir, 'llmanspec/changes/demo-c1/proposal.md'),
        [
          '---',
          'id: demo-c1',
          'needs_specs_change: true',
          '---',
          '# demo-c1',
          '',
          '## Why',
          'Test attestation reuse across archive.',
        ].join('\n') + '\n',
        'utf8',
      );
      writeFileSync(join(dir, 'llmanspec/changes/demo-c1/tasks.md'), '- [ ] T1\n', 'utf8');
      runGit(dir, ['add', '-A']);
      runGit(dir, ['commit', '-m', 'add demo change']);

      const startRes = runCli(dir, ['change', 'start', 'demo-c1']);
      if (startRes.status !== 0) {
        throw new Error(`change start failed: ${startRes.stderr}`);
      }
      writeFileSync(
        join(dir, 'llmanspec/specs/sample.feature'),
        [
          '# language: zh-CN',
          '# purpose: 示例能力（已更新）',
          '@spec:sample',
          '功能: sample',
          '',
          '  @req:r1',
          '  规则: 校验凭证复用',
          '',
          '    场景: 基本场景',
          '      假如 仓库存在示例规格',
          '      当 执行校验',
          '      那么 校验通过',
        ].join('\n') + '\n',
        'utf8',
      );
      const resBranchCheck = runCli(dir, ['validate', '--specs', '--check']);
      expect(resBranchCheck.status).toBe(0);
      expect(readFileSync(join(dir, 'run-count.log'), 'utf8').trim().split('\n').length).toBe(4);

      writeFileSync(join(dir, 'llmanspec/changes/demo-c1/tasks.md'), '- [x] T1\n', 'utf8');
      runGit(dir, ['add', '-A']);
      runGit(dir, ['commit', '-m', 'complete T1']);

      const archRes = runCli(dir, ['change', 'archive', 'demo-c1']);
      if (archRes.status !== 0) {
        throw new Error(`change archive failed: stdout=${archRes.stdout} stderr=${archRes.stderr}`);
      }
      const archReuseLines = archRes.stderr
        .split('\n')
        .filter((line) => line.includes('[INFO] 复用规格 (spec) 验收凭证'));
      expect(archReuseLines.length).toBe(1);
      expect(archReuseLines[0]).toContain('复用规格 (spec) 验收凭证（check, dangling）：');
      expect(readFileSync(join(dir, 'run-count.log'), 'utf8').trim().split('\n').length).toBe(4);

      const archDeferCi = runCli(dir, ['change', 'archive', 'demo-c1', '--defer-spec-check'], {
        CI: 'true',
      });
      expect(archDeferCi.status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
