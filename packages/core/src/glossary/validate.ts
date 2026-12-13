/**
 * Pure glossary discovery, schema + global uniqueness validation, soft-anchor
 * hygiene checks (WARNING-only per stable-anchor-references), and lookup.
 */
import { parse as parseYaml } from 'yaml';

import { parseReqRef } from '../spec/reqRef.ts';
import {
  GlossaryDocumentSchema,
  hasGlossarySchemaHeader,
  normalizeGlossaryTermKey,
  type GlossaryDiscoverIo,
  type GlossaryEntry,
  type GlossaryIssue,
  type GlossarySourceFile,
  type GlossaryValidationResult,
} from './schema.ts';

const INTERNAL_LEAF_CODE_ANCHOR_RE =
  /^(?:packages|apps|src)\/.+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|cpp|c|h)$/u;

const SOFT_SUMMARY_MAX_CHARS = 35;

/** Recursively discover `.yaml`/`.yml` files under `glossaryDir`, skipping dot-dirs. */
export function discoverGlossaryFiles(glossaryDir: string, io: GlossaryDiscoverIo): string[] {
  if (!io.exists(glossaryDir) || !io.isDirectory(glossaryDir)) return [];
  const results: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 8) return;
    for (const name of io.listDir(dir).toSorted()) {
      if (name.startsWith('.')) continue;
      const child = `${dir}/${name}`;
      if (io.isDirectory(child)) {
        walk(child, depth + 1);
      } else if (name.endsWith('.yaml') || name.endsWith('.yml')) {
        results.push(child);
      }
    }
  };
  walk(glossaryDir, 1);
  return results.toSorted();
}

function looksLikeRepoRelativePath(anchor: string): boolean {
  if (anchor.startsWith('@') || anchor.startsWith('http://') || anchor.startsWith('https://')) {
    return false;
  }
  if (/\s/u.test(anchor) || anchor.includes('*') || anchor.includes('<') || anchor.includes('>')) {
    return false;
  }
  return anchor.includes('/');
}

/**
 * Validate a set of glossary YAML files in memory. Structural and global
 * uniqueness errors fail validation (`ok: false`); soft-anchor hygiene and
 * missing `$schema` headers are strictly WARNING-only and never fail `ok`.
 */
