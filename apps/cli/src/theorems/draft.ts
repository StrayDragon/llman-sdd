// Interactive field-by-field theorem wizard (validation r190).
//
// The wizard produces a complete TheoremDocument plus its final instance-relative
// path in one pass, so the transaction never validates a placeholder name: the
// old flow asked for a whole YAML blob under the fake path `draft.yaml`, whose
// base name can never equal any id, so every draft failed id-mismatch by
// construction. Fields are collected here and rendered by the core serializer.
import {
  THEOREMS_DIR_REL,
  THEOREM_ID_RE,
  renderTheoremYaml,
  type TheoremDocument,
  type TheoremSeverity,
  type TheoremStatus,
} from '@llman-sdd/core';

import { PromptAborted, type TheoremPromptPort } from './prompts.ts';

// One wizard result: the document, its canonical YAML body, and its target path.
export interface TheoremDraft {
  doc: TheoremDocument;
  yaml: string;
  filePath: string;
}

// Existing ids and subdirectory groups discovered before the wizard starts.
export interface DraftScope {
  existingIds: readonly string[];
  groups: readonly string[];
}

// Split a comma-separated (or newline-separated) field into trimmed entries.
export function splitList(value: string): string[] {
  return value
    .split(/[,\n]/u)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

// Validate a theorem id the way the pure schema will: kebab-case plus uniqueness.
export function idValidator(existingIds: readonly string[]): (value: string) => true | string {
  return (value) => {
    const id = value.trim();
    if (!THEOREM_ID_RE.test(id)) {
      return 'id must be kebab-case ([a-z0-9] then [a-z0-9-])';
    }
    if (existingIds.includes(id)) return 'id "' + id + '" already exists';
    return true;
  };
}

// Validate a timeout entry against the schema bound (1..600).
export function timeoutValidator(value: string): true | string {
  const trimmed = value.trim();
  if (trimmed === '') return true;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 600) {
    return 'timeout_sec must be an integer between 1 and 600';
  }
  return true;
}

// Non-empty text field with a default the human may keep by pressing Enter.
async function askText(
  prompt: TheoremPromptPort,
  message: string,
  current: string,
): Promise<string> {
  return (await prompt.input(message, { default: current })).trim();
}

// Multi-line prose field; empty input keeps the current body.
async function askBlock(
  prompt: TheoremPromptPort,
  message: string,
  current: string,
): Promise<string> {
  const entered = await prompt.editor(message, current === '' ? {} : { default: current });
  const trimmed = entered.trim();
  return trimmed === '' ? current : trimmed;
}

// Compose the instance-relative path: an optional one-level group directory.
export function theoremPathOf(id: string, group: string): string {
  const clean = group.trim().replace(/^\/+|\/+$/gu, '');
  return clean === ''
    ? THEOREMS_DIR_REL + '/' + id + '.yaml'
    : THEOREMS_DIR_REL + '/' + clean + '/' + id + '.yaml';
}

