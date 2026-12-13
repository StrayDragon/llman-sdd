/**
 * CLI adapter for read-only Git workspace fingerprinting, CI detection,
 * and atomic `.llman-sdd/attestations.json` persistence (spec-validation r223).
 *
 * Dual-runtime safe (cli-dual-runtime): uses only standard `node:*` APIs.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import {
  ATTESTATION_FILE_REL,
  buildAttestationSlotKey,
  computeAdaptiveTtlMs,
  emptyAttestationStore,
  evaluateSpecAttestation,
  formatAttestationReuseSummary,
  formatAttestationRunLine,
  matchesAttestationIgnore,
  normalizeAttestationIgnore,
  parseAttestationStore,
  upsertAttestationRecord,
  type AttestationReuseEntry,
  type AttestationStore,
  type HarnessCommandKind,
  type HarnessRunner,
} from '@llman-sdd/core';

import { ensureLocalStateGitignore } from './commands/studioShared.ts';

export interface CiContext {
  readonly isCi: boolean;
  readonly ciRunId: string | null;
}

export type WorkspaceFingerprintResult =
  | {
      readonly status: 'ok';
      readonly gitRoot: string;
      readonly hash: string;
      readonly ignorePatterns: readonly string[];
    }
  | { readonly status: 'non-git' }
  | { readonly status: 'unavailable'; readonly gitRoot: string; readonly reason: string };

let tmpWriteSeq = 0;

/** Detect CI environment and stable per-job run identifier from process env. */
export function detectCiContext(env: NodeJS.ProcessEnv = process.env): CiContext {
  const ciFlag = (env.CI ?? '').trim().toLowerCase();
  const isCi =
    ciFlag === 'true' ||
    ciFlag === '1' ||
    env.GITHUB_ACTIONS === 'true' ||
    env.GITLAB_CI === 'true' ||
    env.BUILDKITE === 'true' ||
    env.CIRCLECI === 'true';
  if (!isCi) return { isCi: false, ciRunId: null };
  if (env.GITHUB_RUN_ID) {
    const job = env.GITHUB_JOB ?? 'default';
    const attempt = env.GITHUB_RUN_ATTEMPT ?? '1';
    return { isCi: true, ciRunId: `gh:${env.GITHUB_RUN_ID}:${attempt}:${job}` };
  }
  if (env.GITLAB_CI === 'true' && env.CI_JOB_ID) {
    return { isCi: true, ciRunId: `gl:${env.CI_JOB_ID}` };
  }
  if (env.LLMAN_SDD_CI_RUN_ID && env.LLMAN_SDD_CI_RUN_ID.trim() !== '') {
    return { isCi: true, ciRunId: env.LLMAN_SDD_CI_RUN_ID.trim() };
  }
  return { isCi: true, ciRunId: null };
}

