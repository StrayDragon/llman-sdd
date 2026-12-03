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

export const UNHEALTHY_STATES: readonly TheoremStateCode[] = [
  'S4_UNLOCKED',
  'S5_SPLIT_BRAIN',
  'S6_SCHEMA_INVALID',
  'S7_LEGACY_CONFLICT',
  'S8_UNSUPPORTED_FS',
];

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
  untracked: boolean;
}

export interface DiagnoseInput {
  directoryExists: boolean;
  validation: TheoremValidationResult;
  legacyFiles: readonly string[];
  files: readonly TheoremFileState[];
  capabilitySupported: boolean;
}

export interface Diagnosis {
  code: TheoremStateCode;
  culprits: string[];
  recovery: string;
}

function verdict(code: TheoremStateCode, culprits: string[] = []): Diagnosis {
  return { code, culprits, recovery: RECOVERY_ACTIONS[code] };
}

export function diagnoseTheoremWorkspace(input: DiagnoseInput): Diagnosis {
  if (!input.directoryExists) return verdict('S0_ABSENT');
  if (input.legacyFiles.length > 0) return verdict('S7_LEGACY_CONFLICT', [...input.legacyFiles]);
  if (input.validation.theorems.length === 0 && input.validation.issues.length === 0) {
    return verdict('S1_EMPTY');
  }
  if (input.validation.issues.length > 0) {
    return verdict(
      'S6_SCHEMA_INVALID',
      input.validation.issues.map((issue) => issue.filePath),
    );
  }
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
  if (!input.capabilitySupported) return verdict('S8_UNSUPPORTED_FS');
  return verdict('S4_UNLOCKED');
}

export function isUnhealthy(code: TheoremStateCode): boolean {
  return UNHEALTHY_STATES.includes(code);
}
