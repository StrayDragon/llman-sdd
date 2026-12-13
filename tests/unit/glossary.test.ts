import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BUILTIN_GLOSSARY_FILE_PATH,
  GLOSSARY_SCHEMA_URL,
  builtinGlossaryEntries,
  findBuiltinGlossaryTerm,
  findGlossaryTerm,
  normalizeGlossaryTermKey,
  renderGlossaryIndexTable,
  upsertGlossarySchemaHeader,
  validateGlossarySet,
} from '@llman-sdd/core';

import { initGitRepo } from '../helpers/spawn.ts';

const CLI = join(import.meta.dirname, '..', '..', 'apps', 'cli', 'src', 'main.ts');
const TMP_DIRS: string[] = [];

afterAll(() => {
  for (const dir of TMP_DIRS) rmSync(dir, { recursive: true, force: true });
});

function mkWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-glossary-'));
  TMP_DIRS.push(dir);
  initGitRepo(dir);
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'changes'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\nlocale: zh-Hans\n');
  spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8' });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], {
    cwd: dir,
    encoding: 'utf8',
  });
  return dir;
}

function runCli(args: string[], cwd: string) {
  const env = { ...process.env };
  delete env.LLMAN_SDD_HARNESS_ACTIVE;
  return spawnSync('bun', [CLI, ...args], { cwd, encoding: 'utf8', env });
}

