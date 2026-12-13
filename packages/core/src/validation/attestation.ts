/**
 * Pure domain logic for spec-check attestation reuse (spec-validation r223):
 * adaptive cost-proportional TTL, single-file bounded store with automatic
 * pruning, ignore-pattern matching, flag validation, and CI-aware decisioning.
 *
 * Pure — zero `node:*`, zero `process.*`, zero wall-clock calls (core-zero-io).
 */
import type { HarnessCommandKind } from './harness.ts';

export const ATTESTATION_SCHEMA_VERSION = 1;
export const ATTESTATION_FILE_REL = '.llman-sdd/attestations.json';
export const ATTESTATION_MAX_ENTRIES = 16;
export const ATTESTATION_MIN_TTL_MS = 15 * 60 * 1000;
export const ATTESTATION_MAX_TTL_MS = 2 * 60 * 60 * 1000;
export const ATTESTATION_DURATION_MULTIPLIER = 1.7;
const MAX_CLOCK_SKEW_MS = 60 * 1000;

export const DEFAULT_ATTESTATION_IGNORE: readonly string[] = [
  'llmanspec/changes/**',
  'llmanspec/changes_deferred/**',
];

export interface AttestationRecord {
  readonly slotKey: string;
  readonly instanceRelPath: string;
  readonly kind: HarnessCommandKind;
  readonly expandedCommand: string;
  readonly workspaceHash: string;
  readonly ignorePatterns: readonly string[];
  readonly source: string;
  readonly durationMs: number;
  readonly finishedAtMs: number;
  readonly ttlMs: number;
  readonly ciRunId: string | null;
}

export interface AttestationStore {
  readonly version: typeof ATTESTATION_SCHEMA_VERSION;
  readonly records: readonly AttestationRecord[];
}

export interface SpecCheckFlagValidation {
  readonly ok: boolean;
  readonly message?: string;
}

export type SpecAttestationDecision =
  | {
      readonly kind: 'reuse';
      readonly record: AttestationRecord;
      readonly remainingMs: number;
      readonly reason: string;
    }
  | {
      readonly kind: 'run';
      readonly canRecord: boolean;
      readonly isNonGit: boolean;
      readonly reason: string;
    };

/** Adaptive zero-config TTL: clamp(15m, round(durationMs * 1.7), 2h). */
export function computeAdaptiveTtlMs(durationMs: number): number {
  const safe = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  const scaled = Math.round(safe * ATTESTATION_DURATION_MULTIPLIER);
  return Math.min(ATTESTATION_MAX_TTL_MS, Math.max(ATTESTATION_MIN_TTL_MS, scaled));
}

function normalizePattern(raw: string): string {
  return raw.trim().replaceAll('\\', '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
}

/** Merge built-in defaults with optional user patterns into a canonical sorted list. */
export function normalizeAttestationIgnore(userIgnore?: readonly string[] | null): string[] {
  const set = new Set<string>(DEFAULT_ATTESTATION_IGNORE);
  for (const item of userIgnore ?? []) {
    const norm = normalizePattern(item);
    if (norm !== '') set.add(norm);
  }
  return [...set].toSorted();
}

function globToRegExp(pattern: string): RegExp {
  let out = '^';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i]!;
    if (ch === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 3;
      } else {
        out += '.*';
        i += 2;
      }
      continue;
    }
    if (ch === '*') {
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    if (/[.+^$()|[\]{}\\]/u.test(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
    i += 1;
  }
  out += '$';
  return new RegExp(out, 'u');
}

/** Return true if a repo-relative POSIX path matches any ignore glob pattern. */
export function matchesAttestationIgnore(relPath: string, patterns: readonly string[]): boolean {
  const norm = relPath.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
  for (const raw of patterns) {
    const pattern = normalizePattern(raw);
    if (pattern === '') continue;
    if (pattern.endsWith('/')) {
      if (norm === pattern.slice(0, -1) || norm.startsWith(pattern)) return true;
      continue;
    }
    if (pattern.endsWith('/**')) {
      const prefix = pattern.slice(0, -3);
      if (norm === prefix || norm.startsWith(`${prefix}/`)) return true;
      continue;
    }
    if (globToRegExp(pattern).test(norm)) return true;
  }
  return false;
}

/** Canonical deterministic slot key isolating instance, command kind, expanded command & ignore list. */
export function buildAttestationSlotKey(input: {
  instanceRelPath: string;
  kind: HarnessCommandKind;
  expandedCommand: string;
  ignorePatterns: readonly string[];
}): string {
  const inst = input.instanceRelPath === '' ? '.' : input.instanceRelPath;
  return [
    'v1',
    inst,
    input.kind,
    input.expandedCommand,
    [...input.ignorePatterns].toSorted().join(','),
  ].join('|');
}

export function emptyAttestationStore(): AttestationStore {
  return { version: ATTESTATION_SCHEMA_VERSION, records: [] };
}

function isRecordShape(value: unknown): value is AttestationRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.slotKey === 'string' &&
    typeof r.instanceRelPath === 'string' &&
    (r.kind === 'check' || r.kind === 'dangling') &&
    typeof r.expandedCommand === 'string' &&
    typeof r.workspaceHash === 'string' &&
    Array.isArray(r.ignorePatterns) &&
    r.ignorePatterns.every((p) => typeof p === 'string') &&
    typeof r.source === 'string' &&
    typeof r.durationMs === 'number' &&
    Number.isFinite(r.durationMs) &&
    typeof r.finishedAtMs === 'number' &&
    Number.isFinite(r.finishedAtMs) &&
    typeof r.ttlMs === 'number' &&
    Number.isFinite(r.ttlMs) &&
    (r.ciRunId === null || typeof r.ciRunId === 'string')
  );
}

