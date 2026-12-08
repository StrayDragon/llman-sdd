import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { GLOSSARY_SCHEMA_URL } from '@llman-sdd/core';

import { bdd } from '../runner.ts';
import { CLI, makeTempRepo, type TempRepo } from './shared.ts';

function seedGlossaryRepo(yamlContent: string): TempRepo {
  const repo = makeTempRepo();
  mkdirSync(join(repo.root, 'llmanspec', 'glossary'), { recursive: true });
  writeFileSync(join(repo.root, 'llmanspec', 'glossary', 'sdd.yaml'), yamlContent);
  return repo;
}

bdd.given('一个含合法项目术语表的临时工作区', (ctx) => {
  const repo = seedGlossaryRepo(
    [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: sdd',
      'terms:',
      '  - id: guide-surface',
      '    name: "[[引导面]]"',
      '    aliases:',
      '      - "[[Guide Surface]]"',
      '    summary: "受控引导面集合"',
      '    anchors:',
      '      - "llmanspec/specs/"',
    ].join('\n'),
  );
  ctx.fixtures['glossary仓库'] = { repo };
});

bdd.given('一个术语表含失效路径锚点与代码叶子文件锚点的临时工作区', (ctx) => {
  const repo = seedGlossaryRepo(
    [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: sdd',
      'terms:',
      '  - id: anchor-demo',
      '    name: "[[软锚演示]]"',
      '    summary: "用于验证软锚点不阻断"',
      '    anchors:',
      '      - "does/not/exist/dir"',
      '      - "packages/core/src/change/lifecycle.ts"',
    ].join('\n'),
  );
  ctx.fixtures['glossary仓库'] = { repo };
});

bdd.given('一个已初始化的临时工作区', (ctx) => {
  const repo = makeTempRepo();
  ctx.fixtures['glossary仓库'] = { repo };
});

bdd.when('运行 glossary check --json', (ctx) => {
  const { repo } = ctx.fixtures['glossary仓库'] as { repo: TempRepo };
  ctx.fixtures['glossary结果'] = repo.run('bun', [CLI, 'glossary', 'check', '--json']);
});

bdd.when('写入与已有术语冲突的别名后运行 glossary check --json', (ctx) => {
  const { repo } = ctx.fixtures['glossary仓库'] as { repo: TempRepo };
  writeFileSync(
    join(repo.root, 'llmanspec', 'glossary', 'extra.yaml'),
    [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: extra',
      'terms:',
      '  - id: other-term',
      '    name: "[[另一术语]]"',
      '    aliases:',
      '      - "[[guide surface]]"',
      '    summary: "与已有别名冲突"',
    ].join('\n'),
  );
  ctx.fixtures['glossary结果'] = repo.run('bun', [CLI, 'glossary', 'check', '--json']);
});

