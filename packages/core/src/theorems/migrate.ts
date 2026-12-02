// Pure legacy .md -> single-file YAML migration converter (validation r161).
// Accepts the retired Markdown body shape (a '## theorem:<id>' heading with an
// optional em-dash title, then statement / rationale / gate / scope / tags
// bullets) and yields one YAML document per theorem, ready for '<id>.yaml'.
// Zero I/O: callers supply the text and persist the result.
import { parse as parseYaml } from 'yaml';

import { renderTheoremYaml } from './serialize.ts';

export interface MigratedTheorem {
  id: string;
  // Suggested instance-relative path: llmanspec/theorems/<id>.yaml.
  filePath: string;
  // Serialized single-document YAML for that theorem.
  yaml: string;
}

export interface TheoremMigrationResult {
  ok: boolean;
  theorems: MigratedTheorem[];
  issues: string[];
}

const HEADING_RE = /^##\s+theorem:([a-z0-9][a-z0-9-]*)(?:\s*[—–-]+\s*(.+))?$/iu;
const BULLET_RE = /^[-*]\s+\*\*([a-zA-Z_]+)\*\*\s*:\s*(.*)$/u;

interface Draft {
  id: string;
  title: string;
  statement: string;
  rationale: string;
  gate: string;
  scope: string[];
  tags: string[];
}

function stripBulletValue(value: string): string {
  const ticked = /^`(.*)`$/u.exec(value.trim());
  return (ticked?.[1] ?? value).trim();
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => stripBulletValue(item))
    .filter((item) => item !== '');
}

function renderTheorem(draft: Draft): string {
  // One renderer only: the wizard, this migration path and the fixtures emit
  // identical bytes for the same document.
  return renderTheoremYaml({
    id: draft.id,
    title: draft.title === '' ? draft.id : draft.title,
    statement: draft.statement,
    rationale: draft.rationale,
    severity: 'hard',
    status: 'active',
    ...(draft.scope.length > 0 ? { scope: draft.scope } : {}),
    ...(draft.tags.length > 0 ? { tags: draft.tags } : {}),
    ...(draft.gate !== '' ? { verify: { command: draft.gate, timeout_sec: 60 } } : {}),
  });
}

function finishDraft(draft: Draft, issues: string[], filePath: string): MigratedTheorem | null {
  if (draft.statement === '') {
    issues.push(filePath + ': theorem:' + draft.id + ' missing required statement');
    return null;
  }
  if (draft.rationale === '') {
    issues.push(filePath + ': theorem:' + draft.id + ' missing required rationale');
    return null;
  }
  return {
    id: draft.id,
    filePath: 'llmanspec/theorems/' + draft.id + '.yaml',
    yaml: renderTheorem(draft),
  };
}

// Parse one legacy Markdown theorem body into zero or more YAML documents.
export function migrateLegacyTheoremMarkdown(
  filePath: string,
  content: string,
): TheoremMigrationResult {
  const theorems: MigratedTheorem[] = [];
  const issues: string[] = [];
  let draft: Draft | null = null;

  const flush = (): void => {
    if (draft === null) return;
    const done = finishDraft(draft, issues, filePath);
    if (done !== null) theorems.push(done);
    draft = null;
  };

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trimEnd();
    const heading = HEADING_RE.exec(line);
    if (heading !== null) {
      flush();
      draft = {
        id: heading[1] ?? '',
        title: (heading[2] ?? '').trim(),
        statement: '',
        rationale: '',
        gate: '',
        scope: [],
        tags: [],
      };
      continue;
    }
    const bullet = BULLET_RE.exec(line.trim());
    if (bullet !== null && draft !== null) {
      const key = (bullet[1] ?? '').toLowerCase();
      const value = bullet[2] ?? '';
      if (key === 'statement') draft.statement = stripBulletValue(value);
      else if (key === 'rationale') draft.rationale = stripBulletValue(value);
      else if (key === 'gate') draft.gate = stripBulletValue(value);
      else if (key === 'scope') draft.scope = splitList(value);
      else if (key === 'tags') draft.tags = splitList(value);
      continue;
    }
  }
  flush();

  if (theorems.length === 0 && issues.length === 0) {
    issues.push(filePath + ': no theorem declaration found');
  }
  for (const theorem of theorems) {
    if (theorem.id === '') issues.push(filePath + ': theorem with empty id');
  }
  return { ok: issues.length === 0, theorems, issues };
}

// Convenience: does a raw YAML text parse into exactly one theorem object?
export function isSingleTheoremDocument(yamlText: string): boolean {
  try {
    const parsed: unknown = parseYaml(yamlText);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}