function runGitBuf(cwd: string, args: readonly string[]): { ok: boolean; stdout: Buffer } {
  const res = spawnSync('git', [...args], {
    cwd,
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error !== undefined || res.status !== 0) {
    return { ok: false, stdout: Buffer.alloc(0) };
  }
  return { ok: true, stdout: res.stdout ?? Buffer.alloc(0) };
}

function gitBlobSha1(content: Buffer): string {
  const header = Buffer.from(`blob ${content.byteLength}\0`, 'utf8');
  return createHash('sha1').update(header).update(content).digest('hex');
}

function parseLsTreeEntries(buf: Buffer): {
  entries: Map<string, string>;
  hasSubmodule: boolean;
} {
  const entries = new Map<string, string>();
  let hasSubmodule = false;
  let offset = 0;
  while (offset < buf.length) {
    const nul = buf.indexOf(0, offset);
    if (nul === -1) break;
    const record = buf.subarray(offset, nul).toString('utf8');
    offset = nul + 1;
    const tab = record.indexOf('\t');
    if (tab === -1) continue;
    const meta = record.slice(0, tab);
    const relPath = record.slice(tab + 1);
    const parts = meta.split(' ');
    const mode = parts[0] ?? '';
    const sha = parts[2] ?? '';
    if (mode === '160000') {
      hasSubmodule = true;
      break;
    }
    if (relPath !== '' && sha !== '') {
      entries.set(relPath, `${mode}:${sha}`);
    }
  }
  return { entries, hasSubmodule };
}

/**
 * Zero-write two-phase Git workspace fingerprint:
 * 1. Read committed tree from `git ls-tree -r --full-tree -z HEAD`.
 * 2. Overlay only dirty/untracked files from `git status --porcelain=v1 -z -uall`
 *    by hashing their contents in memory with Git's exact blob SHA-1 formula.
 * 3. Filter ignore patterns and reduce sorted entries to a SHA-256 digest.
 */
export function computeReadOnlyWorkspaceHash(
  cwd: string,
  userIgnore?: readonly string[] | null,
): WorkspaceFingerprintResult {
  const ignorePatterns = normalizeAttestationIgnore(userIgnore);
  const topRes = runGitBuf(cwd, ['rev-parse', '--show-toplevel']);
  if (!topRes.ok) return { status: 'non-git' };
  const gitRoot = topRes.stdout.toString('utf8').trim();
  if (gitRoot === '') return { status: 'non-git' };

  const headRes = runGitBuf(gitRoot, ['rev-parse', '--verify', 'HEAD']);
  if (!headRes.ok) return { status: 'non-git' };

  const fmtRes = runGitBuf(gitRoot, ['rev-parse', '--show-object-format']);
  if (fmtRes.ok) {
    const fmt = fmtRes.stdout.toString('utf8').trim();
    if (fmt !== '' && fmt !== 'sha1') {
      return {
        status: 'unavailable',
        gitRoot,
        reason: `非 sha1 Git 对象格式（${fmt}），跳过凭证复用`,
      };
    }
  }

  const lsTreeRes = runGitBuf(gitRoot, ['ls-tree', '-r', '--full-tree', '-z', 'HEAD']);
  if (!lsTreeRes.ok) {
    return { status: 'unavailable', gitRoot, reason: 'git ls-tree 读取失败' };
  }
  const { entries, hasSubmodule } = parseLsTreeEntries(lsTreeRes.stdout);
  if (hasSubmodule) {
    return {
      status: 'unavailable',
      gitRoot,
      reason: '仓库包含 Git submodule，无法确定性计算工作区指纹',
    };
  }

  const statusRes = runGitBuf(gitRoot, ['status', '--porcelain=v1', '-z', '-uall']);
  if (!statusRes.ok) {
    return { status: 'unavailable', gitRoot, reason: 'git status 读取失败' };
  }

  const statusBuf = statusRes.stdout;
  let offset = 0;
  while (offset < statusBuf.length) {
    const nul = statusBuf.indexOf(0, offset);
    if (nul === -1) break;
    const entry = statusBuf.subarray(offset, nul).toString('utf8');
    offset = nul + 1;
    if (entry.length < 4) continue;
    const x = entry[0]!;
    const y = entry[1]!;
    const relPath = entry.slice(3);

    if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')) {
      return { status: 'unavailable', gitRoot, reason: '工作区存在未解决的合并冲突' };
    }

    if (x === 'R' || x === 'C') {
      const oldNul = statusBuf.indexOf(0, offset);
      if (oldNul === -1) {
        return { status: 'unavailable', gitRoot, reason: 'git status 重命名记录解析异常' };
      }
      const oldPath = statusBuf.subarray(offset, oldNul).toString('utf8');
      offset = oldNul + 1;
      if (x === 'R') entries.delete(oldPath);
    }

    const isDeleted = y === 'D' || (x === 'D' && y === ' ');
    if (isDeleted) {
      entries.delete(relPath);
      continue;
    }

    if (matchesAttestationIgnore(relPath, ignorePatterns)) {
      continue;
    }

    const absPath = join(gitRoot, relPath);
    try {
      const st = lstatSync(absPath);
      if (st.isSymbolicLink()) {
        const linkTarget = readlinkSync(absPath);
        const sha = gitBlobSha1(Buffer.from(linkTarget, 'utf8'));
        entries.set(relPath, `120000:${sha}`);
      } else if (st.isFile()) {
        const content = readFileSync(absPath);
        const sha = gitBlobSha1(content);
        const mode = (st.mode & 0o111) !== 0 ? '100755' : '100644';
        entries.set(relPath, `${mode}:${sha}`);
      } else {
        return {
          status: 'unavailable',
          gitRoot,
          reason: `变更路径 ${relPath} 为非常规文件类型，跳过凭证复用`,
        };
      }
    } catch {
      return {
        status: 'unavailable',
        gitRoot,
        reason: `读取变更文件 ${relPath} 失败，跳过凭证复用`,
      };
    }
  }

  const digest = createHash('sha256');
  const sortedPaths = [...entries.keys()]
    .filter((p) => !matchesAttestationIgnore(p, ignorePatterns))
    .toSorted();
  for (const relPath of sortedPaths) {
    digest.update(relPath);
    digest.update('\0');
    digest.update(entries.get(relPath)!);
    digest.update('\n');
  }

  return {
    status: 'ok',
    gitRoot,
    hash: digest.digest('hex'),
    ignorePatterns,
  };
}

function readAttestationFile(gitRoot: string): { store: AttestationStore; corrupted: boolean } {
  const filePath = join(gitRoot, ATTESTATION_FILE_REL);
  if (!existsSync(filePath)) return { store: emptyAttestationStore(), corrupted: false };
  try {
    const raw = readFileSync(filePath, 'utf8');
    return parseAttestationStore(raw);
  } catch {
    return { store: emptyAttestationStore(), corrupted: true };
  }
}