bdd.thenStep('glossary 校验通过且退出码为 0', (ctx) => {
  const r = ctx.fixtures['glossary结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`expected exit 0, got ${r.code}: ${r.stdout}${r.stderr}`);
  const parsed = JSON.parse(r.stdout) as { ok: boolean; errorCount: number };
  if (!parsed.ok || parsed.errorCount !== 0) {
    throw new Error(`expected ok=true errorCount=0, got: ${r.stdout}`);
  }
});

bdd.thenStep('glossary 校验报 ERROR 且退出码非零', (ctx) => {
  const r = ctx.fixtures['glossary结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`expected non-zero exit, got 0: ${r.stdout}${r.stderr}`);
  const parsed = JSON.parse(r.stdout) as { ok: boolean; errorCount: number };
  if (parsed.ok || parsed.errorCount < 1) {
    throw new Error(`expected ok=false errorCount>=1, got: ${r.stdout}`);
  }
});

bdd.thenStep('glossary 校验退出码为 0 且仅输出 anchor WARNING', (ctx) => {
  const r = ctx.fixtures['glossary结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`soft anchor must not fail exit code: ${r.stdout}${r.stderr}`);
  const parsed = JSON.parse(r.stdout) as {
    ok: boolean;
    errorCount: number;
    warningCount: number;
    issues: { level: string; kind: string }[];
  };
  if (!parsed.ok || parsed.errorCount !== 0 || parsed.warningCount < 1) {
    throw new Error(`expected warning-only pass, got: ${r.stdout}`);
  }
  if (!parsed.issues.every((i) => i.level === 'WARNING' && i.kind === 'soft_anchor')) {
    throw new Error(`expected only soft_anchor WARNING issues, got: ${r.stdout}`);
  }
});

bdd.when('运行 glossary init 后补充中英双语 [[规格标签]] 词条', (ctx) => {
  const { repo } = ctx.fixtures['glossary仓库'] as { repo: TempRepo };
  const initRes = repo.run('bun', [CLI, 'glossary', 'init']);
  if (initRes.code !== 0)
    throw new Error(`glossary init failed: ${initRes.stdout}${initRes.stderr}`);
  writeFileSync(
    join(repo.root, 'llmanspec', 'glossary', 'core.yaml'),
    [
      `# yaml-language-server: $schema=${GLOSSARY_SCHEMA_URL}`,
      'domain: core',
      'terms:',
      '  - id: spec-tag',
      '    name: "[[规格标签]]"',
      '    aliases:',
      '      - "[[spec tag]]"',
      '      - "[[Spec Tag]]"',
      '    summary: "specs/*.feature 受控 @tag"',
    ].join('\n'),
  );
});

bdd.when('运行 glossary list --json 与 glossary show "{query}" --json', (ctx, query: string) => {
  const { repo } = ctx.fixtures['glossary仓库'] as { repo: TempRepo };
  ctx.fixtures['glossaryList结果'] = repo.run('bun', [CLI, 'glossary', 'list', '--json']);
  ctx.fixtures['glossaryShow结果'] = repo.run('bun', [CLI, 'glossary', 'show', query, '--json']);
});

bdd.thenStep('list 输出 L0 紧凑词表且 show 经裸英文别名精准命中 [[规格标签]]', (ctx) => {
  const listRes = ctx.fixtures['glossaryList结果'] as {
    code: number;
    stdout: string;
    stderr: string;
  };
  const showRes = ctx.fixtures['glossaryShow结果'] as {
    code: number;
    stdout: string;
    stderr: string;
  };
  if (listRes.code !== 0)
    throw new Error(`glossary list failed: ${listRes.stdout}${listRes.stderr}`);
  if (showRes.code !== 0)
    throw new Error(`glossary show failed: ${showRes.stdout}${showRes.stderr}`);
  const listJson = JSON.parse(listRes.stdout) as { total: number; items: { name: string }[] };
  const showJson = JSON.parse(showRes.stdout) as { id: string; name: string };
  if (listJson.total !== 1 || listJson.items[0]?.name !== '[[规格标签]]') {
    throw new Error(`unexpected glossary list payload: ${listRes.stdout}`);
  }
  if (showJson.id !== 'spec-tag' || showJson.name !== '[[规格标签]]') {
    throw new Error(`unexpected glossary show payload: ${showRes.stdout}`);
  }
});

bdd.when('删去顶部 schema 注释头并运行 glossary init --refresh-schema', (ctx) => {
  const { repo } = ctx.fixtures['glossary仓库'] as { repo: TempRepo };
  const yamlPath = join(repo.root, 'llmanspec', 'glossary', 'core.yaml');
  const lines = readFileSync(yamlPath, 'utf8').split('\n').slice(1).join('\n');
  writeFileSync(yamlPath, lines);
  ctx.fixtures['glossaryRefresh结果'] = repo.run('bun', [
    CLI,
    'glossary',
    'init',
    '--refresh-schema',
  ]);
});

bdd.thenStep('顶部 yaml-language-server schema 头被幂等补齐', (ctx) => {
  const { repo } = ctx.fixtures['glossary仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['glossaryRefresh结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`refresh-schema failed: ${r.stdout}${r.stderr}`);
  const content = readFileSync(join(repo.root, 'llmanspec', 'glossary', 'core.yaml'), 'utf8');
  if (!content.startsWith('# yaml-language-server: $schema=')) {
    throw new Error(`missing refreshed $schema header:\n${content}`);
  }
  const second = repo.run('bun', [CLI, 'glossary', 'init', '--refresh-schema']);
  if (second.code !== 0 || !second.stdout.includes('already up to date')) {
    throw new Error(`refresh-schema must be idempotent: ${second.stdout}${second.stderr}`);
  }
});
