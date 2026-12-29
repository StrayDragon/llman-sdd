import { expect, test } from 'bun:test';
// semantic drift: a flag whose VALUE DOMAIN is wrong (`review --capability`
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  BUILTIN_GLOSSARY,
  BUILTIN_TAG_GUIDANCE,
  DIALECT_TAGS,
  MANAGED_SUBDIR_AGENTS,
  TRANSITIONS_INTROSPECTION,
  buildTemplateVars,
  readSkillVersion,
  extractStudioMachines,
  findGuidanceUnitDrift,
  guidanceColumnsFor,
  loadSkillTemplates,
  loadUnitRegistry,
  renderSpecTagIndexUnit,
  renderSpecTagsUnit,
  renderTemplate,
  updateFileWithMarkers,
  type SddConfig,
} from '@llman-sdd/core';

import { makeCliContext } from '../../apps/cli/src/cli-shared.ts';
import { createProgram } from '../../apps/cli/src/program.ts';
import { parseCapability } from '../../packages/core/src/spec/parser.ts';
import { UNIT_FILES } from '../../packages/core/src/templates/skills.ts';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const TEMPLATES_DIR = join(REPO_ROOT, 'packages', 'core', 'templates');
const LOCALES = ['zh-Hans'] as const;

type Locale = (typeof LOCALES)[number];