export function validateGlossarySet(
  files: readonly GlossarySourceFile[],
  opts: {
    anchorExists?: (relPath: string) => boolean;
    reqExists?: (reqId: string, scenarioName: string | null) => boolean;
  } = {},
): GlossaryValidationResult {
  const issues: GlossaryIssue[] = [];
  const entries: GlossaryEntry[] = [];
  const seenIds = new Map<string, string>();
  const seenTermKeys = new Map<string, { termId: string; filePath: string; literal: string }>();

  for (const file of [...files].toSorted((a, b) => a.filePath.localeCompare(b.filePath))) {
    if (!hasGlossarySchemaHeader(file.content)) {
      issues.push({
        level: 'WARNING',
        kind: 'missing_schema_header',
        filePath: file.filePath,
        message:
          'missing `# yaml-language-server: $schema=...` header; run `llman-sdd glossary init --refresh-schema`',
      });
    }

    let raw: unknown;
    try {
      raw = parseYaml(file.content);
    } catch (error) {
      issues.push({
        level: 'ERROR',
        kind: 'parse',
        filePath: file.filePath,
        message: `invalid YAML: ${(error as Error).message}`,
      });
      continue;
    }

    const parsed = GlossaryDocumentSchema.safeParse(raw);
    if (!parsed.success) {
      for (const err of parsed.error.issues) {
        const loc = err.path.length > 0 ? err.path.join('.') : '<root>';
        issues.push({
          level: 'ERROR',
          kind: 'schema',
          filePath: file.filePath,
          message: `${loc}: ${err.message}`,
        });
      }
      continue;
    }

    const doc = parsed.data;
    for (const term of doc.terms) {
      const prevIdFile = seenIds.get(term.id);
      if (prevIdFile !== undefined) {
        issues.push({
          level: 'ERROR',
          kind: 'duplicate_id',
          filePath: file.filePath,
          termId: term.id,
          message: `duplicate glossary term id \`${term.id}\` (already defined in ${prevIdFile})`,
        });
      } else {
        seenIds.set(term.id, file.filePath);
      }

      const literals = [term.name, ...(term.aliases ?? [])];
      const ownKeys = new Set<string>();
      for (const literal of literals) {
        const key = normalizeGlossaryTermKey(literal);
        if (ownKeys.has(key)) continue;
        ownKeys.add(key);
        const existing = seenTermKeys.get(key);
        if (existing !== undefined && existing.termId !== term.id) {
          issues.push({
            level: 'ERROR',
            kind: 'duplicate_term',
            filePath: file.filePath,
            termId: term.id,
            message: `glossary term/alias \`${literal}\` conflicts with \`${existing.literal}\` on term \`${existing.termId}\` (${existing.filePath})`,
          });
        } else {
          seenTermKeys.set(key, { termId: term.id, filePath: file.filePath, literal });
        }
      }

      if (term.summary.length > SOFT_SUMMARY_MAX_CHARS) {
        issues.push({
          level: 'WARNING',
          kind: 'summary_length',
          filePath: file.filePath,
          termId: term.id,
          message: `summary for \`${term.id}\` is ${term.summary.length} chars (recommended <= ${SOFT_SUMMARY_MAX_CHARS} for compact L0 index)`,
        });
      }

      for (const anchor of term.anchors ?? []) {
        if (anchor.startsWith('@req:')) {
          const reqRef = parseReqRef(anchor, 'spec');
          if (reqRef === null || reqRef.reqId === '') {
            issues.push({
              level: 'WARNING',
              kind: 'soft_anchor',
              filePath: file.filePath,
              termId: term.id,
              message: `soft anchor \`${anchor}\` is not a valid @req:rN reference (warning-only, does not block CI)`,
            });
          } else if (
            opts.reqExists !== undefined &&
            !opts.reqExists(reqRef.reqId, reqRef.scenarioName)
          ) {
            const target =
              reqRef.scenarioName !== null
                ? `requirement/scenario \`${anchor}\``
                : `requirement \`@req:${reqRef.reqId}\``;
            issues.push({
              level: 'WARNING',
              kind: 'soft_anchor',
              filePath: file.filePath,
              termId: term.id,
              message: `soft anchor ${target} does not exist in specs (warning-only, does not block CI)`,
            });
          }
          continue;
        }
        if (INTERNAL_LEAF_CODE_ANCHOR_RE.test(anchor)) {
          issues.push({
            level: 'WARNING',
            kind: 'soft_anchor',
            filePath: file.filePath,
            termId: term.id,
            message: `anchor \`${anchor}\` points to an internal implementation leaf file; prefer coarse package/directory boundaries or @req anchors (warning-only)`,
          });
        }
        if (opts.anchorExists !== undefined && looksLikeRepoRelativePath(anchor)) {
          const cleaned = anchor.replace(/\/+$/u, '');
          if (!opts.anchorExists(cleaned)) {
            issues.push({
              level: 'WARNING',
              kind: 'soft_anchor',
              filePath: file.filePath,
              termId: term.id,
              message: `soft anchor path \`${anchor}\` does not exist in workspace (warning-only, does not block CI)`,
            });
          }
        }
      }

      entries.push({
        ...term,
        domain: doc.domain,
        filePath: file.filePath,
      });
    }
  }

  entries.sort((a, b) => a.domain.localeCompare(b.domain) || a.id.localeCompare(b.id));
  return {
    ok: issues.every((issue) => issue.level !== 'ERROR'),
    entries,
    issues,
  };
}

/** Find a glossary entry by id, `[[name]]`, bare name, `[[alias]]`, or bare alias (case-insensitive). */
export function findGlossaryTerm(
  entries: readonly GlossaryEntry[],
  query: string,
): GlossaryEntry | null {
  const trimmed = query.trim();
  if (trimmed === '') return null;
  const lowerId = trimmed.toLowerCase();
  const byId = entries.find((entry) => entry.id === lowerId);
  if (byId !== undefined) return byId;

  const key = normalizeGlossaryTermKey(trimmed);
  if (key === '') return null;

  const byName = entries.find((entry) => normalizeGlossaryTermKey(entry.name) === key);
  if (byName !== undefined) return byName;

  const byAlias = entries.find((entry) =>
    (entry.aliases ?? []).some((alias) => normalizeGlossaryTermKey(alias) === key),
  );
  return byAlias ?? null;
}
