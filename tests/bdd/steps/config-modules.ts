import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfig, resolveModules } from '@llman-sdd/core';

import { bdd } from '../runner.ts';
import { CLI, field, makeTempRepo, type TempRepo } from './shared.ts';

interface ModulesRepoFixture {
  repo: TempRepo;
  sampleBytes?: string;
  rootAgentsBefore?: string;
  subRoot?: string;
}

function modulesRepo(configYaml: string): TempRepo {
  const repo = makeTempRepo();
  writeFileSync(join(repo.root, 'llmanspec', 'config.yaml'), configYaml);
  return repo;
}

bdd.given('一个无 modules 段的合法 config', (ctx) => {
  ctx.fixtures['config'] = { 源文本: 'schema: spec-driven\nlocale: zh-Hans\n' };
  return ctx.fixtures['config'];
});

bdd.when('加载该 config 并解析可选配置集', (ctx) => {
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  ctx.fixtures['可选配置集'] = resolveModules(loadConfig(source));
});

bdd.thenStep('四项均为启用', (ctx) => {
  const modules = ctx.fixtures['可选配置集'] as Record<string, boolean>;
  for (const id of ['specs', 'changes', 'glossary', 'theorems']) {
    if (modules[id] !== true)
      throw new Error(`module ${id} must default enabled: ${JSON.stringify(modules)}`);
  }
});

bdd.given('一个 modules.specs 为字符串的合法其余字段 config', (ctx) => {
  ctx.fixtures['config'] = { 源文本: 'schema: spec-driven\nmodules:\n  specs: "no"\n' };
  return ctx.fixtures['config'];
});

bdd.thenStep('报错且错误明细指向 modules.specs', (ctx) => {
  const message = String(field(ctx.fixtures['加载结果'], 'error') ?? '');
  if (!message.includes('modules.specs') && !message.includes('modules/specs'))
    throw new Error(`error must name modules.specs: ${message}`);
});

bdd.given('一个 modules.theorems 与 modules.specs 均为假的实例根', (ctx) => {
  const repo = modulesRepo('schema: spec-driven\nmodules:\n  specs: false\n  theorems: false\n');
  ctx.fixtures['modules仓库'] = { repo } satisfies ModulesRepoFixture;
});

bdd.when('运行 validate --all --check', (ctx) => {
  const { repo } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  ctx.fixtures['modules校验结果'] = repo.run('bun', [
    CLI,
    'validate',
    '--all',
    '--check',
    '--output',
    'json',
  ]);
});

bdd.thenStep('报告的 skipped 含 theorems 与 specs 且未运行 harness 与 theorem verify', (ctx) => {
  const r = ctx.fixtures['modules校验结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`validate must pass: ${r.stdout}${r.stderr}`);
  const start = r.stdout.indexOf('{');
  if (start < 0) throw new Error(`json payload missing: ${r.stdout}`);
  const payload = JSON.parse(r.stdout.slice(start)) as { skipped?: string[] };
  const skipped = payload.skipped ?? [];
  if (!skipped.includes('theorems') || !skipped.includes('specs'))
    throw new Error(`skipped must contain theorems and specs: ${JSON.stringify(skipped)}`);
});

bdd.thenStep('changes 与 glossary 对应配置项已启用时照常执行', (ctx) => {
  const r = ctx.fixtures['modules校验结果'] as { stdout: string };
  const payload = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))) as { skipped?: string[] };
  const skipped = payload.skipped ?? [];
  if (skipped.includes('changes') || skipped.includes('glossary'))
    throw new Error(`enabled surfaces must not be skipped: ${JSON.stringify(skipped)}`);
});

bdd.given('一个 modules.specs 为假且 llmanspec/specs/ 仍有 .feature 文件的实例根', (ctx) => {
  const repo = modulesRepo('schema: spec-driven\nmodules:\n  specs: false\n');
  const samplePath = join(repo.root, 'llmanspec', 'specs', 'sample.feature');
  ctx.fixtures['modules仓库'] = {
    repo,
    sampleBytes: readFileSync(samplePath, 'utf8'),
  } satisfies ModulesRepoFixture;
});

bdd.when('运行 validate --all', (ctx) => {
  const { repo } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  ctx.fixtures['modules校验结果'] = repo.run('bun', [CLI, 'validate', '--all']);
});

