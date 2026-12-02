import { parse as parseYaml } from 'yaml';

// Pure theorem discovery, validation and scope recall (validation r161).
// Zero I/O: file contents arrive through TheoremSourceFile[] and the directory
// listing arrives through the injected DirectoryIo port.
import {
  THEOREM_LEGACY_LOCK_FILE,
  TheoremDocumentSchema,
  type TheoremEntry,
  type TheoremIssue,
  type TheoremSourceFile,
  type TheoremValidationResult,
} from './schema.ts';

// Minimal directory port: the same shape core uses elsewhere (exists/isDirectory/listDir).
export interface TheoremDiscoverIo {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  listDir(path: string): string[];
}

const THEOREM_EXTENSIONS = ['.yaml', '.yml'] as const;

function isTheoremFile(name: string): boolean {
  return THEOREM_EXTENSIONS.some((ext) => name.endsWith(ext));
}

function baseNameWithoutExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? name : name.slice(0, dot);
}

/**
 * Recursive depth-first discovery of theorem YAML files under `theoremsDir`.
 * Hidden directories (leading dot) are skipped; every other subdirectory is
 * scanned so natural grouping (`architecture/`, `data/`, ...) works. Sorted for
 * deterministic output regardless of filesystem order.
 */
export function discoverTheoremFiles(theoremsDir: string, io: TheoremDiscoverIo): string[] {
  const normDir = theoremsDir.replace(/\\/gu, '/').replace(/\/+$/u, '');
  const walk = (dir: string): string[] => {
    if (!io.exists(dir) || !io.isDirectory(dir)) return [];
    const out: string[] = [];
    for (const name of io.listDir(dir).toSorted()) {
      if (name.startsWith('.')) continue;
      const full = `${dir}/${name}`;
      if (io.isDirectory(full)) out.push(...walk(full));
      else if (isTheoremFile(name)) out.push(full);
    }
    return out;
  };
  return walk(normDir);
}

/**
 * Legacy leftovers under the theorems directory: old `*.md` entries and any
 * `.theorems.lock.json` manifest. Their presence is `S7_LEGACY_CONFLICT`.
 */
export function findLegacyTheoremFiles(theoremsDir: string, io: TheoremDiscoverIo): string[] {
  const normDir = theoremsDir.replace(/\\/gu, '/').replace(/\/+$/u, '');
  const walk = (dir: string): string[] => {
    if (!io.exists(dir) || !io.isDirectory(dir)) return [];
    const out: string[] = [];
    for (const name of io.listDir(dir).toSorted()) {
      const full = `${dir}/${name}`;
      if (io.isDirectory(full)) {
        if (!name.startsWith('.')) out.push(...walk(full));
        continue;
      }
      if (name.endsWith('.md') || name === THEOREM_LEGACY_LOCK_FILE) out.push(full);
    }
    return out;
  };
  return walk(normDir);
}

/**
 * Validate a set of theorem source files: YAML syntax, Zod contract, filename vs
 * `id` agreement, and global id uniqueness. Pure — no filesystem access.
 */
export function validateTheoremSet(files: readonly TheoremSourceFile[]): TheoremValidationResult {
  const theorems: TheoremEntry[] = [];
  const issues: TheoremIssue[] = [];
  const seen = new Map<string, string>();

  for (const file of files) {
    let raw: unknown;
    try {
      raw = parseYaml(file.content);
    } catch (error) {
      issues.push({
        code: 'yaml-parse',
        filePath: file.filePath,
        message: `YAML parse error: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }

    const parsed = TheoremDocumentSchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ');
      issues.push({ code: 'schema', filePath: file.filePath, message: detail });
      continue;
    }

    const doc = parsed.data;
    const base = baseNameWithoutExt(file.filePath.split('/').pop() ?? file.filePath);
    if (base !== doc.id) {
      issues.push({
        code: 'id-mismatch',
        filePath: file.filePath,
        message: `file base name \`${base}\` must equal id \`${doc.id}\``,
      });
      continue;
    }

    const previous = seen.get(doc.id);
    if (previous !== undefined) {
      issues.push({
        code: 'duplicate-id',
        filePath: file.filePath,
        message: `duplicate theorem id \`${doc.id}\` (already defined in ${previous})`,
      });
      continue;
    }
    seen.set(doc.id, file.filePath);

    theorems.push({
      id: doc.id,
      title: doc.title,
      statement: doc.statement,
      rationale: doc.rationale,
      severity: doc.severity,
      status: doc.status,
      ...(doc.scope !== undefined ? { scope: doc.scope } : {}),
      tags: doc.tags ?? [],
      ...(doc.verify !== undefined ? { verify: doc.verify } : {}),
      filePath: file.filePath,
    });
  }

  return { ok: issues.length === 0, theorems, issues, legacyFiles: [] };
}