/** Parse persisted JSON; malformed or version-mismatched content returns corrupted=true. */
export function parseAttestationStore(raw: string): {
  store: AttestationStore;
  corrupted: boolean;
} {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null) {
      return { store: emptyAttestationStore(), corrupted: true };
    }
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== ATTESTATION_SCHEMA_VERSION || !Array.isArray(obj.records)) {
      return { store: emptyAttestationStore(), corrupted: true };
    }
    const validRecords: AttestationRecord[] = [];
    for (const item of obj.records) {
      if (!isRecordShape(item)) {
        return { store: emptyAttestationStore(), corrupted: true };
      }
      validRecords.push(item);
    }
    return {
      store: { version: ATTESTATION_SCHEMA_VERSION, records: validRecords },
      corrupted: false,
    };
  } catch {
    return { store: emptyAttestationStore(), corrupted: true };
  }
}

export function isAttestationExpired(record: AttestationRecord, nowMs: number): boolean {
  const age = nowMs - record.finishedAtMs;
  if (age < -MAX_CLOCK_SKEW_MS) return true;
  return age > record.ttlMs;
}

/** Remove expired entries and cap to `maxEntries` newest records. */
export function pruneAttestationRecords(
  records: readonly AttestationRecord[],
  nowMs: number,
  maxEntries: number = ATTESTATION_MAX_ENTRIES,
): AttestationRecord[] {
  return records
    .filter((record) => !isAttestationExpired(record, nowMs))
    .toSorted((a, b) => b.finishedAtMs - a.finishedAtMs)
    .slice(0, Math.max(1, maxEntries));
}

/** Overwrite the matching slot and automatically prune expired / overflow entries. */
export function upsertAttestationRecord(
  store: AttestationStore,
  record: AttestationRecord,
  nowMs: number,
  maxEntries: number = ATTESTATION_MAX_ENTRIES,
): AttestationStore {
  const withoutSlot = store.records.filter((r) => r.slotKey !== record.slotKey);
  const nextRecords = pruneAttestationRecords([record, ...withoutSlot], nowMs, maxEntries);
  return {
    version: ATTESTATION_SCHEMA_VERSION,
    records: nextRecords,
  };
}

/** Guard mutually exclusive flags and CI rejection of `--defer-spec-check`. */
export function validateSpecCheckFlags(input: {
  isCi: boolean;
  forceCheck: boolean;
  deferSpecCheck: boolean;
  noCheck: boolean;
}): SpecCheckFlagValidation {
  if (input.deferSpecCheck && input.isCi) {
    return {
      ok: false,
      message: '--defer-spec-check is forbidden in CI environments (CI must run full spec checks)',
    };
  }
  if (input.forceCheck && input.deferSpecCheck) {
    return {
      ok: false,
      message: '--force-check and --defer-spec-check cannot be used together',
    };
  }
  if (input.noCheck && input.forceCheck) {
    return {
      ok: false,
      message: '--no-check and --force-check cannot be used together',
    };
  }
  if (input.noCheck && input.deferSpecCheck) {
    return {
      ok: false,
      message: '--no-check and --defer-spec-check cannot be used together',
    };
  }
  return { ok: true };
}

