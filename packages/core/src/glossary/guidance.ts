/**
 * Pure guidance-unit rendering (glossary-builtin r221): renders the spec-tag
 * quick reference and tag index from BUILTIN_GLOSSARY + TRANSITIONS_INTROSPECTION.
 * Zero IO; the generator script and tests share these functions.
 */
import { TRANSITIONS_INTROSPECTION } from '../validation/xstateTransitions.ts';
import { BUILTIN_GLOSSARY, BUILTIN_TAG_GUIDANCE, type BuiltinTagGuidance } from './builtin.ts';

export interface GuidanceUnitIo {
  exists(path: string): boolean;
  readText(path: string): string;
}

export interface GuidanceUnitDrift {
  readonly rel: string;
  readonly expected: string;
  readonly actual: string | null;
}

const COLUMN_FAMILY_TAGS = new Set(['state', 'flow', 'nodes']);

function mdCell(text: string): string {
  return text.replaceAll('|', '\\|');
}

function codeCell(text: string): string {
  return `\`${mdCell(text)}\``;
}

/** Column family for one tag: fixed wording for decision_table, introspection otherwise. */
export function guidanceColumnsFor(guidance: BuiltinTagGuidance): {
  required: readonly string[];
  optional: readonly string[];
} {
  if (guidance.columns !== undefined) return guidance.columns;
  if (!COLUMN_FAMILY_TAGS.has(guidance.tag)) {
    throw new Error(`no column family for tag: ${guidance.tag}`);
  }
  const family =
    TRANSITIONS_INTROSPECTION.columnFamilies[guidance.tag as 'state' | 'flow' | 'nodes'];
  return { required: family.required, optional: family.optional };
}

/** Canonical tag table injected into the graph-dsl reference. */
export function renderSpecTagsUnit(): string {
  const lines = [
    '| 标签 / 列 | 适用场景 | 必需中文列名（zh-Hans） | 可选列 | 说明 |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const guidance of BUILTIN_TAG_GUIDANCE) {
    const columns = guidanceColumnsFor(guidance);
    const required = columns.required.map(codeCell).join(' \\| ');
    const optional =
      columns.optional.length === 0 ? '—' : columns.optional.map(codeCell).join(' \\| ');
    lines.push(
      `| \`@${guidance.tag}\` | ${guidance.scenario} | ${required} | ${optional} | ${guidance.notes}；${guidance.boundary} |`,
    );
  }
  lines.push(
    '| `引用` 列 | 在 `@nodes` 节点行声明嵌套子机/子图指针 | `@req:<id>` 或 `@req:<id>#<场景名>`（含空格用 `@req:<id>#"带空格 场景"`） | — | 仅表示层级展开引用 |',
  );
  lines.push('');
  lines.push('- 本表口径与 `llman-sdd spec transitions` 输出一致。');
  return `${lines.join('\n')}\n`;
}

/** One-line tag index injected into the managed AGENTS block. */
export function renderSpecTagIndexUnit(): string {
  const tags = BUILTIN_TAG_GUIDANCE.map((guidance) => `\`@${guidance.tag}\``).join('/');
  const termName = (id: string): string =>
    BUILTIN_GLOSSARY.terms.find((term) => term.id === id)?.name ?? id;
  return `仅 ${tags} 为受控图谱标签；${termName('graph-tag')} 与 ${termName('anchor-tag')} 同属 ${termName('spec-tag')}，细则见 \`llman-sdd-specs\` 技能的图方言参考。\n`;
}

/** Single source of truth for generated unit files (script + drift gate). */
export const GUIDANCE_UNIT_TARGETS = [
  { rel: 'spec-tags.md', render: renderSpecTagsUnit },
  { rel: 'spec-tag-index.md', render: renderSpecTagIndexUnit },
] as const;

/** Compare the committed units against the SSOT-derived content. */
export function findGuidanceUnitDrift(io: GuidanceUnitIo, unitDir: string): GuidanceUnitDrift[] {
  const drift: GuidanceUnitDrift[] = [];
  for (const target of GUIDANCE_UNIT_TARGETS) {
    const path = `${unitDir}/${target.rel}`;
    const actual = io.exists(path) ? io.readText(path) : null;
    const expected = target.render();
    if (actual !== expected) drift.push({ rel: target.rel, expected, actual });
  }
  return drift;
}
