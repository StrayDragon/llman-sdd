/**
 * Project Glossary domain schema and contracts (glossary-management r213/r214).
 * Pure types + Zod SSOT + `[[term]]` literal normalization & `$schema` header
 * helpers (zero direct IO).
 */
import { z } from 'zod';

export const GLOSSARY_DIR_REL = 'llmanspec/glossary';

export const GLOSSARY_ID_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

export const GLOSSARY_TERM_SIGIL_RE = /^\[\[[^\r\n[\]]*\S[^\r\n[\]]*\]\]$/u;

export const GLOSSARY_SCHEMA_URL =
  'https://raw.githubusercontent.com/StrayDragon/llman-sdd/main/artifacts/schema/glossary/llmanspec-glossary.schema.json';

export const GLOSSARY_SCHEMA_HEADER_RE = /^#\s*yaml-language-server:\s*\$schema=\S+/u;

export const GlossaryTermSchema = z
  .object({
    id: z.string().regex(GLOSSARY_ID_RE, 'id must be lowercase kebab-case (e.g. guide-surface)'),
    name: z
      .string()
      .regex(GLOSSARY_TERM_SIGIL_RE, 'name must use literal [[term]] form (e.g. [[引导面]])'),
    summary: z.string().trim().min(1, 'summary must be non-empty'),
    aliases: z
      .array(
        z
          .string()
          .regex(
            GLOSSARY_TERM_SIGIL_RE,
            'each alias must use literal [[alias]] form (e.g. [[spec tag]])',
          ),
      )
      .optional(),
    meaning: z.string().trim().min(1).optional(),
    not: z.array(z.string().trim().min(1)).optional(),
    anchors: z.array(z.string().trim().min(1)).optional(),
  })
  .strict();

export type GlossaryTerm = z.infer<typeof GlossaryTermSchema>;

export const GlossaryDocumentSchema = z
  .object({
    domain: z.string().regex(GLOSSARY_ID_RE, 'domain must be lowercase kebab-case (e.g. sdd)'),
    description: z.string().trim().min(1).optional(),
    terms: z.array(GlossaryTermSchema),
  })
  .strict();

export type GlossaryDocument = z.infer<typeof GlossaryDocumentSchema>;

export interface GlossaryEntry extends GlossaryTerm {
  readonly domain: string;
  readonly filePath: string;
}

export interface GlossarySourceFile {
  readonly filePath: string;
  readonly content: string;
}

export type GlossaryIssueLevel = 'ERROR' | 'WARNING';

export type GlossaryIssueKind =
  | 'parse'
  | 'schema'
  | 'duplicate_id'
  | 'duplicate_term'
  | 'missing_schema_header'
  | 'summary_length'
  | 'soft_anchor';

export interface GlossaryIssue {
  readonly level: GlossaryIssueLevel;
  readonly kind: GlossaryIssueKind;
  readonly filePath: string;
  readonly termId?: string;
  readonly message: string;
}

export interface GlossaryValidationResult {
  readonly ok: boolean;
  readonly entries: readonly GlossaryEntry[];
  readonly issues: readonly GlossaryIssue[];
}

export interface GlossaryDiscoverIo {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  listDir(path: string): string[];
}

/** Normalize a `[[term]]` or bare term query into a canonical lookup key. */
export function normalizeGlossaryTermKey(raw: string): string {
  const trimmed = raw.trim();
  const unwrapped =
    trimmed.startsWith('[[') && trimmed.endsWith(']]') && trimmed.length > 4
      ? trimmed.slice(2, -2)
      : trimmed;
  return unwrapped.trim().replaceAll(/\s+/gu, ' ').toLowerCase();
}

/** Return true when the YAML source starts with a yaml-language-server `$schema` header. */
export function hasGlossarySchemaHeader(content: string): boolean {
  const firstLine = content.replace(/^\uFEFF/u, '').split(/\r?\n/u, 1)[0] ?? '';
  return GLOSSARY_SCHEMA_HEADER_RE.test(firstLine);
}

/** Prepend or refresh the `# yaml-language-server: $schema=...` header idempotently. */
export function upsertGlossarySchemaHeader(
  content: string,
  schemaRef: string = GLOSSARY_SCHEMA_URL,
): { content: string; changed: boolean } {
  const header = `# yaml-language-server: $schema=${schemaRef}`;
  const normalized = content.replace(/^\uFEFF/u, '');
  const lines = normalized.split(/\r?\n/u);
  const first = lines[0] ?? '';
  if (GLOSSARY_SCHEMA_HEADER_RE.test(first)) {
    if (first === header && normalized === content) return { content, changed: false };
    lines[0] = header;
    return { content: lines.join('\n'), changed: true };
  }
  const next = normalized === '' ? `${header}\n` : `${header}\n${normalized}`;
  return { content: next, changed: true };
}