/** Decide whether a spec check can reuse an existing attestation or must run fresh. */
export function evaluateSpecAttestation(input: {
  store: AttestationStore;
  storeCorrupted: boolean;
  slotKey: string;
  workspaceHash: string | null;
  workspaceUnavailableReason: string | null;
  isNonGit: boolean;
  forceCheck: boolean;
  isCi: boolean;
  ciRunId: string | null;
  nowMs: number;
  tzOffsetMinutes?: number;
}): SpecAttestationDecision {
  if (input.isNonGit) {
    return {
      kind: 'run',
      canRecord: false,
      isNonGit: true,
      reason: '非 Git 仓库，沿用原有执行逻辑',
    };
  }
  if (input.forceCheck) {
    return {
      kind: 'run',
      canRecord: input.workspaceHash !== null && (!input.isCi || input.ciRunId !== null),
      isNonGit: false,
      reason: '显式指定 --force-check，忽略本地凭证并刷新',
    };
  }
  if (input.workspaceHash === null) {
    return {
      kind: 'run',
      canRecord: false,
      isNonGit: false,
      reason: input.workspaceUnavailableReason ?? '无法计算只读工作区指纹',
    };
  }
  if (input.storeCorrupted) {
    return {
      kind: 'run',
      canRecord: !input.isCi || input.ciRunId !== null,
      isNonGit: false,
      reason: '凭证文件损坏或版本不匹配',
    };
  }
  const existing = input.store.records.find((r) => r.slotKey === input.slotKey);
  if (existing === undefined) {
    return {
      kind: 'run',
      canRecord: !input.isCi || input.ciRunId !== null,
      isNonGit: false,
      reason: '无匹配本地验收凭证',
    };
  }
  if (input.isCi) {
    if (input.ciRunId === null) {
      return {
        kind: 'run',
        canRecord: false,
        isNonGit: false,
        reason: '检测到 CI 环境且缺少 RunId，禁用凭证复用',
      };
    }
    if (existing.ciRunId !== input.ciRunId) {
      return {
        kind: 'run',
        canRecord: true,
        isNonGit: false,
        reason: '检测到 CI 环境，忽略非本次 RunId 的凭证',
      };
    }
  }
  if (existing.workspaceHash !== input.workspaceHash) {
    return {
      kind: 'run',
      canRecord: !input.isCi || input.ciRunId !== null,
      isNonGit: false,
      reason: `工作区树已变更（当前 ${input.workspaceHash.slice(0, 8)} ≠ 凭证 ${existing.workspaceHash.slice(0, 8)}）`,
    };
  }
  if (isAttestationExpired(existing, input.nowMs)) {
    const expiresAtStr = formatLocalTimestamp(
      existing.finishedAtMs + existing.ttlMs,
      input.tzOffsetMinutes ?? 0,
    );
    return {
      kind: 'run',
      canRecord: !input.isCi || input.ciRunId !== null,
      isNonGit: false,
      reason: `验收凭证已过期（有效至 ${expiresAtStr}）`,
    };
  }
  const remainingMs = Math.max(0, existing.ttlMs - (input.nowMs - existing.finishedAtMs));
  return {
    kind: 'reuse',
    record: existing,
    remainingMs,
    reason: input.isCi ? '命中本次 CI RunId 验收凭证' : '命中本地验收凭证',
  };
}