function writeAttestationFileAtomic(gitRoot: string, store: AttestationStore): void {
  ensureLocalStateGitignore(gitRoot);
  const targetPath = join(gitRoot, ATTESTATION_FILE_REL);
  const dir = dirname(targetPath);
  mkdirSync(dir, { recursive: true });
  tmpWriteSeq += 1;
  const tmpPath = `${targetPath}.tmp.${process.pid}.${tmpWriteSeq}`;
  writeFileSync(tmpPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, targetPath);
}

export interface AttestedHarnessRunner extends HarnessRunner {
  flush(): void;
}

function getLocalTzOffsetMinutes(epochMs: number): number {
  const offset = -new Date(epochMs).getTimezoneOffset();
  return offset === 0 ? 0 : offset;
}

/**
 * Wrap a raw `HarnessRunner` with read-only Git workspace attestation reuse,
 * adaptive TTL persistence, and stderr observability logging.
 */
export function makeAttestedHarnessRunner(opts: {
  inner: HarnessRunner;
  instanceRoot: string;
  source: string;
  forceCheck: boolean;
  userIgnore?: readonly string[] | null;
  ci?: CiContext;
  tzOffsetMinutes?: number;
  log?: (line: string) => void;
}): AttestedHarnessRunner {
  const ci = opts.ci ?? detectCiContext();
  const log = opts.log ?? ((line: string) => console.error(line));
  const pendingReuses: AttestationReuseEntry[] = [];
  let cachedFingerprint: WorkspaceFingerprintResult | null = null;
  const getFingerprint = (): WorkspaceFingerprintResult => {
    if (cachedFingerprint === null) {
      cachedFingerprint = computeReadOnlyWorkspaceHash(opts.instanceRoot, opts.userIgnore);
    }
    return cachedFingerprint;
  };

  const flush = (): void => {
    if (pendingReuses.length === 0) return;
    const tzOffsetMinutes = opts.tzOffsetMinutes ?? getLocalTzOffsetMinutes(Date.now());
    const lines = formatAttestationReuseSummary(pendingReuses, {
      tzOffsetMinutes,
      filePath: ATTESTATION_FILE_REL,
    });
    pendingReuses.length = 0;
    for (const line of lines) {
      log(line);
    }
  };

  return {
    flush,
    run(command: string, cwd: string, kind: HarnessCommandKind = 'check') {
      const fp = getFingerprint();
      const ignorePatterns = normalizeAttestationIgnore(opts.userIgnore);

      if (fp.status === 'non-git') {
        flush();
        return opts.inner.run(command, cwd, kind);
      }

      const gitRoot = fp.gitRoot;
      const relInst = relative(resolve(gitRoot), resolve(opts.instanceRoot)).replaceAll('\\', '/');
      const instanceRelPath = relInst === '' ? '.' : relInst;
      const slotKey = buildAttestationSlotKey({
        instanceRelPath,
        kind,
        expandedCommand: command,
        ignorePatterns,
      });

      const { store, corrupted } = readAttestationFile(gitRoot);
      const nowMs = Date.now();
      const tzOffsetMinutes = opts.tzOffsetMinutes ?? getLocalTzOffsetMinutes(nowMs);
      const decision = evaluateSpecAttestation({
        store,
        storeCorrupted: corrupted,
        slotKey,
        workspaceHash: fp.status === 'ok' ? fp.hash : null,
        workspaceUnavailableReason: fp.status === 'unavailable' ? fp.reason : null,
        isNonGit: false,
        forceCheck: opts.forceCheck,
        isCi: ci.isCi,
        ciRunId: ci.ciRunId,
        nowMs,
        tzOffsetMinutes,
      });

      if (decision.kind === 'reuse') {
        pendingReuses.push({
          kind,
          record: decision.record,
          remainingMs: decision.remainingMs,
        });
        return { exitCode: 0, output: '' };
      }

      flush();
      log(formatAttestationRunLine(kind, decision.reason, ATTESTATION_FILE_REL));

      const startedAt = Date.now();
      const result = opts.inner.run(command, cwd, kind);
      const finishedAtMs = Date.now();
      const durationMs = Math.max(0, finishedAtMs - startedAt);

      if (
        result.spawnError === undefined &&
        result.exitCode === 0 &&
        decision.canRecord &&
        fp.status === 'ok'
      ) {
        const ttlMs = computeAdaptiveTtlMs(durationMs);
        const latest = readAttestationFile(gitRoot).store;
        const nextStore = upsertAttestationRecord(
          latest,
          {
            slotKey,
            instanceRelPath,
            kind,
            expandedCommand: command,
            workspaceHash: fp.hash,
            ignorePatterns,
            source: opts.source,
            durationMs,
            finishedAtMs,
            ttlMs,
            ciRunId: ci.isCi ? ci.ciRunId : null,
          },
          finishedAtMs,
        );
        try {
          writeAttestationFileAtomic(gitRoot, nextStore);
        } catch (error) {
          console.error(
            `[WARNING] 写入 spec check 验收凭证失败（不影响本次通过结果）：${(error as Error).message}`,
          );
        }
      }

      return result;
    },
  };
}