describe('glossary pure domain validation & lookup', () => {
  test('validates [[term]] literal syntax, global id/alias uniqueness, and case-insensitive lookup', () => {
    const validYaml = [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: sdd',
      'terms:',
      '  - id: spec-tag',
      '    name: "[[规格标签]]"',
      '    aliases:',
      '      - "[[spec tag]]"',
      '      - "[[Spec Tag]]"',
      '    summary: "specs/*.feature 受控 @tag"',
      '    not:',
      '      - "不含普通自由标签"',
      '    anchors:',
      '      - "llmanspec/specs/"',
    ].join('\n');

    const res = validateGlossarySet(
      [{ filePath: 'llmanspec/glossary/sdd.yaml', content: validYaml }],
      {
        anchorExists: () => true,
      },
    );
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
    expect(res.entries).toHaveLength(1);

    expect(normalizeGlossaryTermKey('[[Spec Tag]]')).toBe('spec tag');
    expect(findGlossaryTerm(res.entries, 'spec-tag')?.name).toBe('[[规格标签]]');
    expect(findGlossaryTerm(res.entries, '[[规格标签]]')?.id).toBe('spec-tag');
    expect(findGlossaryTerm(res.entries, '规格标签')?.id).toBe('spec-tag');
    expect(findGlossaryTerm(res.entries, '[[SPEC TAG]]')?.id).toBe('spec-tag');
    expect(findGlossaryTerm(res.entries, 'spec tag')?.id).toBe('spec-tag');

    const table = renderGlossaryIndexTable(res.entries);
    expect(table).toContain('[[规格标签]]');
    expect(table).toContain('[[spec tag]]');
  });

  test('rejects bare name/alias without [[...]] and cross-term conflicts', () => {
    const badSyntax = [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: sdd',
      'terms:',
      '  - id: bare-name',
      '    name: "引导面"',
      '    summary: "缺少括号"',
    ].join('\n');
    const r1 = validateGlossarySet([{ filePath: 'a.yaml', content: badSyntax }]);
    expect(r1.ok).toBe(false);
    expect(r1.issues.some((i) => i.level === 'ERROR' && i.kind === 'schema')).toBe(true);

    const blankSigil = [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: sdd',
      'terms:',
      '  - id: blank-name',
      '    name: "[[   ]]"',
      '    summary: "纯空白"',
    ].join('\n');
    expect(validateGlossarySet([{ filePath: 'blank.yaml', content: blankSigil }]).ok).toBe(false);

    const dupAliasA = [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: a',
      'terms:',
      '  - id: term-a',
      '    name: "[[甲术语]]"',
      '    aliases: ["[[shared]]"]',
      '    summary: "甲"',
    ].join('\n');
    const dupAliasB = [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: b',
      'terms:',
      '  - id: term-b',
      '    name: "[[乙术语]]"',
      '    aliases: ["[[SHARED]]"]',
      '    summary: "乙"',
    ].join('\n');
    const r2 = validateGlossarySet([
      { filePath: 'a.yaml', content: dupAliasA },
      { filePath: 'b.yaml', content: dupAliasB },
    ]);
    expect(r2.ok).toBe(false);
    expect(r2.issues.some((i) => i.kind === 'duplicate_term' && i.level === 'ERROR')).toBe(true);
  });

  test('treats missing/leaf anchors and missing $schema header strictly as non-blocking WARNING', () => {
    const yaml = [
      'domain: sdd',
      'terms:',
      '  - id: soft-demo',
      '    name: "[[软锚示例]]"',
      '    summary: "测试软锚点"',
      '    anchors:',
      '      - "packages/core/src/nonexistent/leaf.ts"',
    ].join('\n');
    const res = validateGlossarySet([{ filePath: 'llmanspec/glossary/sdd.yaml', content: yaml }], {
      anchorExists: () => false,
    });
    expect(res.ok).toBe(true);
    expect(res.issues.every((i) => i.level === 'WARNING')).toBe(true);
    expect(res.issues.some((i) => i.kind === 'missing_schema_header')).toBe(true);
    expect(res.issues.filter((i) => i.kind === 'soft_anchor').length).toBeGreaterThanOrEqual(2);
  });

  test('resolves @req soft anchors against reqExists and warns on missing or malformed refs', () => {
    const yaml = [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: sdd',
      'terms:',
      '  - id: req-anchor-demo',
      '    name: "[[需求软锚]]"',
      '    summary: "校验 @req 软锚点"',
      '    anchors:',
      '      - "@req:r1"',
      '      - "@req:r1#合法场景"',
      '      - "@req:r99999"',
      '      - "@req:r1#不存在场景"',
      '      - "@req:not-an-id"',
    ].join('\n');
    const res = validateGlossarySet([{ filePath: 'llmanspec/glossary/sdd.yaml', content: yaml }], {
      reqExists: (reqId, scenarioName) =>
        reqId === 'r1' && (scenarioName === null || scenarioName === '合法场景'),
    });
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(3);
    expect(res.issues.every((i) => i.level === 'WARNING' && i.kind === 'soft_anchor')).toBe(true);
    expect(res.issues.some((i) => i.message.includes('@req:r99999'))).toBe(true);
    expect(res.issues.some((i) => i.message.includes('@req:r1#不存在场景'))).toBe(true);
    expect(res.issues.some((i) => i.message.includes('@req:not-an-id'))).toBe(true);
  });

  test('upsertGlossarySchemaHeader adds and refreshes idempotently', () => {
    const first = upsertGlossarySchemaHeader('domain: core\nterms: []\n');
    expect(first.changed).toBe(true);
    expect(
      first.content.startsWith(`# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}\n`),
    ).toBe(true);
    const second = upsertGlossarySchemaHeader(first.content);
    expect(second.changed).toBe(false);

    const bomWithHeader = `\uFEFF# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}\ndomain: core\nterms: []\n`;
    const refreshedBom = upsertGlossarySchemaHeader(bomWithHeader);
    expect(refreshedBom.changed).toBe(true);
    expect(refreshedBom.content.match(/yaml-language-server/gu)?.length).toBe(1);
  });
});

