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
  S0_ABSENT: '运行 `llman-sdd theorem add` 声明第一条项目定理。',
  S1_EMPTY: '运行 `llman-sdd theorem add` 添加第一条定理文件。',
  S2_LOCKED_STRONG: '健康：所有项目定理均合法且已施加原生 OS 强锁。',
  S3_LOCKED_WEAK: '请在支持强锁的文件系统上运行 `llman-sdd theorem lock`。',
  S4_UNLOCKED: '运行 `llman-sdd theorem lock` 施加原生 OS 锁。',
  S5_SPLIT_BRAIN: '核查上述文件后，运行 `llman-sdd theorem lock` 统一加锁。',
  S6_SCHEMA_INVALID: '修复上述 YAML/id 错误，或运行 `llman-sdd theorem edit <id>`。',
  S7_LEGACY_CONFLICT: '运行 `llman-sdd theorem migrate` 将旧版 Markdown 定理迁移为单文件 YAML。',
  S8_UNSUPPORTED_FS: '可加 `--fallback-readonly` 重跑，或移至支持原生强锁的文件系统。',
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