/** Patterns that must NOT appear in ANY template markdown file. */
const FORBIDDEN_EVERYWHERE: readonly { pattern: RegExp; reason: string }[] = [
  {
    pattern: /llman-sdd (index|context)\b/u,
    reason:
      'index and context were removed; locate specs with `list --specs` and read the .feature files',
  },
  {
    pattern: /review --capability/u,
    reason:
      '`--capability` takes a spec id; the human-review checkpoint must call plain `llman-sdd review` (a change id here exits 1 and reads as CRITICAL)',
  },
  {
    pattern: /--skip-specs/u,
    reason: '`--skip-specs` was removed (D1): templates must not mention the deleted flag at all',
  },
  {
    pattern:
      /\bcheckpoint\b|change delta|feature_delta|solidify|\.delta\.toon|project import|\bdeltaCount\b|\bno-interactive\b/u,
    reason:
      'deleted surface (D1): templates must not name `change checkpoint` / delta toolchain / `--no-interactive` / `deltaCount` — removed command and flag surface has no stub, and guidance must not narrate the removal',
  },
  {
    pattern: /tasks\[\]\.test/u,
    reason: 'no JSON surface exposes `tasks[].test`; guidance must read the task text instead',
  },
  {
    pattern:
      /Enter apply only when|进入 apply 前须 `readyToImplement|apply 前须 `readyToImplement=true`|仅当 `readyToImplement=true` 时用|仅当 `readyToImplement=true` 才进入 apply/u,
    reason:
      'readyToImplement=true is unreachable before implementation (tasks-done gates it) — apply entry must key on the specs-landed gate, not readyToImplement',
  },
  {
    pattern: /requires `readyToImplement`\)|（须 `readyToImplement`）|（须 readyToImplement）/u,
    reason:
      'pipeline pointers must not label apply as "requires readyToImplement"; use "after Specs landing"',
  },
  {
    pattern:
      /\(until `readyToImplement=true`\)|\(through `readyToImplement=true`\)|（直到 `readyToImplement=true`）|（至 `readyToImplement=true`）/u,
    reason: 'propose/ff end at the specs-landed gate, not at readyToImplement=true',
  },
  {
    pattern: /Implement \(readyToImplement\)|实施（须 readyToImplement）/u,
    reason: 'apply node label must key on specs-landed, not readyToImplement',
  },
  {
    pattern: /implement\/archive without `readyToImplement`|未 `readyToImplement` 就实施\/归档/u,
    reason:
      'ethics: implementing is gated by Branch binding + specs-landed gate; only archiving requires readyToImplement=true',
  },
];

/** Patterns that must NOT appear in a specific template file (both locales). */
const FORBIDDEN_PER_FILE: Readonly<Record<string, readonly { pattern: RegExp; reason: string }[]>> =
  {
    'skills/llman-sdd-change/playbooks/archive.md': [
      {
        pattern: /no auto commit|无自动提交/u,
        reason:
          '`change archive` shares the finalize close-out commit; "no auto commit" misstates the implementation',
      },
    ],
  };

/** Markers that MUST appear in a specific template file (both locales). */
const REQUIRED_PER_FILE: Readonly<Record<string, readonly string[]>> = {
  'llmanspec-agents-stub.md': [
    'llmanspec/theorems/',
    'llmanspec/glossary/',
    'changes_deferred/',
    'llmanspec/**/AGENTS.md',
    '[[术语]]',
    'theorem list',
    '[hint]',
    'validate --all --check --strict',
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
    '@state',
    '@flow',
  ],
  'skills/llman-sdd-specs/SKILL.md': [
    'list --specs',
    'spec next-req-id',
    'spec add-req',
    'spec add-scenario',
    'spec new',
    'spec resolve-req',
    'spec anchor add',
    'spec anchor sync',
    '@state',
    '@flow',
    '@nodes',
    '引用',
    '稳定锚点引用',
    '可执行场景优先判据',
    '就地改绑定',
    'check_dangling_bdd_command',
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
    'studio serve --open',
  ],
  'skills/llman-sdd-specs/references/graph-dsl.md': [
    'studio validate --specs',
    'spec transitions',
    'validate --specs --strict',
    'studio serve --open',
    '仅末列为结论',
    '表格结构合法',
    '验证',
    '项目测试',
  ],
  'skills/llman-sdd-studio/SKILL.md': [
    'studio serve --open',
    'studio state list',
    'studio mcp --print-config',
    'kind=machine&target=',
    'kind=doc&target=',
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'skills/llman-sdd-specs/playbooks/doctor.md': [
    'Features/Gherkin',
    'validate --specs --check --strict',
    'validate --specs --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
    'spec unbound',
    'project dedupe-req-ids',
    'check_dangling_bdd_command',
  ],
  'skills/llman-sdd-specs/playbooks/compact.md': [
    'specs.check_command',
    'validate --specs --check --strict',
    'validate --specs --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'skills/llman-sdd-studio/playbooks/drift.md': [
    'spec anchor add',
    'spec anchor sync',
    'specs.check_command',
    'validate --all --check --strict',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'skills/llman-sdd-change/SKILL.md': [
    'tasks.md',
    '收口',
    '流水线步骤',
    'merge-base',
    '用例数',
    'graph --check',
    'validate',
    '--check',
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'skills/llman-sdd-change/playbooks/archive.md': [
    'change archive',
    'specs.check_command',
    'archive(sdd)',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'skills/llman-sdd-review/SKILL.md': [
    'review-agent-env-preflight',
    'review.handoff_mode',
    'CRITICAL',
    '--check --strict',
    '--force-check',
    '--defer-spec-check',
    'merge-base',
    'specs.verify_prompt',
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'skills/llman-sdd-autopilot/SKILL.md': [
    'disable-model-invocation: true',
    'llman-sdd-review',
    'theorem check',
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'subdir-agents/changes.md': [
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
  'subdir-agents/specs.md': [
    'specs.check_command',
    'validate --all --strict',
    'validate --anchors --strict',
    'specs.anchors.enabled',
  ],
};

function templatePath(locale: Locale, rel: string): string {
  return join(TEMPLATES_DIR, locale, rel);
}

/** All template md relpaths across locales (shared with the everyFile walk). */
function collectAllTemplateRels(): string[] {
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...walk(full));
      else if (entry.endsWith('.md')) out.push(full);
    }
    return out;
  };
  return walk(join(TEMPLATES_DIR, 'zh-Hans')).map((p) =>
    p.slice(join(TEMPLATES_DIR, 'zh-Hans').length + 1),
  );
}
void collectAllTemplateRels;

const TEMPLATE_IO = {
  exists: existsSync,
  readText: (path: string) => readFileSync(path, 'utf8'),
};
const DEFAULT_ALL_ON_CONFIG = {
  schema: 'spec-driven',
  locale: 'zh-Hans',
} as unknown as SddConfig;
const DEFAULT_VARS = buildTemplateVars(DEFAULT_ALL_ON_CONFIG, '0.15.0');
const DEFAULT_UNITS = loadUnitRegistry(TEMPLATE_IO, TEMPLATES_DIR, ['zh-Hans']);

function renderRel(locale: Locale, rel: string, vars = DEFAULT_VARS): string {
  return renderTemplate(readFileSync(templatePath(locale, rel), 'utf8'), DEFAULT_UNITS, vars);
}

test('template guidance semantics match CLI value domains and behavior (r70)', () => {
  const violations: string[] = [];
  const checked = new Set<string>();

  for (const locale of LOCALES) {
    for (const [rel, rules] of Object.entries(FORBIDDEN_PER_FILE)) {
      const text = renderRel(locale, rel);
      checked.add(`${locale}/${rel}`);
      for (const { pattern, reason } of rules) {
        if (pattern.test(text))
          violations.push(`[${locale}/${rel}] forbidden /${pattern.source}/ → ${reason}`);
      }
    }
    for (const [rel, markers] of Object.entries(REQUIRED_PER_FILE)) {
      const lower = renderRel(locale, rel).toLowerCase();
      checked.add(`${locale}/${rel}`);
      for (const marker of markers) {
        const alts = marker.split('|');
        if (!alts.some((alt) => lower.includes(alt.toLowerCase())))
          violations.push(`[${locale}/${rel}] missing marker "${marker}"`);
      }
    }
  }

  const collectMarkdown = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...collectMarkdown(full));
      else if (entry.endsWith('.md')) out.push(full);
    }
    return out;
  };
  const files = collectMarkdown(TEMPLATES_DIR).map((p) => p.slice(TEMPLATES_DIR.length + 1));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const text = readFileSync(join(TEMPLATES_DIR, file), 'utf8');
    for (const { pattern, reason } of FORBIDDEN_EVERYWHERE) {
      if (pattern.test(text))
        violations.push(`[${file}] forbidden /${pattern.source}/ → ${reason}`);
    }
  }

  expect(checked.size).toBeGreaterThan(0);
  expect(violations).toEqual([]);
});

test('template gate guidance never requires --check --strict without a config branch (r70)', () => {
  const violations: string[] = [];
  for (const rel of collectAllTemplateRels()) {
    const lines = renderRel('zh-Hans', rel).split('\n');
    for (const [index, line] of lines.entries()) {
      if (!line.includes('--check --strict')) continue;
      if (
        line.includes('specs.check_command') ||
        line.includes('specs.check_dangling_bdd_command')
      ) {
        continue;
      }
      violations.push(`${rel}:${index + 1}: ${line.trim()}`);
    }
  }
  expect(violations).toEqual([]);
});

/** Fenced code blocks (``` … ```) with 1-based start/end lines and body text. */
function fencedBlocks(text: string): { startLine: number; endLine: number; body: string }[] {
  const lines = text.split('\n');
  const blocks: { startLine: number; endLine: number; body: string }[] = [];
  let index = 0;
  while (index < lines.length) {
    if (!/^\s*```/u.test(lines[index]!)) {
      index += 1;
      continue;
    }
    const startLine = index + 1;
    const body: string[] = [];
    index += 1;
    while (index < lines.length && !/^\s*```/u.test(lines[index]!)) {
      body.push(lines[index]!);
      index += 1;
    }
    const endLine = index < lines.length ? index + 1 : lines.length;
    blocks.push({ startLine, endLine, body: body.join('\n') });
    index += 1;
  }
  return blocks;
}

/**
 * 1-based line numbers whose `**` count is odd. Fenced code blocks and inline
 * code spans are removed first: both may legitimately carry single `**`
 * markers (`llmanspec/specs/**`, glob examples).
 */
export function findUnbalancedBoldLines(text: string): number[] {
  const fenced = new Set<number>();
  for (const { startLine, endLine } of fencedBlocks(text)) {
    for (let line = startLine; line <= endLine; line += 1) fenced.add(line);
  }
  const bad: number[] = [];
  text.split('\n').forEach((rawLine, index) => {
    const lineNumber = index + 1;
    if (fenced.has(lineNumber)) return;
    const stripped = rawLine.replaceAll(/`[^`]*`/gu, '');
    if ((stripped.match(/\*\*/gu) ?? []).length % 2 !== 0) bad.push(lineNumber);
  });
  return bad;
}

/** `# language:` example blocks that this repo's spec parser rejects. */
export function findUnparseableExamples(text: string): { line: number; message: string }[] {
  const bad: { line: number; message: string }[] = [];
  for (const { startLine, body } of fencedBlocks(text)) {
    if (!/^\s*#\s*language:/u.test(body)) continue;
    try {
      parseCapability(body, `<template example @${startLine}>`);
    } catch (error) {
      bad.push({
        line: startLine,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return bad;
}

/** Unit ids (path minus `.md`) that no template references through `unit("<id>")`. */
export function findUnreferencedUnits(
  unitFiles: readonly string[],
  referenced: ReadonlySet<string>,
): string[] {
  return unitFiles.map((file) => file.replace(/\.md$/u, '')).filter((id) => !referenced.has(id));
}

const UNIT_REFERENCE = /unit\(\s*["']([^"']+)["']\s*\)/gu;

test('template source hygiene: bold pairing, parseable examples, no orphan units (r70)', () => {
  const violations: string[] = [];
  const referenced = new Set<string>();

  for (const rel of collectAllTemplateRels()) {
    const text = readFileSync(templatePath('zh-Hans', rel), 'utf8');
    for (const line of findUnbalancedBoldLines(text))
      violations.push(`[zh-Hans/${rel}:${line}] unbalanced bold '**' marker`);
    for (const { line, message } of findUnparseableExamples(text))
      violations.push(`[zh-Hans/${rel}:${line}] unparseable '# language:' example → ${message}`);
    for (const match of text.matchAll(UNIT_REFERENCE)) referenced.add(match[1]!);
  }

  for (const id of findUnreferencedUnits(UNIT_FILES, referenced))
    violations.push(
      `[packages/core/src/templates/skills.ts] UNIT_FILES entry '${id}' has no unit("${id}") reference`,
    );

  expect(violations).toEqual([]);
});

test('template source hygiene helpers report planted defects (r70)', () => {
  expect(findUnbalancedBoldLines('fine **pair** here\nbroken **marker\n')).toEqual([2]);
  expect(
    findUnparseableExamples('```gherkin\n# language: zh-CN\nnot gherkin at all\n```\n').length,
  ).toBe(1);
  expect(findUnreferencedUnits(['skills/a.md', 'spec/b.md'], new Set(['skills/a']))).toEqual([
    'spec/b',
  ]);
});

test('managed subdir AGENTS.md registry parity, idempotency, and external portability (r216)', () => {
  const registeredRels = new Set(MANAGED_SUBDIR_AGENTS.map((entry) => entry.templateRel));
  expect(MANAGED_SUBDIR_AGENTS.map((entry) => entry.id)).toEqual([
    'specs',
    'changes',
    'changes_deferred',
    'glossary',
    'theorems',
  ]);

  const subdirDir = join(TEMPLATES_DIR, 'zh-Hans', 'subdir-agents');
  const diskRels = readdirSync(subdirDir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => `subdir-agents/${name}`)
    .toSorted();
  expect(diskRels).toEqual([...registeredRels].toSorted());

  const repoSpecificLeaks = [
    /\b(stable-anchor-references|core-zero-io|cli-dual-runtime|studio-production-hygiene)\b/u,
    /\[\[(引导面|规格标签|锚点标签)\]\]/u,
    /\b(?:packages|apps|src)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx)\b/u,
  ];

  for (const entry of MANAGED_SUBDIR_AGENTS) {
    const raw = readFileSync(templatePath('zh-Hans', entry.templateRel), 'utf8').trimEnd();
    expect(raw.length).toBeGreaterThan(40);
    for (const leak of repoSpecificLeaks) {
      expect(leak.test(raw), `${entry.templateRel} leaked ${leak.source}`).toBe(false);
    }

    const first = updateFileWithMarkers('# Project Custom Notes\n', raw);
    expect(first).toContain('# Project Custom Notes');
    const second = updateFileWithMarkers(first, raw);
    expect(second).toBe(first);
  }
});

test('guidance units match builtin glossary SSOT and dialect whitelist (r221)', () => {
  expect(new Set(BUILTIN_TAG_GUIDANCE.map((entry) => entry.tag))).toEqual(new Set(DIALECT_TAGS));
  expect(
    new Set(TRANSITIONS_INTROSPECTION.tags.map((entry) => entry.tag.replace('@', ''))),
  ).toEqual(new Set(DIALECT_TAGS));
  const graphTag = BUILTIN_GLOSSARY.terms.find((term) => term.id === 'graph-tag');
  const mentioned = new Set(
    (graphTag?.meaning ?? '').matchAll(/@([a-z][a-z0-9_]*)/gu).map((match) => match[1]!),
  );
  expect(mentioned).toEqual(new Set(DIALECT_TAGS));
  expect(UNIT_FILES.toSorted()).toEqual(['gate-evidence.md', 'spec-tag-index.md', 'spec-tags.md']);

  for (const guidance of BUILTIN_TAG_GUIDANCE) {
    if (guidance.columns !== undefined) continue;
    const family =
      TRANSITIONS_INTROSPECTION.columnFamilies[guidance.tag as 'state' | 'flow' | 'nodes'];
    expect(guidanceColumnsFor(guidance)).toEqual({
      required: family.required,
      optional: family.optional,
    });
  }

  const unitsDir = join(TEMPLATES_DIR, 'zh-Hans', 'units');
  const drift = findGuidanceUnitDrift(
    { exists: existsSync, readText: (path) => readFileSync(path, 'utf8') },
    unitsDir,
  );
  expect(drift).toEqual([]);
  expect(renderSpecTagsUnit()).toContain('`@state`');
  expect(renderSpecTagIndexUnit()).toContain('[[图谱标签]]');
});

test('template tag mentions stay inside the dialect whitelist (r70)', () => {
  const allowed = new Set<string>([...DIALECT_TAGS, 'req', 'llmanspec']);
  const violations: string[] = [];
  for (const rel of collectAllTemplateRels()) {
    const text = readFileSync(templatePath('zh-Hans', rel), 'utf8');
    for (const match of text.matchAll(/@([a-z][a-z0-9_]*)/gu)) {
      const tag = match[1]!;
      if (!allowed.has(tag)) violations.push(`[zh-Hans/${rel}] @${tag}`);
    }
  }
  expect(violations).toEqual([]);
});

interface CliCommandNode {
  name(): string;
  aliases(): readonly string[];
  readonly commands: readonly CliCommandNode[];
  readonly options: readonly { readonly long?: string; readonly short?: string }[];
}

function optionFlagsFor(cmd: CliCommandNode): Set<string> {
  const flags = new Set<string>(['--help', '-h', '--version', '-V']);
  for (const opt of cmd.options) {
    if (opt.long) {
      flags.add(opt.long);
      if (opt.long.startsWith('--no-')) flags.add(`--${opt.long.slice(5)}`);
    }
    if (opt.short) flags.add(opt.short);
  }
  return flags;
}

function extractCliCandidates(text: string): string[] {
  const rawSnippets: string[] = [];
  for (const match of text.matchAll(/`([^`\n]+)`/gu)) {
    rawSnippets.push(match[1]!.trim());
  }
  const lines = text.split('\n');
  let inShellFence = false;
  for (const line of lines) {
    const fence = /^\s*```([a-zA-Z0-9_-]*)/u.exec(line);
    if (fence) {
      const lang = fence[1]!.toLowerCase();
      inShellFence = !inShellFence && (lang === 'bash' || lang === 'sh' || lang === 'shell');
      continue;
    }
    if (inShellFence) {
      const trimmed = line.trim();
      if (trimmed !== '' && !trimmed.startsWith('#')) rawSnippets.push(trimmed);
    }
  }
  const out: string[] = [];
  for (const snippet of rawSnippets) {
    for (const seg of snippet.split(/\s*(?:&&|\|\||;|\|)\s*/u)) {
      const s = seg.trim();
      if (s.startsWith('llman-sdd ')) out.push(s);
    }
  }
  return out;
}

export function findInvalidCliExamples(text: string, program: CliCommandNode): string[] {
  const violations: string[] = [];
  const rootFlags = optionFlagsFor(program);

  for (const raw of extractCliCandidates(text)) {
    const tokens = raw
      .slice('llman-sdd '.length)
      .replaceAll(/"[^"]*"/gu, '<str>')
      .replaceAll(/'[^']*'/gu, '<str>')
      .split(/\s+/u)
      .filter((t) => t !== '');
    if (tokens.length === 0) continue;

    let node: CliCommandNode = program;
    let idx = 0;
    const first = tokens[0]!;
    if (first.startsWith('<') || first.startsWith('[')) continue;

    while (idx < tokens.length) {
      const tok = tokens[idx]!;
      if (tok.startsWith('-')) break;
      if (tok.startsWith('<') || tok.startsWith('[')) {
        if (node !== program && node.commands.length > 0) {
          violations.push(
            `placeholder '${tok}' cannot follow group command '${node.name()}' in \`${raw}\``,
          );
        }
        break;
      }
      const child = node.commands.find((c) => c.name() === tok || c.aliases().includes(tok));
      if (child === undefined) {
        if (node === program || node.commands.length > 0) {
          violations.push(`unknown subcommand '${tok}' in \`${raw}\``);
        }
        break;
      }
      node = child;
      idx += 1;
    }

    const validFlags = new Set<string>([...rootFlags, ...optionFlagsFor(node)]);
    let hasHelpFlag = false;
    for (let i = idx; i < tokens.length; i += 1) {
      const cleaned = tokens[i]!.replace(/^\[+/u, '').replace(/[\],.;:)]+$/u, '');
      if (!cleaned.startsWith('-') || cleaned === '-' || cleaned === '--') continue;
      const flagName = cleaned.split('=')[0]!;
      if (flagName === '--help' || flagName === '-h') hasHelpFlag = true;
      if (!validFlags.has(flagName)) {
        violations.push(`unknown option '${flagName}' on '${node.name()}' in \`${raw}\``);
      }
    }
    if (node !== program && node.commands.length > 0 && !hasHelpFlag && idx === tokens.length) {
      violations.push(`incomplete group command '${node.name()}' without subcommand in \`${raw}\``);
    }
  }
  return violations;
}

test('all template CLI examples match real Commander subcommands and options', () => {
  const program = createProgram(makeCliContext());
  const violations: string[] = [];

  for (const rel of collectAllTemplateRels()) {
    const text = renderRel('zh-Hans', rel);
    for (const v of findInvalidCliExamples(text, program)) {
      violations.push(`[zh-Hans/${rel}] ${v}`);
    }
  }
  expect(violations).toEqual([]);

  const planted = findInvalidCliExamples(
    [
      'bad inline: `llman-sdd studio comment reply d1 --comment-id c1` and `llman-sdd change attach x`',
      'bad root flag: `llman-sdd --bogus-root-flag`',
      'bad bare group: `llman-sdd studio` and `llman-sdd studio <draft-id> apply`',
      'bad chained: `llman-sdd list && llman-sdd bogus --json`',
      '```bash',
      'llman-sdd bogus --bad',
      '```',
    ].join('\n'),
    program,
  );
  expect(planted.some((v) => v.includes('--comment-id'))).toBe(true);
  expect(planted.some((v) => v.includes("unknown subcommand 'attach'"))).toBe(true);
  expect(planted.some((v) => v.includes('--bogus-root-flag'))).toBe(true);
  expect(planted.some((v) => v.includes("incomplete group command 'studio'"))).toBe(true);
  expect(planted.some((v) => v.includes("placeholder '<draft-id>'"))).toBe(true);
  expect(planted.some((v) => v.includes("unknown subcommand 'bogus'"))).toBe(true);
  expect(planted.some((v) => v.includes('--bad'))).toBe(true);
});

test('graph-dsl and onboard Gherkin examples extract valid Studio machines', () => {
  for (const rel of [
    'skills/llman-sdd-specs/references/graph-dsl.md',
    'skills/llman-sdd-studio/playbooks/onboard.md',
  ]) {
    const text = renderRel('zh-Hans', rel);
    const blocks = fencedBlocks(text).filter((b) => /^\s*#\s*language:/u.test(b.body));
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const cap = parseCapability(block.body, `${rel}:${block.startLine}`);
      const machines = extractStudioMachines([
        { fileName: `${cap.featureName}.feature`, doc: cap, specId: cap.featureName },
      ]);
      expect(
        machines.length,
        `${rel}:${block.startLine} example must carry a graph tag and extract at least 1 machine`,
      ).toBeGreaterThan(0);
    }
  }
});

function lintRenderedMarkdown(label: string, text: string): string[] {
  const issues: string[] = [];
  if (/\n{3,}/u.test(text)) issues.push(`${label}: 2+ consecutive blank lines`);
  if (/Agent MUST NOT/u.test(text)) issues.push(`${label}: mixed English 'Agent MUST NOT'`);
  if (/(；核对；|直接或语义违背、|，，|。。|、、|；。|：。|：，)/u.test(text)) {
    issues.push(`${label}: broken punctuation sequence`);
  }

  const fenced = new Set<number>();
  for (const { startLine, endLine } of fencedBlocks(text)) {
    for (let line = startLine; line <= endLine; line += 1) fenced.add(line);
  }

  const lines = text.split('\n');
  let expectedHeadingNum = 0;
  let expectedListNum = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const lineNum = i + 1;
    if (fenced.has(lineNum)) {
      expectedListNum = 0;
      continue;
    }
    const line = lines[i]!;
    const trimmed = line.trim();

    const indent = /^[ \t]*/u.exec(line)?.[0].length ?? 0;
    const nextLine = lines[i + 1] ?? '';
    const nextIndent = /^[ \t]*/u.exec(nextLine)?.[0].length ?? 0;
    const nextTrimmed = nextLine.trim();

    if (trimmed.endsWith('、')) {
      issues.push(`${label}:${lineNum}: trailing punctuation (${trimmed})`);
    }
    if (trimmed.endsWith('；')) {
      const isSiblingBullet =
        /^[-*]\s+/u.test(trimmed) && /^[-*]\s+/u.test(nextTrimmed) && nextIndent === indent;
      if (!isSiblingBullet) {
        issues.push(`${label}:${lineNum}: dangling semicolon (${trimmed})`);
      }
    }
    if (/^[-*]\s+.*：$/u.test(trimmed)) {
      if (nextTrimmed === '' || nextIndent <= indent) {
        issues.push(`${label}:${lineNum}: empty colon list item (${trimmed})`);
      }
    }

    const h2Num = /^## (\d+)\.\s+/u.exec(line);
    if (h2Num !== null) {
      const num = Number(h2Num[1]);
      if (expectedHeadingNum === 0 && num !== 1) {
        issues.push(`${label}:${lineNum}: heading numbering starts at ${num} instead of 1`);
      } else if (expectedHeadingNum > 0 && num !== expectedHeadingNum + 1) {
        issues.push(
          `${label}:${lineNum}: heading numbering jumped from ${expectedHeadingNum} to ${num}`,
        );
      }
      expectedHeadingNum = num;
    }

    const listNum = /^(\d+)\.\s+/u.exec(line);
    if (listNum !== null) {
      const num = Number(listNum[1]);
      if (expectedListNum === 0 && num !== 1) {
        issues.push(`${label}:${lineNum}: list numbering starts at ${num} instead of 1`);
      } else if (expectedListNum > 0 && num !== expectedListNum + 1) {
        issues.push(`${label}:${lineNum}: list numbering jumped from ${expectedListNum} to ${num}`);
      }
      expectedListNum = num;
    } else if (trimmed === '' || /^#{1,6}\s/u.test(line)) {
      expectedListNum = 0;
    }
  }
  return issues;
}

test('all 16 modules combinations render clean markdown without leaks or broken grammar', () => {
  const violations: string[] = [];
  const bools = [false, true] as const;

  for (const specs of bools) {
    for (const changes of bools) {
      for (const glossary of bools) {
        for (const theorems of bools) {
          const combo = `specs=${specs},changes=${changes},glossary=${glossary},theorems=${theorems}`;
          const cfg = {
            schema: 'spec-driven',
            locale: 'zh-Hans',
            modules: { specs, changes, glossary, theorems },
          } as unknown as SddConfig;
          const vars = buildTemplateVars(cfg, '0.15.0');

          const surfaces: Array<[string, string]> = [
            ['root-agents-pointer.md', renderRel('zh-Hans', 'root-agents-pointer.md', vars)],
            ['llmanspec-agents-stub.md', renderRel('zh-Hans', 'llmanspec-agents-stub.md', vars)],
          ];
          const enabledSubdirs = new Set<string>();
          if (specs) enabledSubdirs.add('specs');
          if (changes) {
            enabledSubdirs.add('changes');
            enabledSubdirs.add('changes_deferred');
          }
          if (glossary) enabledSubdirs.add('glossary');
          if (theorems) enabledSubdirs.add('theorems');
          for (const entry of MANAGED_SUBDIR_AGENTS) {
            if (!enabledSubdirs.has(entry.id)) continue;
            surfaces.push([entry.templateRel, renderRel('zh-Hans', entry.templateRel, vars)]);
          }
          for (const skill of loadSkillTemplates(TEMPLATE_IO, TEMPLATES_DIR, cfg, vars)) {
            if (readSkillVersion(skill.content) !== '0.15.0') {
              violations.push(
                `[${combo}] ${skill.name}/SKILL.md: invalid YAML frontmatter or missing metadata.version`,
              );
            }
            surfaces.push([`${skill.name}/SKILL.md`, skill.content]);
            for (const nested of skill.files) {
              surfaces.push([`${skill.name}/${nested.relativePath}`, nested.content]);
            }
          }

          for (const [name, rendered] of surfaces) {
            const label = `[${combo}] ${name}`;
            violations.push(...lintRenderedMarkdown(label, rendered));
            if (
              !theorems &&
              /\btheorem (list|check|show|edit)\b|llmanspec\/theorems\//u.test(rendered)
            ) {
              violations.push(`${label}: leaked theorems reference when modules.theorems=false`);
            }
            if (
              !specs &&
              /llmanspec\/specs\/|specs\.check_command|spec anchor|studio validate|--defer-spec-check/u.test(
                rendered,
              )
            ) {
              violations.push(`${label}: leaked specs reference when modules.specs=false`);
            }
            if (
              !changes &&
              /llman-sdd change (diff|new|start|archive)|llman-sdd validate <id>|llmanspec\/changes\//u.test(
                rendered,
              )
            ) {
              violations.push(`${label}: leaked changes reference when modules.changes=false`);
            }
          }
        }
      }
    }
  }

  expect(violations).toEqual([]);
});