describe('builtin glossary (r219/r220)', () => {
  test('exposes [[规格标签]]/[[图谱标签]]/[[锚点标签]] as read-only entries', () => {
    const entries = builtinGlossaryEntries();
    expect(entries.map((entry) => entry.id)).toEqual(['spec-tag', 'graph-tag', 'anchor-tag']);
    expect(entries.every((entry) => entry.domain === 'llman-sdd')).toBe(true);
    expect(entries.every((entry) => entry.filePath === BUILTIN_GLOSSARY_FILE_PATH)).toBe(true);
    expect(findBuiltinGlossaryTerm('spec tag')?.name).toBe('[[规格标签]]');
    expect(findBuiltinGlossaryTerm('[[图谱标签]]')?.id).toBe('graph-tag');
  });

  test('glossary show falls back to builtin terms without project glossary', () => {
    const dir = mkWorkspace();
    const showRes = runCli(['glossary', 'show', '[[图谱标签]]', '--json'], dir);
    expect(showRes.status).toBe(0);
    const parsed = JSON.parse(showRes.stdout) as { id: string; domain: string };
    expect(parsed.id).toBe('graph-tag');
    expect(parsed.domain).toBe('llman-sdd');
    expect(showRes.stderr).not.toContain('[NOTE]');
  });

  test('glossary show emits [NOTE] for builtin terms in human output', () => {
    const dir = mkWorkspace();
    const showRes = runCli(['glossary', 'show', '[[图谱标签]]', '--output', 'human'], dir);
    expect(showRes.status).toBe(0);
    expect(showRes.stdout).toContain('[[图谱标签]]');
    expect(showRes.stderr).toContain('[NOTE]');
  });

  test('a project id collision also shadows the builtin fallback', () => {
    const dir = mkWorkspace();
    mkdirSync(join(dir, 'llmanspec', 'glossary'), { recursive: true });
    writeFileSync(
      join(dir, 'llmanspec', 'glossary', 'core.yaml'),
      [
        `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
        'domain: core',
        'terms:',
        '  - id: graph-tag',
        '    name: "[[自定义图谱]]"',
        '    summary: "项目自定义词条"',
      ].join('\n'),
    );
    const showRes = runCli(['glossary', 'show', '[[图谱标签]]', '--json'], dir);
    expect(showRes.status).toBe(1);
    const listRes = runCli(['glossary', 'list', '--include-builtin', '--json'], dir);
    const payload = JSON.parse(listRes.stdout) as { items: { id: string; domain: string }[] };
    expect(
      payload.items.some((item) => item.id === 'graph-tag' && item.domain === 'llman-sdd'),
    ).toBe(false);
  });

  test('glossary list keeps builtin terms behind --include-builtin and shadows project terms', () => {
    const dir = mkWorkspace();
    const plain = runCli(['glossary', 'list', '--json'], dir);
    expect((JSON.parse(plain.stdout) as { total: number }).total).toBe(0);

    const included = runCli(['glossary', 'list', '--include-builtin', '--json'], dir);
    expect(included.status).toBe(0);
    const payload = JSON.parse(included.stdout) as { total: number; items: { id: string }[] };
    expect(payload.total).toBe(3);
    expect(payload.items.map((item) => item.id)).toEqual(['spec-tag', 'graph-tag', 'anchor-tag']);

    mkdirSync(join(dir, 'llmanspec', 'glossary'), { recursive: true });
    writeFileSync(
      join(dir, 'llmanspec', 'glossary', 'core.yaml'),
      [
        `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
        'domain: core',
        'terms:',
        '  - id: graph-tag',
        '    name: "[[图谱标签]]"',
        '    summary: "项目自定义图谱标签"',
      ].join('\n'),
    );
    const shadowed = runCli(['glossary', 'list', '--include-builtin', '--json'], dir);
    const shadowedPayload = JSON.parse(shadowed.stdout) as {
      total: number;
      items: { id: string; domain: string }[];
    };
    expect(shadowedPayload.total).toBe(3);
    expect(shadowedPayload.items.find((item) => item.id === 'graph-tag')?.domain).toBe('core');
    expect(shadowedPayload.items.filter((item) => item.domain === 'llman-sdd')).toHaveLength(2);
  });
});

