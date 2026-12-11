import {
  THEOREMS_DIR_REL,
  THEOREM_ID_RE,
  renderTheoremYaml,
  type TheoremDocument,
  type TheoremSeverity,
  type TheoremStatus,
} from '@llman-sdd/core';

import { PromptAborted, type TheoremPromptPort } from './prompts.ts';

export interface TheoremDraft {
  doc: TheoremDocument;
  yaml: string;
  filePath: string;
}

export interface DraftScope {
  existingIds: readonly string[];
  groups: readonly string[];
}

export function splitList(value: string): string[] {
  return value
    .split(/[,\n]/u)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

export function idValidator(existingIds: readonly string[]): (value: string) => true | string {
  return (value) => {
    const id = value.trim();
    if (!THEOREM_ID_RE.test(id)) {
      return 'id 必须为 kebab-case（首字符 [a-z0-9]，其余 [a-z0-9-]）';
    }
    if (existingIds.includes(id)) return 'id "' + id + '" 已存在';
    return true;
  };
}

export function timeoutValidator(value: string): true | string {
  const trimmed = value.trim();
  if (trimmed === '') return true;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 600) {
    return 'timeout_sec 必须为 1 到 600 之间的整数';
  }
  return true;
}

async function askText(
  prompt: TheoremPromptPort,
  message: string,
  current: string,
): Promise<string> {
  return (await prompt.input(message, { default: current })).trim();
}

async function askBlock(
  prompt: TheoremPromptPort,
  message: string,
  current: string,
): Promise<string> {
  const entered = await prompt.editor(message, current === '' ? {} : { default: current });
  const trimmed = entered.trim();
  return trimmed === '' ? current : trimmed;
}

export function theoremPathOf(id: string, group: string): string {
  const clean = group.trim().replace(/^\/+|\/+$/gu, '');
  return clean === ''
    ? THEOREMS_DIR_REL + '/' + id + '.yaml'
    : THEOREMS_DIR_REL + '/' + clean + '/' + id + '.yaml';
}

export async function promptNewTheorem(
  prompt: TheoremPromptPort,
  scope: DraftScope,
): Promise<TheoremDraft> {
  const id = (
    await prompt.input('定理 id（kebab-case，同时作为文件名）', {
      validate: idValidator(scope.existingIds),
    })
  ).trim();

  const choices = [
    { name: '（不分组）', value: '' },
    ...scope.groups.map((group) => ({ name: group, value: group })),
    { name: '（输入新分组）', value: ' NEW ' },
  ];
  const picked = await prompt.select('子目录分组', choices, { default: '' });
  const group = picked.trim() === 'NEW' ? await askText(prompt, '新分组名称', '') : picked.trim();

  const title = await askText(prompt, '标题（单行）', '');
  const statement = await askBlock(prompt, '规则正文（不变式本身；留空保持空白）', '');
  const rationale = await askBlock(prompt, '依据（为何存在此不变式；留空保持空白）', '');
  const severity = await prompt.select<TheoremSeverity>(
    '严重度',
    [
      { name: 'hard（阻断并升级汇报）', value: 'hard' },
      { name: 'advisory（允许有记录的偏离）', value: 'advisory' },
    ],
    { default: 'hard' },
  );
  const status = await prompt.select<TheoremStatus>(
    '状态',
    [
      { name: 'active（生效中）', value: 'active' },
      { name: 'deprecated（已废弃）', value: 'deprecated' },
    ],
    { default: 'active' },
  );
  const scopeCsv = await askText(prompt, '作用域 glob（逗号或换行分隔；留空表示全项目生效）', '');
  const tagsCsv = await askText(prompt, '标签（逗号分隔；留空表示无标签）', '');
  const verifyCommand = await askText(
    prompt,
    '校验命令（留空跳过；门禁将在 timeout_sec 限制下运行）',
    '',
  );
  const timeoutRaw =
    verifyCommand === ''
      ? ''
      : await prompt.input('校验超时 timeout_sec（1..600）', {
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

const EDITABLE_FIELDS = [
  { name: '标题 (title)', value: 'title' },
  { name: '规则正文 (statement)', value: 'statement' },
  { name: '依据 (rationale)', value: 'rationale' },
  { name: '严重度 (severity)', value: 'severity' },
  { name: '状态 (status)', value: 'status' },
  { name: '作用域 (scope)', value: 'scope' },
  { name: '标签 (tags)', value: 'tags' },
  { name: '校验命令 (verify)', value: 'verify' },
] as const;

type EditableField = (typeof EDITABLE_FIELDS)[number]['value'];

export async function promptEditTheorem(
  prompt: TheoremPromptPort,
  current: TheoremDocument,
  currentPath: string,
): Promise<TheoremDraft> {
  const doc: TheoremDocument = { ...current };
  let editing = true;
  while (editing) {
    const field = await prompt.select<EditableField | 'done'>(
      '要修改哪个字段？',
      [...EDITABLE_FIELDS, { name: '（完成编辑）', value: 'done' }],
      { default: 'done' },
    );
    if (field === 'done') {
      editing = false;
      continue;
    }
    if (field === 'title') doc.title = await askText(prompt, '标题', doc.title);
    else if (field === 'statement') {
      doc.statement = await askBlock(prompt, '规则正文', doc.statement);
    } else if (field === 'rationale') {
      doc.rationale = await askBlock(prompt, '依据', doc.rationale);
    } else if (field === 'severity') {
      doc.severity = await prompt.select<TheoremSeverity>(
        '严重度',
        [
          { name: 'hard（阻断并升级汇报）', value: 'hard' },
          { name: 'advisory（允许有记录的偏离）', value: 'advisory' },
        ],
        { default: doc.severity },
      );
    } else if (field === 'status') {
      doc.status = await prompt.select<TheoremStatus>(
        '状态',
        [
          { name: 'active（生效中）', value: 'active' },
          { name: 'deprecated（已废弃）', value: 'deprecated' },
        ],
        { default: doc.status },
      );
    } else if (field === 'scope') {
      const entered = await askText(
        prompt,
        '作用域 glob（逗号分隔）',
        (doc.scope ?? []).join(', '),
      );
      const list = splitList(entered);
      if (list.length === 0) delete doc.scope;
      else doc.scope = list;
    } else if (field === 'tags') {
      const entered = await askText(prompt, '标签（逗号分隔）', (doc.tags ?? []).join(', '));
      const list = splitList(entered);
      if (list.length === 0) delete doc.tags;
      else doc.tags = list;
    } else {
      const command = await askText(prompt, '校验命令（留空则移除）', doc.verify?.command ?? '');
      if (command === '') {
        delete doc.verify;
      } else {
        const timeoutRaw = await prompt.input('校验超时 timeout_sec（1..600）', {
          default: String(doc.verify?.timeout_sec ?? 60),
          validate: timeoutValidator,
        });
        doc.verify = { command, timeout_sec: Number.parseInt(timeoutRaw.trim(), 10) || 60 };
      }
    }
  }
  return { doc, yaml: renderTheoremYaml(doc), filePath: currentPath };
}

/** Re-throw only prompt interruptions: every other failure is a real bug. */
export function isAborted(error: unknown): boolean {
  return error instanceof PromptAborted;
}
