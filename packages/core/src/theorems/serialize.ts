// Canonical single-file theorem YAML rendering and human-facing unified diff
// (validation r161/r190). Pure domain: no I/O, no clock, no platform access.
//
// One renderer only: the wizard, the migration path and the test fixtures all
// emit identical bytes for the same document, so an edit that changes nothing
// produces an empty diff instead of cosmetic churn.
import { createTwoFilesPatch } from 'diff';

import type { TheoremDocument } from './schema.ts';

// Plain scalars that YAML reads back as the same string.
const PLAIN_SCALAR_RE = /^[A-Za-z0-9_./-]+$/u;
// Words YAML 1.1 would type as non-strings must always be quoted.
const RESERVED_SCALAR_RE = /^(true|false|null|yes|no|on|off)$/iu;

// Quote a scalar only when it cannot be read back verbatim.
export function yamlScalar(value: string): string {
  if (value === '') return '""';
  if (PLAIN_SCALAR_RE.test(value) && !RESERVED_SCALAR_RE.test(value)) return value;
  return JSON.stringify(value);
}

// A literal block scalar: multi-line prose stays readable and round-trips.
export function yamlBlock(field: string, value: string): string[] {
  const out = [field + ': |-'];
  for (const line of value.split('\n')) out.push('  ' + line);
  return out;
}

// Serialize one TheoremDocument into the canonical single-file YAML body.
export function renderTheoremYaml(doc: TheoremDocument): string {
  const out: string[] = [];
  out.push('id: ' + doc.id);
  out.push('title: ' + yamlScalar(doc.title));
  out.push(...yamlBlock('statement', doc.statement));
  out.push(...yamlBlock('rationale', doc.rationale));
  out.push('severity: ' + doc.severity);
  out.push('status: ' + doc.status);
  if (doc.scope !== undefined && doc.scope.length > 0) {
    out.push('scope:');
    for (const entry of doc.scope) out.push('  - ' + yamlScalar(entry));
  }
  if (doc.tags !== undefined && doc.tags.length > 0) {
    out.push('tags:');
    for (const entry of doc.tags) out.push('  - ' + yamlScalar(entry));
  }
  if (doc.verify !== undefined) {
    out.push('verify:');
    out.push('  command: ' + yamlScalar(doc.verify.command));
    out.push('  timeout_sec: ' + String(doc.verify.timeout_sec));
  }
  return out.join('\n') + '\n';
}

// Full unified diff between the old and new body of one theorem file. Returns
// an empty string when the bytes are identical (nothing to confirm).
export function renderTheoremUnifiedDiff(input: {
  filePath: string;
  before: string;
  after: string;
}): string {
  if (input.before === input.after) return '';
  const patch = createTwoFilesPatch(
    'a/' + input.filePath,
    'b/' + input.filePath,
    input.before,
    input.after,
    'before',
    'after',
    { context: 3 },
  );
  return patch;
}