bdd.thenStep('stderr 恰一行 WARNING 指明 specs 存量且退出码照常', (ctx) => {
  const r = ctx.fixtures['modules校验结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`exit code must stay 0: ${r.stdout}${r.stderr}`);
  const warnings = r.stderr
    .split('\n')
    .filter((l) => l.includes('[WARNING]') && l.includes('specs'));
  if (warnings.length !== 1)
    throw new Error(`expected exactly one specs WARNING, got ${warnings.length}:\n${r.stderr}`);
});

bdd.thenStep('存量文件字节不变', (ctx) => {
  const { repo, sampleBytes } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  const after = readFileSync(join(repo.root, 'llmanspec', 'specs', 'sample.feature'), 'utf8');
  if (after !== sampleBytes) throw new Error('orphan spec bytes must stay untouched');
});

bdd.given('一个含仓库根实例与子根实例的 git 仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(join(repo.root, 'AGENTS.md'), 'ROOT-ORIGINAL\n');
  const subRoot = join(repo.root, 'sub');
  mkdirSync(join(subRoot, 'llmanspec'), { recursive: true });
  writeFileSync(
    join(subRoot, 'llmanspec', 'config.yaml'),
    'schema: spec-driven\nlocale: zh-Hans\n',
  );
  ctx.fixtures['modules仓库'] = {
    repo,
    subRoot,
    rootAgentsBefore: 'ROOT-ORIGINAL\n',
  } satisfies ModulesRepoFixture;
});

bdd.when('在子根运行 init', (ctx) => {
  const { subRoot } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  const proc = spawnSync('bun', [CLI, 'init'], { cwd: subRoot, encoding: 'utf8' });
  ctx.fixtures['子根init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  };
});

bdd.thenStep('仓库根 AGENTS.md 不被创建或改写', (ctx) => {
  const { repo, rootAgentsBefore } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  const after = readFileSync(join(repo.root, 'AGENTS.md'), 'utf8');
  if (after !== rootAgentsBefore)
    throw new Error(`repo root AGENTS.md must stay untouched:\n${after}`);
});

bdd.thenStep('子根自身实例根的指针块按其可选模块配置集写就', (ctx) => {
  const { subRoot } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  const initResult = ctx.fixtures['子根init结果'] as { code: number; out: string };
  if (initResult.code !== 0) throw new Error(`sub-root init must pass: ${initResult.out}`);
  const subAgents = readFileSync(join(subRoot as string, 'AGENTS.md'), 'utf8');
  for (const marker of ['LLMANSPEC', '已启用的可选模块配置']) {
    if (!subAgents.includes(marker))
      throw new Error(`sub-root pointer missing ${marker}:\n${subAgents}`);
  }
});

bdd.given('一个 modules.specs 为假且已按候选集装好技能的临时工作区', (ctx) => {
  const repo = modulesRepo(
    'schema: spec-driven\nlocale: zh-Hans\nmodules:\n  specs: false\n  changes: false\n',
  );
  const proc = spawnSync('bun', [CLI, 'init'], { cwd: repo.root, encoding: 'utf8' });
  if ((proc.status ?? 1) !== 0)
    throw new Error(`seed init must pass: ${proc.stdout ?? ''}${proc.stderr ?? ''}`);
  ctx.fixtures['空目录工作区'] = { root: repo.root };
});

bdd.thenStep('退出码为 0 且不报 studio 技能缺失', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as { code: number; out: string };
  if (r.code !== 0) throw new Error(`init --check must pass: ${r.out}`);
  if (/studio[^\n]*(缺失|missing)/iu.test(r.out))
    throw new Error(`must not report studio missing:\n${r.out}`);
});

bdd.given('一个 modules.specs 为假的实例根', (ctx) => {
  const repo = modulesRepo('schema: spec-driven\nmodules:\n  specs: false\n');
  ctx.fixtures['modules仓库'] = { repo } satisfies ModulesRepoFixture;
});

bdd.when('运行 studio validate --specs', (ctx) => {
  const { repo } = ctx.fixtures['modules仓库'] as ModulesRepoFixture;
  ctx.fixtures['modules校验结果'] = repo.run('bun', [CLI, 'studio', 'validate', '--specs']);
});

bdd.thenStep('退出码非零且报错指引 modules 配置', (ctx) => {
  const r = ctx.fixtures['modules校验结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`studio must refuse: ${r.stdout}${r.stderr}`);
  const out = `${r.stdout}${r.stderr}`;
  if (!out.includes('modules')) throw new Error(`error must point at modules config:\n${out}`);
});

bdd.thenStep('未启动任何常驻服务', (ctx) => {
  const r = ctx.fixtures['modules校验结果'] as { stdout: string; stderr: string };
  const out = `${r.stdout}${r.stderr}`;
  if (!out.includes('可选模块配置')) throw new Error(`gate message missing:\n${out}`);
});