/** Compact human duration formatter for observability logs (e.g. 81s, 15m, 14m02s). */
export function formatDurationBrief(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (secs === 0) return `${mins}m`;
  return `${mins}m${String(secs).padStart(2, '0')}s`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function localDateParts(
  epochMs: number,
  tzOffsetMinutes: number,
): {
  date: string;
  time: string;
  offset: string;
} {
  const offsetMin = Number.isFinite(tzOffsetMinutes) ? Math.trunc(tzOffsetMinutes) : 0;
  const shifted = new Date(epochMs + offsetMin * 60_000);
  const year = String(shifted.getUTCFullYear()).padStart(4, '0');
  const month = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  const hour = pad2(shifted.getUTCHours());
  const minute = pad2(shifted.getUTCMinutes());
  const second = pad2(shifted.getUTCSeconds());
  const sign = offsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMin);
  const offH = pad2(Math.floor(absOffset / 60));
  const offM = pad2(absOffset % 60);
  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}:${second}`,
    offset: `${sign}${offH}:${offM}`,
  };
}

/** Pure local timestamp formatter (`YYYY-MM-DD HH:mm:ss+HH:MM`) using injected offset minutes east of UTC. */
export function formatLocalTimestamp(epochMs: number, tzOffsetMinutes = 0): string {
  const parts = localDateParts(epochMs, tzOffsetMinutes);
  return `${parts.date} ${parts.time}${parts.offset}`;
}

/** Format timestamp as `HH:mm:ss` when on the same local calendar day as anchor, else full timestamp. */
export function formatLocalTimestampSameDay(
  epochMs: number,
  anchorEpochMs: number,
  tzOffsetMinutes = 0,
): string {
  const target = localDateParts(epochMs, tzOffsetMinutes);
  const anchor = localDateParts(anchorEpochMs, tzOffsetMinutes);
  if (target.date === anchor.date) return target.time;
  return `${target.date} ${target.time}${target.offset}`;
}

export interface AttestationReuseEntry {
  readonly kind: HarnessCommandKind;
  readonly record: AttestationRecord;
  readonly remainingMs: number;
}

/**
 * Format one or more reused attestation entries into natural-language `[INFO]` lines.
 * Entries sharing the same `workspaceHash` and `source` are merged into a single line:
 * duration is summed, expiry/remaining take the earliest (conservative min).
 */
export function formatAttestationReuseSummary(
  entries: readonly AttestationReuseEntry[],
  opts?: {
    tzOffsetMinutes?: number;
    filePath?: string;
  },
): string[] {
  if (entries.length === 0) return [];
  const tzOffsetMinutes = opts?.tzOffsetMinutes ?? 0;
  const filePath = opts?.filePath ?? ATTESTATION_FILE_REL;

  const groups: AttestationReuseEntry[][] = [];
  const groupIndex = new Map<string, number>();
  for (const entry of entries) {
    const key = `${entry.record.workspaceHash}|${entry.record.source}`;
    const idx = groupIndex.get(key);
    if (idx === undefined) {
      groupIndex.set(key, groups.length);
      groups.push([entry]);
    } else {
      groups[idx]!.push(entry);
    }
  }

  return groups.map((group) => {
    const first = group[0]!;
    const kinds: HarnessCommandKind[] = [];
    for (const item of group) {
      if (!kinds.includes(item.kind)) kinds.push(item.kind);
    }
    const shortHash = first.record.workspaceHash.slice(0, 8);
    const totalDurationMs = group.reduce((sum, item) => sum + item.record.durationMs, 0);
    const issuedAtMs = group.reduce(
      (latest, item) => Math.max(latest, item.record.finishedAtMs),
      first.record.finishedAtMs,
    );
    const earliestExpiresAtMs = group.reduce(
      (earliest, item) => Math.min(earliest, item.record.finishedAtMs + item.record.ttlMs),
      first.record.finishedAtMs + first.record.ttlMs,
    );
    const minRemainingMs = group.reduce(
      (min, item) => Math.min(min, item.remainingMs),
      first.remainingMs,
    );
    const issuedStr = formatLocalTimestamp(issuedAtMs, tzOffsetMinutes);
    const expiresStr = formatLocalTimestampSameDay(
      earliestExpiresAtMs,
      issuedAtMs,
      tzOffsetMinutes,
    );
    return `[INFO] 复用 spec 验收凭证（${kinds.join(', ')}）：树 ${shortHash}，由 ${first.record.source} 于 ${issuedStr} 通过（耗时 ${formatDurationBrief(totalDurationMs)}），有效至 ${expiresStr}（剩余 ${formatDurationBrief(minRemainingMs)}） · ${filePath}`;
  });
}

/** Format the fallback full-execution `[INFO]` line without key=value syntax and with clickable path spacing. */
export function formatAttestationRunLine(
  kind: HarnessCommandKind,
  reason: string,
  filePath: string = ATTESTATION_FILE_REL,
): string {
  return `[INFO] 执行 spec 检查（${kind}）：${reason} · ${filePath}`;
}
