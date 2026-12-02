// Theorem workspace 9-state diagnosis (validation r189).
//
// S0_ABSENT .. S8_UNSUPPORTED_FS classify the observable physical state of
// llmanspec/theorems/ and always carry a deterministic human recovery action,
// so no pathological state is a dead end.
import type { TheoremValidationResult } from '@llman-sdd/core';

export const THEOREM_STATE_CODES = [
  'S0_ABSENT',
  'S1_EMPTY',
  'S2_LOCKED_STRONG',
  'S3_LOCKED_WEAK',
  'S4_UNLOCKED',
  'S5_SPLIT_BRAIN',
  'S6_SCHEMA_INVALID',
  'S7_LEGACY_CONFLICT',
  'S8_UNSUPPORTED_FS',
] as const;

export type TheoremStateCode = (typeof THEOREM_STATE_CODES)[number];

// States that need human attention; `doctor` exits non-zero for these.
export const UNHEALTHY_STATES: readonly TheoremStateCode[] = [
  'S4_UNLOCKED',
  'S5_SPLIT_BRAIN',
  'S6_SCHEMA_INVALID',
  'S7_LEGACY_CONFLICT',
  'S8_UNSUPPORTED_FS',
];

// Deterministic human recovery instruction per state.
export const RECOVERY_ACTIONS: Readonly<Record<TheoremStateCode, string>> = {
  S0_ABSENT: 'Run `llman-sdd theorem add` to declare the first theorem.',
  S1_EMPTY: 'Run `llman-sdd theorem add` to add the first theorem file.',
  S2_LOCKED_STRONG: 'Healthy: every theorem is valid and natively locked.',
  S3_LOCKED_WEAK: 'Run `llman-sdd theorem lock` from a filesystem that supports strong locks.',
  S4_UNLOCKED: 'Run `llman-sdd theorem lock` to apply native OS locks.',
  S5_SPLIT_BRAIN: 'Audit the listed files, then run `llman-sdd theorem lock` to unify locks.',
  S6_SCHEMA_INVALID: 'Fix the reported YAML/id errors, then run `llman-sdd theorem edit <id>`.',
  S7_LEGACY_CONFLICT: 'Run `llman-sdd theorem migrate` to convert legacy Markdown files.',
  S8_UNSUPPORTED_FS: 'Re-run with `--fallback-readonly` or move to a filesystem with strong locks.',
};

export interface TheoremFileState {
  filePath: string;
  strength: 'strong' | 'weak' | 'none';
  // True when git reports the file as untracked (a wild file).
  untracked: boolean;
}

export interface DiagnoseInput {
  // False when llmanspec/theorems/ does not exist.
  directoryExists: boolean;
  validation: TheoremValidationResult;
  // Legacy *.md or .theorems.lock.json remains.
  legacyFiles: readonly string[];
  files: readonly TheoremFileState[];
  // Result of probeLockCapability() for this machine.
  capabilitySupported: boolean;
}

export interface Diagnosis {
  code: TheoremStateCode;
  // Every file that drove a degraded verdict (locked-but-untracked, bad YAML...).
  culprits: string[];
  recovery: string;
}

function verdict(code: TheoremStateCode, culprits: string[] = []): Diagnosis {
  return { code, culprits, recovery: RECOVERY_ACTIONS[code] };
}

// Classify the workspace. Order matters: the earliest blocking condition wins,
// because a legacy manifest makes every downstream lock signal meaningless.
export function diagnoseTheoremWorkspace(input: DiagnoseInput): Diagnosis {
  // S0: no theorems directory at all — backward-compatible zero-error default.
  if (!input.directoryExists) return verdict('S0_ABSENT');
  // S7: legacy leftovers must be migrated before anything else can be trusted.
  if (input.legacyFiles.length > 0) return verdict('S7_LEGACY_CONFLICT', [...input.legacyFiles]);
  // S1: directory exists but holds no valid theorem.
  if (input.validation.theorems.length === 0 && input.validation.issues.length === 0) {
    return verdict('S1_EMPTY');
  }
  // S6: schema / id / duplicate problems block the gate even under a strong lock.
  if (input.validation.issues.length > 0) {
    return verdict(
      'S6_SCHEMA_INVALID',
      input.validation.issues.map((issue) => issue.filePath),
    );
  }
  // S5: wild/untracked files or mixed lock strengths — suspected unauthorized write.
  const untracked = input.files.filter((file) => file.untracked).map((file) => file.filePath);
  if (untracked.length > 0) return verdict('S5_SPLIT_BRAIN', untracked);
  const strengths = new Set(input.files.map((file) => file.strength));
  if (strengths.size > 1) {
    const mixed = input.files
      .filter((file) => file.strength !== 'strong')
      .map((file) => file.filePath);
    return verdict('S5_SPLIT_BRAIN', mixed);
  }
  if (strengths.has('strong')) return verdict('S2_LOCKED_STRONG');
  if (strengths.has('weak')) return verdict('S3_LOCKED_WEAK');
  // S8: nothing is locked AND the machine cannot enforce a native lock at all.
  // An explicit read-only fallback on such a filesystem is S3 (weak), not S8 —
  // the human already took the documented degraded path.
  if (!input.capabilitySupported) return verdict('S8_UNSUPPORTED_FS');
  return verdict('S4_UNLOCKED');
}

// `doctor` fails the exit code for every unhealthy state.
export function isUnhealthy(code: TheoremStateCode): boolean {
  return UNHEALTHY_STATES.includes(code);
}
