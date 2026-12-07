/**
 * Pure formatting helpers for compact Human Theorem index rendering and
 * high-signal violation diagnostics (zero IO).
 */

import type { TheoremEntry } from './schema.ts';

export interface TheoremIndexRow {
  readonly id: string;
  readonly severity: string;
  readonly status?: string;
  readonly scope: readonly string[];
  readonly tags: readonly string[];
  readonly title: string;
  readonly filePath: string;
}

export interface TheoremIndexFormatOptions {
  readonly includeStatus?: boolean;
}

export function toTheoremIndexRow(
  theorem: TheoremEntry,
  options?: TheoremIndexFormatOptions,
): TheoremIndexRow {
  return {
    id: theorem.id,
    severity: theorem.severity,
    ...(options?.includeStatus === true ? { status: theorem.status } : {}),
    scope: theorem.scope ?? [],
    tags: theorem.tags,
    title: theorem.title,
    filePath: theorem.filePath,
  };
}

function escapeTableCell(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|')
    .replaceAll(/\r\n|\r|\n/gu, ' ')
    .trim();
}

export function renderTheoremIndexTable(
  theorems: readonly TheoremEntry[],
  options?: TheoremIndexFormatOptions,
): string {
  const showStatus = options?.includeStatus === true;
  const lines = showStatus
    ? [
        '| id | severity | status | scope | tags | title | file |',
        '| --- | --- | --- | --- | --- | --- | --- |',
      ]
    : ['| id | severity | scope | tags | title | file |', '| --- | --- | --- | --- | --- | --- |'];
  for (const theorem of theorems) {
    const scope = theorem.scope && theorem.scope.length > 0 ? theorem.scope.join(', ') : '*';
    const tags = theorem.tags.length > 0 ? theorem.tags.join(',') : '-';
    const cols = showStatus
      ? [theorem.id, theorem.severity, theorem.status, scope, tags, theorem.title, theorem.filePath]
      : [theorem.id, theorem.severity, scope, tags, theorem.title, theorem.filePath];
    lines.push(`| ${cols.map(escapeTableCell).join(' | ')} |`);
  }
  return lines.join('\n');
}

export function renderTheoremViolationBlock(theorem: TheoremEntry, failureDetail: string): string {
  const label = theorem.severity === 'hard' ? 'HARD THEOREM VIOLATION' : 'THEOREM VIOLATION';
  const lines = [`[${label}: ${theorem.id}] ${theorem.title}`, `Rule: ${theorem.statement}`];
  if (theorem.rationale.trim() !== '') {
    lines.push(`Why:  ${theorem.rationale}`);
  }
  lines.push(`Detail: ${failureDetail}`);
  return lines.join('\n');
}