describe('glossary CLI surface & validate --check integration', () => {
  test('bare glossary exits 2; init/list/show/check and validate --check work end to end', () => {
    const dir = mkWorkspace();
    const bare = runCli(['glossary'], dir);
    expect(bare.status).toBe(2);

    const initRes = runCli(['glossary', 'init'], dir);
    expect(initRes.status).toBe(0);
    expect(readFileSync(join(dir, 'llmanspec', 'glossary', 'AGENTS.md'), 'utf8')).toContain(
      '[[术语]]',
    );

    const missing = runCli(['glossary', 'show', 'nonexistent-term'], dir);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('[hint] fix:');

    writeFileSync(
      join(dir, 'llmanspec', 'glossary', 'core.yaml'),
      [
        `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
        'domain: core',
        'terms:',
        '  - id: guide-surface',
        '    name: "[[引导面]]"',
        '    aliases: ["[[Guide Surface]]"]',
        '    summary: "受控引导面"',
        '    anchors:',
        '      - "missing/path/nowhere"',
      ].join('\n'),
    );
    const validatePass = runCli(['validate', '--specs', '--check', '--strict'], dir);
    expect(validatePass.status).toBe(0);

    writeFileSync(
      join(dir, 'llmanspec', 'glossary', 'broken.yaml'),
      'domain: BAD_DOMAIN\nterms: []\n',
    );
    const validateFail = runCli(['validate', '--specs', '--check'], dir);
    expect(validateFail.status).toBe(1);
    expect(validateFail.stderr).toContain('术语表校验失败');
  });

  test('glossary check resolves @req anchors against current instance specs as WARNING-only (#24)', () => {
    const dir = mkWorkspace();
    writeFileSync(
      join(dir, 'llmanspec', 'specs', 'demo.feature'),
      [
        '# language: zh-CN',
        '# purpose: 测试术语表 @req 软锚点解析',
        '',
        '功能: demo',
        '',
        '  @req:r1',
        '  规则: 示例规则',
        '    描述文本',
        '',
        '    场景: 正常场景',
        '      假如 前置条件',
        '      当 执行动作',
        '      那么 预期结果',
        '',
      ].join('\n'),
    );
    mkdirSync(join(dir, 'llmanspec', 'glossary'), { recursive: true });
    writeFileSync(
      join(dir, 'llmanspec', 'glossary', 'demo.yaml'),
      [
        `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
        'domain: demo',
        'terms:',
        '  - id: demo-term',
        '    name: "[[示例术语]]"',
        '    summary: "验证 @req 锚点解析"',
        '    anchors:',
        '      - "@req:r1"',
        '      - "@req:r1#正常场景"',
        '      - "@req:r99999"',
        '      - "@req:r1#不存在场景"',
      ].join('\n'),
    );

    const checkRes = runCli(['glossary', 'check', '--json'], dir);
    expect(checkRes.status).toBe(0);
    const payload = JSON.parse(checkRes.stdout) as {
      ok: boolean;
      errorCount: number;
      warningCount: number;
      issues: { level: string; kind: string; message: string }[];
    };
    expect(payload.ok).toBe(true);
    expect(payload.errorCount).toBe(0);
    expect(payload.warningCount).toBe(2);
    expect(payload.issues.every((i) => i.level === 'WARNING' && i.kind === 'soft_anchor')).toBe(
      true,
    );
    expect(payload.issues.some((i) => i.message.includes('@req:r99999'))).toBe(true);
    expect(payload.issues.some((i) => i.message.includes('@req:r1#不存在场景'))).toBe(true);

    const validateRes = runCli(['validate', '--specs', '--check', '--strict'], dir);
    expect(validateRes.status).toBe(0);
    expect(validateRes.stderr).toContain('@req:r99999');
  });

  test('glossary schema artifact is deterministically generated and tamper-checked by gen-schema --check', () => {
    const repoRoot = join(import.meta.dirname, '..', '..');
    const schemaSrc = join(
      repoRoot,
      'artifacts',
      'schema',
      'glossary',
      'llmanspec-glossary.schema.json',
    );
    const tmpDir = mkdtempSync(join(tmpdir(), 'llman-glossary-schema-'));
    TMP_DIRS.push(tmpDir);
    const copyPath = join(tmpDir, 'llmanspec-glossary.schema.json');
    const original = readFileSync(schemaSrc, 'utf8');
    writeFileSync(copyPath, original);

    const okRes = spawnSync('bun', ['scripts/gen-schema.ts', '--check', copyPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(okRes.status).toBe(0);

    writeFileSync(copyPath, `${original}\n// tampered\n`);
    const driftRes = spawnSync('bun', ['scripts/gen-schema.ts', '--check', copyPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(driftRes.status).toBe(1);

    const unknownPath = join(tmpDir, 'unknown.schema.json');
    writeFileSync(unknownPath, '{}');
    const unknownRes = spawnSync('bun', ['scripts/gen-schema.ts', '--check', unknownPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(unknownRes.status).toBe(1);
  });
});
