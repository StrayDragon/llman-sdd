/**
 * Pure glossary rendering helpers: L0 compact index table and starter YAML
 * scaffold (zero IO).
 */
import { GLOSSARY_SCHEMA_URL, type GlossaryEntry } from './schema.ts';

function escapeMdCell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll(/\r?\n/gu, ' ').trim();
}

/** Render a compact L0 Markdown table for human or prompt consumption. */
export function renderGlossaryIndexTable(entries: readonly GlossaryEntry[]): string {
  if (entries.length === 0) return '未找到匹配的术语 (glossary) 条目。';
  const lines = ['| 术语 (glossary) | 别名 | 领域 | 摘要 |', '| --- | --- | --- | --- |'];
  for (const entry of entries) {
    const aliases = entry.aliases && entry.aliases.length > 0 ? entry.aliases.join(', ') : '-';
    lines.push(
      `| ${escapeMdCell(entry.name)} | ${escapeMdCell(aliases)} | ${escapeMdCell(entry.domain)} | ${escapeMdCell(entry.summary)} |`,
    );
  }
  return lines.join('\n');
}

/** Render a human-readable detail view for a single glossary entry. */
export function renderGlossaryTermDetail(entry: GlossaryEntry): string {
  const lines = [
    `${entry.name}（${entry.id}）`,
    `领域：${entry.domain}`,
    `文件：${entry.filePath}`,
    `摘要：${entry.summary}`,
  ];
  if (entry.aliases && entry.aliases.length > 0) {
    lines.push(`别名：${entry.aliases.join(', ')}`);
  }
  if (entry.meaning !== undefined) {
    lines.push(`含义：${entry.meaning}`);
  }
  if (entry.not && entry.not.length > 0) {
    lines.push('排除：');
    for (const item of entry.not) lines.push(`  - ${item}`);
  }
  if (entry.anchors && entry.anchors.length > 0) {
    lines.push('锚点：');
    for (const item of entry.anchors) lines.push(`  - ${item}`);
  }
  return lines.join('\n');
}

export const DEFAULT_GLOSSARY_AGENTS_MD = [
  '# 项目术语表（`llmanspec/glossary/`）',
  '',
  '本目录沉淀本项目特有的复合概念、自造缩写与受控词条，不施加 OS 强锁，走常规 Git Review。',
  '',
  '- 仅收录项目特有概念；`name` 与 `aliases` 须使用 `[[术语]]` 字面形态以便全文 1:1 匹配，`summary` 保持简短（建议 ≤ 35 字）。',
  '- 用 `not` 显式列出易混淆排除边界；`anchors` 优先指向包/目录级边界、`@req` 锚点或稳定命令入口，禁止硬编码易碎的内部源码叶子文件名（失效仅报 `WARNING`，不阻断 CI）。',
  '- 常用命令：`llman-sdd glossary list`、`llman-sdd glossary show "[[术语]]"`、`llman-sdd glossary check`、`llman-sdd glossary init --refresh-schema`。',
  '',
].join('\n');

/** Render an initial starter glossary YAML file with `$schema` LSP header. */
export function renderGlossaryStarterYaml(
  opts: { schemaRef?: string; domain?: string } = {},
): string {
  const schemaRef = opts.schemaRef ?? GLOSSARY_SCHEMA_URL;
  const domain = opts.domain ?? 'core';
  return [
    `# yaml-language-server: $schema=${schemaRef}`,
    `domain: ${domain}`,
    'description: 项目专属复合概念与自造缩写术语表（仅收录项目特有术语）',
    'terms: []',
    '',
  ].join('\n');
}
