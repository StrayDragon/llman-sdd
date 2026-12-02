// Human Theorems pure domain contract (validation r161). Zero I/O, zero clock.
//
// Storage model: one theorem per file (<id>.yaml under llmanspec/theorems,
// recursive subdirectory scan). No derived lock manifest is ever written: the
// directory is the source of truth, so git diffs stay conflict-free and OS
// locks stay precise to a single file.
//
// Every schema field has a real consumer:
// - scope: pure glob recall for `theorem list --for/--changed`; absent = global.
// - severity: `hard` blocks and escalates; `advisory` allows documented drift.
// - status: `deprecated` is hidden from `list` unless `--include-deprecated`.
// - verify: only executed by `check --run-verify` under timeout_sec * 1000.
import { z } from 'zod';

export const THEOREMS_DIR_REL = 'llmanspec/theorems';
export const THEOREM_LEGACY_LOCK_FILE = '.theorems.lock.json';

// Cross-platform OS lock strength of one theorem file.
export const THEOREM_LOCK_STRENGTHS = ['strong', 'weak', 'none'] as const;
export type TheoremLockStrength = (typeof THEOREM_LOCK_STRENGTHS)[number];

export const TheoremSeveritySchema = z.enum(['hard', 'advisory']);
export type TheoremSeverity = z.infer<typeof TheoremSeveritySchema>;

export const TheoremStatusSchema = z.enum(['active', 'deprecated']);
export type TheoremStatus = z.infer<typeof TheoremStatusSchema>;

export const THEOREM_ID_RE = /^[a-z0-9][a-z0-9-]*$/u;

export const TheoremVerifySchema = z.object({
  command: z.string().trim().min(1),
  timeout_sec: z.number().int().min(1).max(600).default(60),
});
export type TheoremVerify = z.infer<typeof TheoremVerifySchema>;

export const TheoremDocumentSchema = z.object({
  id: z.string().regex(THEOREM_ID_RE),
  title: z.string().trim().min(1).max(160),
  statement: z.string().trim().min(1),
  rationale: z.string().trim().min(1),
  severity: TheoremSeveritySchema.default('hard'),
  status: TheoremStatusSchema.default('active'),
  scope: z.array(z.string().trim().min(1)).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  verify: TheoremVerifySchema.optional(),
});
export type TheoremDocument = z.infer<typeof TheoremDocumentSchema>;

// One discovered theorem: parsed document plus its instance-relative file path.
export interface TheoremEntry {
  id: string;
  title: string;
  statement: string;
  rationale: string;
  severity: TheoremSeverity;
  status: TheoremStatus;
  scope?: string[];
  tags: string[];
  verify?: TheoremVerify;
  filePath: string;
}

export interface TheoremIssue {
  code: 'yaml-parse' | 'schema' | 'id-mismatch' | 'duplicate-id' | 'legacy-conflict';
  filePath: string;
  message: string;
}

export interface TheoremSourceFile {
  // Instance-relative POSIX path.
  filePath: string;
  content: string;
}

export interface TheoremValidationResult {
  ok: boolean;
  theorems: TheoremEntry[];
  issues: TheoremIssue[];
  // Legacy *.md or .theorems.lock.json remains: blocks the gate until migrated.
  legacyFiles: string[];
}
