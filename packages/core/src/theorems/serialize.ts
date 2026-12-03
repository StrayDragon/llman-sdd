import { createTwoFilesPatch } from 'diff';

import type { TheoremDocument } from './schema.ts';

const PLAIN_SCALAR_RE = /^[A-Za-z0-9_./-]+$/u;
const RESERVED_SCALAR_RE = /^(true|false|null|yes|no|on|off)$/iu;

export function yamlScalar(value: string): string {
  if (value === '') return '""';
  if (PLAIN_SCALAR_RE.test(value) && !RESERVED_SCALAR_RE.test(value)) return value;
  return JSON.stringify(value);
}

export function yamlBlock(field: string, value: string): string[] {
  const out = [field + ': |-'];
  for (const line of value.split('\n')) out.push('  ' + line);
  return out;
}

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