// Collect a brand-new theorem from nothing.
export async function promptNewTheorem(
  prompt: TheoremPromptPort,
  scope: DraftScope,
): Promise<TheoremDraft> {
  const id = (
    await prompt.input('Theorem id (kebab-case, used as the file name)', {
      validate: idValidator(scope.existingIds),
    })
  ).trim();

  // A group is optional; an empty choice keeps the file at the root.
  const choices = [
    { name: '(no group)', value: '' },
    ...scope.groups.map((group) => ({ name: group, value: group })),
    { name: '(type a new group)', value: ' NEW ' },
  ];
  const picked = await prompt.select('Subdirectory group', choices, { default: '' });
  const group =
    picked.trim() === 'NEW' ? await askText(prompt, 'New group name', '') : picked.trim();

  const title = await askText(prompt, 'Title (one line)', '');
  const statement = await askBlock(
    prompt,
    'Statement (the invariant itself; empty keeps it blank)',
    '',
  );
  const rationale = await askBlock(
    prompt,
    'Rationale (why this invariant exists; empty keeps it blank)',
    '',
  );
  const severity = await prompt.select<TheoremSeverity>(
    'Severity',
    [
      { name: 'hard (blocks and escalates)', value: 'hard' },
      { name: 'advisory (allows documented drift)', value: 'advisory' },
    ],
    { default: 'hard' },
  );
  const status = await prompt.select<TheoremStatus>(
    'Status',
    [
      { name: 'active', value: 'active' },
      { name: 'deprecated', value: 'deprecated' },
    ],
    { default: 'active' },
  );
  const scopeCsv = await askText(
    prompt,
    'Scope globs (comma or newline separated; empty means project-wide)',
    '',
  );
  const tagsCsv = await askText(prompt, 'Tags (comma separated; empty for none)', '');
  const verifyCommand = await askText(
    prompt,
    'Verify command (empty to skip; the gate runs it under timeout_sec)',
    '',
  );
  const timeoutRaw =
    verifyCommand === ''
      ? ''
      : await prompt.input('Verify timeout_sec (1..600)', {
          default: '60',
          validate: timeoutValidator,
        });

  const scopeList = splitList(scopeCsv);
  const tags = splitList(tagsCsv);
  const verify =
    verifyCommand === ''
      ? undefined
      : { command: verifyCommand, timeout_sec: Number.parseInt(timeoutRaw.trim(), 10) || 60 };

  const doc: TheoremDocument = {
    id,
    title,
    statement,
    rationale,
    severity,
    status,
    ...(scopeList.length > 0 ? { scope: scopeList } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(verify === undefined ? {} : { verify }),
  };
  return { doc, yaml: renderTheoremYaml(doc), filePath: theoremPathOf(id, group) };
}

// The editable fields of an existing theorem, in wizard order.
const EDITABLE_FIELDS = [
  { name: 'title', value: 'title' },
  { name: 'statement', value: 'statement' },
  { name: 'rationale', value: 'rationale' },
  { name: 'severity', value: 'severity' },
  { name: 'status', value: 'status' },
  { name: 'scope', value: 'scope' },
  { name: 'tags', value: 'tags' },
  { name: 'verify', value: 'verify' },
] as const;

type EditableField = (typeof EDITABLE_FIELDS)[number]['value'];

// Field-by-field edit of one existing theorem. The human may keep every value by
// pressing Enter, so an edit that changes nothing produces an empty diff.
export async function promptEditTheorem(
  prompt: TheoremPromptPort,
  current: TheoremDocument,
  currentPath: string,
): Promise<TheoremDraft> {
  const doc: TheoremDocument = { ...current };
  let editing = true;
  while (editing) {
    const field = await prompt.select<EditableField | 'done'>(
      'Which field do you want to change?',
      [...EDITABLE_FIELDS, { name: '(finish editing)', value: 'done' }],
      { default: 'done' },
    );
    if (field === 'done') {
      editing = false;
      continue;
    }
    if (field === 'title') doc.title = await askText(prompt, 'Title', doc.title);
    else if (field === 'statement') {
      doc.statement = await askBlock(prompt, 'Statement', doc.statement);
    } else if (field === 'rationale') {
      doc.rationale = await askBlock(prompt, 'Rationale', doc.rationale);
    } else if (field === 'severity') {
      doc.severity = await prompt.select<TheoremSeverity>(
        'Severity',
        [
          { name: 'hard (blocks and escalates)', value: 'hard' },
          { name: 'advisory (allows documented drift)', value: 'advisory' },
        ],
        { default: doc.severity },
      );
    } else if (field === 'status') {
      doc.status = await prompt.select<TheoremStatus>(
        'Status',
        [
          { name: 'active', value: 'active' },
          { name: 'deprecated', value: 'deprecated' },
        ],
        { default: doc.status },
      );
    } else if (field === 'scope') {
      const entered = await askText(
        prompt,
        'Scope globs (comma separated)',
        (doc.scope ?? []).join(', '),
      );
      const list = splitList(entered);
      if (list.length === 0) delete doc.scope;
      else doc.scope = list;
    } else if (field === 'tags') {
      const entered = await askText(prompt, 'Tags (comma separated)', (doc.tags ?? []).join(', '));
      const list = splitList(entered);
      if (list.length === 0) delete doc.tags;
      else doc.tags = list;
    } else {
      const command = await askText(
        prompt,
        'Verify command (empty removes it)',
        doc.verify?.command ?? '',
      );
      if (command === '') {
        delete doc.verify;
      } else {
        const timeoutRaw = await prompt.input('Verify timeout_sec (1..600)', {
          default: String(doc.verify?.timeout_sec ?? 60),
          validate: timeoutValidator,
        });
        doc.verify = { command, timeout_sec: Number.parseInt(timeoutRaw.trim(), 10) || 60 };
      }
    }
  }
  // The path is never re-derived from the id: a grouped theorem must keep its
  // subdirectory, so an edit cannot silently move the file.
  return { doc, yaml: renderTheoremYaml(doc), filePath: currentPath };
}

// Re-throw only prompt interruptions: every other failure is a real bug.
export function isAborted(error: unknown): boolean {
  return error instanceof PromptAborted;
}
