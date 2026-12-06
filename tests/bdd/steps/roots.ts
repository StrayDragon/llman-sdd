import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SKILLS_VERSION } from '@llman-sdd/core';

import { bdd } from '../runner.ts';
import {
  CLI,
  makeTempRepo,
  runCli,
  seedRootCheck,
  seedSubRoot,
  subRootOf,
  SUB,
  type TempRepo,
} from './shared.ts';

interface RunResult {
  code: number;
  out: string;
}

bdd.given('一个含根与子根双 llmanspec 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedSubRoot(repo, 'echo tui-ok');
  seedRootCheck(repo, 'echo root-ok');
  ctx.fixtures['双根仓库'] = { repo };
});

bdd.given('一个子根 check_command 失败的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedSubRoot(repo, 'false');
  seedRootCheck(repo, 'echo root-ok');
  ctx.fixtures['双根仓库'] = { repo };
});

bdd.when('运行 validate --specs --all-roots', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const r = repo.run('bun', [CLI, 'validate', '--specs', '--all-roots']);
  ctx.fixtures['聚合结果'] = { code: r.code, out: `${r.stdout}${r.stderr}` } satisfies RunResult;
});

bdd.when('运行 validate --specs --all-roots --check', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const r = repo.run('bun', [CLI, 'validate', '--specs', '--all-roots', '--check']);
  ctx.fixtures['聚合结果'] = { code: r.code, out: `${r.stdout}${r.stderr}` } satisfies RunResult;
});

bdd.thenStep('聚合输出按根分组且两根各执行一次', (ctx) => {
  const r = ctx.fixtures['聚合结果'] as RunResult;
  if (r.code !== 0) throw new Error(`aggregate validate failed: ${r.out}`);
  if (!r.out.includes('packages/tui')) throw new Error(`sub-root missing from output:\n${r.out}`);
  if (!r.out.includes('items: 2')) throw new Error(`aggregate totals not 2:\n${r.out}`);
});

bdd.thenStep('聚合退出码非零', (ctx) => {
  const r = ctx.fixtures['聚合结果'] as RunResult;
  if (r.code === 0) throw new Error(`failing sub-root did not fail the aggregate:\n${r.out}`);
});

bdd.given('一个根 specs scope 指向子包且子包携带 llmanspec 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedSubRoot(repo);
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'violator.feature'),
    '# language: zh-CN\n# capability: violator\n# purpose: p\n# scope: packages/tui/\n\n功能: violator\n\n  @req:r2\n  规则: 越界规则\n    系统 MUST z\n',
  );
  ctx.fixtures['双根仓库'] = { repo };
});

bdd.when('在双根仓库运行 validate --specs', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const r = repo.run('bun', [CLI, 'validate', '--specs']);
  ctx.fixtures['聚合结果'] = { code: r.code, out: `${r.stdout}${r.stderr}` } satisfies RunResult;
});

bdd.thenStep('越界 scope 只作报告制观察且 validate --specs 仍绿', (ctx) => {
  const r = ctx.fixtures['聚合结果'] as RunResult;
  if (r.out.includes('single-ownership')) {
    throw new Error(`single-ownership gate must not be revived:\n${r.out}`);
  }
  if (r.code !== 0) throw new Error(`crossing scope must stay green:\n${r.out}`);
  if (!r.out.includes('violator')) throw new Error(`spec was not validated at all:\n${r.out}`);
});

bdd.given('一个 git 仓库的临时目录', (ctx) => {
  ctx.fixtures['双根仓库'] = { repo: makeTempRepo() };
});

bdd.when('运行 init packages/tui 与 init packages/tui --skills', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const first = repo.run('bun', [CLI, 'init', SUB]);
  const skillsAfterDefault = existsSync(join(subRootOf(repo), '.agents', 'skills'));
  const second = repo.run('bun', [CLI, 'init', SUB, '--skills']);
  ctx.fixtures['子根init结果'] = {
    firstCode: first.code,
    firstOut: `${first.stdout}${first.stderr}`,
    skillsAfterDefault,
    secondCode: second.code,
    skillsAfterFlag: existsSync(join(subRootOf(repo), '.agents', 'skills')),
  };
});

bdd.thenStep('子根 llmanspec 托管块写入且缺省无 .agents/skills 且 --skills 后注入', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['子根init结果'] as {
    firstCode: number;
    firstOut: string;
    skillsAfterDefault: boolean;
    secondCode: number;
    skillsAfterFlag: boolean;
  };
  if (r.firstCode !== 0) throw new Error(`sub-root init failed: ${r.firstOut}`);
  const agents = readFileSync(join(subRootOf(repo), 'llmanspec', 'AGENTS.md'), 'utf8');
  if (!agents.includes('LLMANSPEC:START')) throw new Error('sub-root managed block missing');
  if (existsSync(join(subRootOf(repo), 'AGENTS.md'))) {
    throw new Error('sub-root must not write a root AGENTS.md');
  }
  if (r.skillsAfterDefault) throw new Error('sub-root default must not inject skills');
  if (r.secondCode !== 0) throw new Error('sub-root init --skills failed');
  if (!r.skillsAfterFlag) throw new Error('--skills did not inject');
});

const tamperManagedBlock = (path: string): void => {
  const s = readFileSync(path, 'utf8');
  writeFileSync(
    path,
    s.replace('<!-- LLMANSPEC:START -->\n', '<!-- LLMANSPEC:START -->\nTAMPER-MARK\n'),
  );
};

bdd.given('一个含根实例与子根实例的 git 仓库且两实例托管块均被篡改', (ctx) => {
  const repo = makeTempRepo();
  const rootInit = repo.run('bun', [CLI, 'init']);
  const subInit = repo.run('bun', [CLI, 'init', SUB]);
  if (rootInit.code !== 0) throw new Error(`root init failed: ${rootInit.stderr}`);
  if (subInit.code !== 0) throw new Error(`sub-root init failed: ${subInit.stderr}`);
  tamperManagedBlock(join(repo.root, 'llmanspec', 'AGENTS.md'));
  tamperManagedBlock(join(subRootOf(repo), 'llmanspec', 'AGENTS.md'));
  ctx.fixtures['双根仓库'] = { repo };
});

bdd.when('在子根运行 init --update', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const { LLMAN_SDD_HARNESS_ACTIVE: _guard, ...env } = process.env;
  const proc = spawnSync('bun', [CLI, 'init', '--update'], {
    cwd: subRootOf(repo),
    encoding: 'utf8',
    env,
  });
  ctx.fixtures['子根update结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.thenStep(
  '根实例与子根实例的 llmanspec 托管块均恢复为当前模板渲染且子根仍无 .agents/skills',
  (ctx) => {
    const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
    const r = ctx.fixtures['子根update结果'] as RunResult;
    if (r.code !== 0) throw new Error(`sub-root --update failed: ${r.out}`);
    for (const p of [
      join(repo.root, 'llmanspec', 'AGENTS.md'),
      join(subRootOf(repo), 'llmanspec', 'AGENTS.md'),
    ]) {
      const s = readFileSync(p, 'utf8');
      if (s.includes('TAMPER-MARK')) throw new Error(`stale body survived in ${p}`);
      if (!s.includes('LLMANSPEC:START')) throw new Error(`managed block missing in ${p}`);
    }
    if (existsSync(join(subRootOf(repo), '.agents', 'skills'))) {
      throw new Error('sub-root --update must not inject skills');
    }
  },
);

// r106 — 新建实例告警(祖先存在实例时 init 输出 WARNING)

bdd.given('一个根实例已初始化的 git 仓库', (ctx) => {
  const repo = makeTempRepo();
  const rootInit = repo.run('bun', [CLI, 'init']);
  if (rootInit.code !== 0) throw new Error(`root init failed: ${rootInit.stderr}`);
  ctx.fixtures['双根仓库'] = { repo };
});

bdd.when('在其空子目录运行 init packages/tui', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  mkdirSync(subRootOf(repo), { recursive: true });
  const proc = repo.run('bun', [CLI, 'init', SUB]);
  ctx.fixtures['新建实例结果'] = {
    code: proc.code,
    out: `${proc.stdout}${proc.stderr}`,
  } satisfies RunResult;
});

bdd.thenStep('packages/tui 成为新实例且 stderr 含指向根实例位置的 WARNING', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['新建实例结果'] as RunResult;
  if (r.code !== 0) throw new Error(`sub-root init failed: ${r.out}`);
  if (!existsSync(join(subRootOf(repo), 'llmanspec', 'config.yaml'))) {
    throw new Error('packages/tui did not become a new instance');
  }
  if (!r.out.includes('WARNING')) throw new Error(`no new-instance WARNING:\n${r.out}`);
  if (!r.out.includes(repo.root)) {
    throw new Error(`WARNING lacks the existing instance path ${repo.root}:\n${r.out}`);
  }
});

bdd.given('一个无任何 llmanspec 实例的空目录', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-empty-ws-'));
  ctx.fixtures['空目录工作区'] = { root };
});

bdd.when('运行 init', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const { LLMAN_SDD_HARNESS_ACTIVE: _guard, ...env } = process.env;
  const proc = spawnSync('bun', [CLI, 'init'], { cwd: root, encoding: 'utf8', env });
  ctx.fixtures['空目录init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.thenStep('stderr 无新建实例 WARNING 且实例正常创建', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`init failed: ${r.out}`);
  if (r.out.includes('WARNING')) throw new Error(`unexpected WARNING:\n${r.out}`);
});

const MANUAL_SKILLS = ['llman-sdd-autopilot'];

bdd.thenStep('手动技能的描述以仅手动起句且带禁用自动调用与 openai.yaml', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`init failed: ${r.out}`);
  for (const name of MANUAL_SKILLS) {
    const md = readFileSync(join(root, '.agents', 'skills', name, 'SKILL.md'), 'utf8');
    if (!/^description:\s*"?仅手动/mu.test(md)) {
      throw new Error(`${name} description does not start with 仅手动`);
    }
    if (!md.includes('disable-model-invocation: true')) {
      throw new Error(`${name} missing disable-model-invocation`);
    }
    const policy = readFileSync(
      join(root, '.agents', 'skills', name, 'agents', 'openai.yaml'),
      'utf8',
    );
    if (!policy.includes('allow_implicit_invocation: false')) {
      throw new Error(`${name} missing openai explicit policy`);
    }
  }
});

const workspaceBytes = (root: string): string =>
  readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8') +
  readFileSync(join(root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'), 'utf8');

/** Run `init` in a fresh temp dir and capture the pre-check workspace bytes. */
function initWorkspace(): { root: string; before: string } {
  const root = mkdtempSync(join(tmpdir(), 'llman-skillcheck-'));
  const proc = spawnSync('bun', [CLI, 'init'], { cwd: root, encoding: 'utf8' });
  if ((proc.status ?? 1) !== 0) throw new Error(`init failed: ${proc.stderr}`);
  return { root, before: workspaceBytes(root) };
}

/** Rewrite one frontmatter key across every rendered llman-sdd skill. */
function rewriteSkillField(root: string, field: RegExp, replacement: string): void {
  const skillsDir = join(root, '.agents', 'skills');
  for (const name of readdirSync(skillsDir)) {
    if (!name.startsWith('llman-sdd-')) continue;
    const file = join(skillsDir, name, 'SKILL.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace(field, replacement));
  }
}

bdd.given('一个已由 init 生成技能的临时工作区', (ctx) => {
  ctx.fixtures['空目录工作区'] = initWorkspace();
});

bdd.given('一个已由 init 生成技能且全部技能版本被改成 0.0.1 的临时工作区', (ctx) => {
  const ws = initWorkspace();
  rewriteSkillField(ws.root, /version:\s*"[\d.]+"/u, 'version: "0.0.1"');
  ctx.fixtures['空目录工作区'] = ws;
});

bdd.given('一个已由 init 生成技能且其中一个版本被改成 0.0.1 的临时工作区', (ctx) => {
  const ws = initWorkspace();
  const skill = join(ws.root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md');
  writeFileSync(
    skill,
    readFileSync(skill, 'utf8').replace(/version:\s*"[\d.]+"/u, 'version: "0.0.1"'),
  );
  ctx.fixtures['空目录工作区'] = ws;
});

bdd.given('一个已由 init 生成技能且其中一个版本高于内置版本的临时工作区', (ctx) => {
  const ws = initWorkspace();
  const major = Number(SKILLS_VERSION.split('.')[0] ?? '0') + 1;
  const skill = join(ws.root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md');
  writeFileSync(
    skill,
    readFileSync(skill, 'utf8').replace(/version:\s*"[\d.]+"/u, `version: "${major}.0.0"`),
  );
  ctx.fixtures['空目录工作区'] = ws;
});

bdd.given('一个已由 init 生成技能且版本被改成高于内置版本的临时工作区', (ctx) => {
  const ws = initWorkspace();
  const major = Number(SKILLS_VERSION.split('.')[0] ?? '0') + 1;
  rewriteSkillField(ws.root, /version:\s*"[\d.]+"/u, `version: "${major}.0.0"`);
  ctx.fixtures['空目录工作区'] = ws;
});

bdd.given('一个已由 init 生成技能且 requires_cli 被改成要求更高 CLI 的临时工作区', (ctx) => {
  const ws = initWorkspace();
  rewriteSkillField(ws.root, /requires_cli:\s*"[^"]*"/u, 'requires_cli: ">=99.0.0"');
  ctx.fixtures['空目录工作区'] = ws;
});

bdd.given('一个已由 init 生成技能且删除了一个内置技能包的临时工作区', (ctx) => {
  const ws = initWorkspace();
  rmSync(join(ws.root, '.agents', 'skills', 'llman-sdd-review'), { recursive: true, force: true });
  ctx.fixtures['空目录工作区'] = ws;
});

bdd.when('运行 init --check', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const proc = spawnSync('bun', [CLI, 'init', '--check'], { cwd: root, encoding: 'utf8' });
  ctx.fixtures['空目录init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.when('运行 init --check --update', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const proc = spawnSync('bun', [CLI, 'init', '--check', '--update'], {
    cwd: root,
    encoding: 'utf8',
  });
  ctx.fixtures['空目录init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.when('在工作区运行 init --update', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const proc = spawnSync('bun', [CLI, 'init', '--update'], { cwd: root, encoding: 'utf8' });
  ctx.fixtures['空目录init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.when('在工作区运行 init --update --force', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const proc = spawnSync('bun', [CLI, 'init', '--update', '--force'], {
    cwd: root,
    encoding: 'utf8',
  });
  ctx.fixtures['空目录init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.thenStep('init check 退出码为 0 且工作区未被改写', (ctx) => {
  const { root, before } = ctx.fixtures['空目录工作区'] as { root: string; before: string };
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`init --check failed: ${r.out}`);
  if (workspaceBytes(root) !== before) throw new Error('init --check rewrote the workspace');
});

bdd.thenStep('init check 退出码非零且输出包含 init --update', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code === 0) throw new Error('mismatched skill version was accepted');
  if (!r.out.includes('llman-sdd init --update')) throw new Error(`missing update hint:\n${r.out}`);
});

bdd.thenStep('init check 与 update 同给时退出码非零', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code === 0) throw new Error('init --check --update should fail');
});

bdd.thenStep('init check 退出码非零且报出版本不一致', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code === 0) throw new Error('mixed skill versions were accepted');
  if (!r.out.includes('disagree on version')) {
    throw new Error(`missing mixed-version report:\n${r.out}`);
  }
});

bdd.thenStep('init check 退出码非零且报出版本不一致并指引 --force', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code === 0) throw new Error('mixed ahead skill versions were accepted');
  if (!r.out.includes('disagree on version')) {
    throw new Error(`missing mixed-version report:\n${r.out}`);
  }
  if (!r.out.includes('init --update --force')) {
    throw new Error(`missing --force hint:\n${r.out}`);
  }
});

bdd.thenStep('init check 退出码为 0', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`ahead skill bundle was rejected: ${r.out}`);
});

bdd.thenStep('init check 退出码非零且输出指引升级 CLI', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code === 0) throw new Error('incompatible skill bundle was accepted');
  if (!r.out.includes('Upgrade the CLI')) throw new Error(`missing upgrade-CLI hint:\n${r.out}`);
});

bdd.thenStep('init check 退出码非零且报出缺失技能包', (ctx) => {
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code === 0) throw new Error('missing skill package was accepted');
  if (!r.out.includes('missing bundled skills')) {
    throw new Error(`missing incomplete report:\n${r.out}`);
  }
});

bdd.thenStep('技能版本仍为超前版本且输出含保留提示', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`init --update failed: ${r.out}`);
  if (!r.out.includes('skills unchanged at')) throw new Error(`missing keep notice:\n${r.out}`);
  const major = Number(SKILLS_VERSION.split('.')[0] ?? '0') + 1;
  const md = readFileSync(join(root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'), 'utf8');
  if (!md.includes(`version: "${major}.0.0"`)) throw new Error('ahead skills were overwritten');
});

bdd.thenStep('技能版本回到内置版本', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`init --update --force failed: ${r.out}`);
  const md = readFileSync(join(root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'), 'utf8');
  if (!md.includes(`version: "${SKILLS_VERSION}"`)) {
    throw new Error('--force did not restore bundled skills');
  }
});

bdd.thenStep('新旧版本戳路径都不存在', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  const r = ctx.fixtures['空目录init结果'] as RunResult;
  if (r.code !== 0) throw new Error(`init failed: ${r.out}`);
  for (const rel of ['llmanspec/.sdd-state.json', 'llmanspec/.context/sdd-state.json']) {
    if (existsSync(join(root, rel))) throw new Error(`retired stamp still written: ${rel}`);
  }
});

// @llmanspec:req:r208 版本提示以技能面 frontmatter 为准
function setupDriftWorkspace(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'llman-drift-bdd-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function driftSkillMarkdown(version: string, requiresCli = '>=0.0.0'): string {
  return `---\nname: llman-sdd-change\nmetadata:\n  version: "${version}"\n  requires_cli: "${requiresCli}"\n---\n\nbody\n`;
}

function runDriftNoteProbe(root: string): RunResult {
  const proc = spawnSync('bun', [CLI, 'change', 'new', '--from', 'demo change', '--dry-run'], {
    cwd: root,
    encoding: 'utf8',
  });
  return {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
}

const DRIFT_CFG = 'schema: spec-driven\nlocale: zh-Hans\n';

bdd.given('一个 config 合法且技能版本为 0.10.0 的临时工作区', (ctx) => {
  const root = setupDriftWorkspace({
    'llmanspec/config.yaml': DRIFT_CFG,
    '.agents/skills/llman-sdd-change/SKILL.md': driftSkillMarkdown('0.10.0'),
  });
  ctx.fixtures['漂移工作区'] = { root };
});

bdd.given('一个 config 合法且技能版本等于内置技能版本的临时工作区', (ctx) => {
  const root = setupDriftWorkspace({
    'llmanspec/config.yaml': DRIFT_CFG,
    '.agents/skills/llman-sdd-change/SKILL.md': driftSkillMarkdown(SKILLS_VERSION),
  });
  ctx.fixtures['漂移工作区'] = { root };
});

bdd.given('一个 config 合法且技能版本高于内置技能版本的临时工作区', (ctx) => {
  const major = Number(SKILLS_VERSION.split('.')[0] ?? '0') + 1;
  const root = setupDriftWorkspace({
    'llmanspec/config.yaml': DRIFT_CFG,
    '.agents/skills/llman-sdd-change/SKILL.md': driftSkillMarkdown(`${major}.0.0`),
  });
  ctx.fixtures['漂移工作区'] = { root };
});

bdd.given('一个 config 合法且无任何 llman-sdd 技能的临时工作区', (ctx) => {
  const root = setupDriftWorkspace({
    'llmanspec/config.yaml': DRIFT_CFG,
    'llmanspec/AGENTS.md': '<!-- LLMANSPEC:START -->\n\nbody\n<!-- LLMANSPEC:END -->\n',
  });
  ctx.fixtures['漂移工作区'] = { root };
});

bdd.given('一个 config 合法且技能 requires_cli 要求更高 CLI 的临时工作区', (ctx) => {
  const root = setupDriftWorkspace({
    'llmanspec/config.yaml': DRIFT_CFG,
    '.agents/skills/llman-sdd-change/SKILL.md': driftSkillMarkdown(SKILLS_VERSION, '>=99.0.0'),
  });
  ctx.fixtures['漂移工作区'] = { root };
});

bdd.given('一个根实例已注入技能且含子根实例的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const init = repo.run('bun', [CLI, 'init']);
  if (init.code !== 0) throw new Error(`root init failed: ${init.stderr}`);
  seedSubRoot(repo);
  ctx.fixtures['漂移工作区'] = { root: subRootOf(repo) };
});

bdd.when('在子根运行 init --check', (ctx) => {
  const { root } = ctx.fixtures['漂移工作区'] as { root: string };
  const proc = spawnSync('bun', [CLI, 'init', '--check'], { cwd: root, encoding: 'utf8' });
  ctx.fixtures['空目录init结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.given('一个仅有 config 而无托管块的临时工作区', (ctx) => {
  const root = setupDriftWorkspace({ 'llmanspec/config.yaml': DRIFT_CFG });
  ctx.fixtures['漂移工作区'] = { root };
});

bdd.when('运行触发配置加载的 change new --from 派生', (ctx) => {
  const { root } = ctx.fixtures['漂移工作区'] as { root: string };
  ctx.fixtures['漂移结果'] = runDriftNoteProbe(root);
});

bdd.when('在子根运行触发配置加载的 change new --from 派生', (ctx) => {
  const { root } = ctx.fixtures['漂移工作区'] as { root: string };
  ctx.fixtures['漂移结果'] = runDriftNoteProbe(root);
});

bdd.thenStep('stderr 含 NOTE 与 init --check 指引', (ctx) => {
  const r = ctx.fixtures['漂移结果'] as RunResult;
  if (r.code !== 0) throw new Error(`change new failed: ${r.out}`);
  if (!r.out.includes('[NOTE]')) throw new Error(`missing NOTE:\n${r.out}`);
  if (!r.out.includes('llman-sdd init --check')) throw new Error(`missing check hint:\n${r.out}`);
});

bdd.thenStep('stderr 含 WARNING 与 init --update 指引', (ctx) => {
  const r = ctx.fixtures['漂移结果'] as RunResult;
  if (r.code !== 0) throw new Error(`change new failed: ${r.out}`);
  if (!r.out.includes('[WARNING]')) throw new Error(`missing WARNING:\n${r.out}`);
  if (!r.out.includes('llman-sdd init --update')) throw new Error(`missing update hint:\n${r.out}`);
});

bdd.thenStep('stderr 含 WARNING 与升级 CLI 指引', (ctx) => {
  const r = ctx.fixtures['漂移结果'] as RunResult;
  if (r.code !== 0) throw new Error(`change new failed: ${r.out}`);
  if (!r.out.includes('[WARNING]')) throw new Error(`missing WARNING:\n${r.out}`);
  if (!r.out.includes('Upgrade the CLI')) throw new Error(`missing upgrade hint:\n${r.out}`);
});

bdd.thenStep('stderr 不含 WARNING', (ctx) => {
  const r = ctx.fixtures['漂移结果'] as RunResult;
  if (r.code !== 0) throw new Error(`change new failed: ${r.out}`);
  if (r.out.includes('[WARNING]')) throw new Error(`unexpected WARNING:\n${r.out}`);
});

bdd.thenStep('stderr 不含 NOTE', (ctx) => {
  const r = ctx.fixtures['漂移结果'] as RunResult;
  if (r.code !== 0) throw new Error(`change new failed: ${r.out}`);
  if (r.out.includes('[NOTE]')) throw new Error(`unexpected NOTE:\n${r.out}`);
});

bdd.given('一个子根含 r5 规则的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedSubRoot(repo);
  writeFileSync(
    join(subRootOf(repo), 'llmanspec', 'specs', 'tuicap.feature'),
    '# language: zh-CN\n# capability: tuicap\n# purpose: p\n# scope: tests/\n\n功能: tuicap\n\n  @req:r5\n  规则: 子规则\n    系统 MUST y\n',
  );
  ctx.fixtures['双根仓库'] = { repo };
});

bdd.when('运行 spec next-req-id 于子根', (ctx) => {
  const { repo } = ctx.fixtures['双根仓库'] as { repo: TempRepo };
  const { LLMAN_SDD_HARNESS_ACTIVE: _guard, ...env } = process.env;
  const proc = spawnSync('bun', [CLI, 'spec', 'next-req-id'], {
    cwd: subRootOf(repo),
    encoding: 'utf8',
    env,
  });
  ctx.fixtures['子根取号'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies RunResult;
});

bdd.thenStep('输出 r6 而非根部空缺号', (ctx) => {
  const r = ctx.fixtures['子根取号'] as RunResult;
  if (r.code !== 0) throw new Error(`next-req-id failed: ${r.out}`);
  if (!r.out.includes('r6')) throw new Error(`expected sub-root r6, got:\n${r.out}`);
});

bdd.given('一个只有 changes 目录而无有效实例判据的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  rmSync(join(repo.root, 'llmanspec', 'config.yaml'), { force: true });
  rmSync(join(repo.root, 'llmanspec', 'specs'), { recursive: true, force: true });
  mkdirSync(join(repo.root, 'llmanspec', 'changes', 'only'), { recursive: true });
  writeFileSync(
    join(repo.root, 'llmanspec', 'changes', 'only', 'proposal.md'),
    '---\ndepends_on: []\ntitle: 单根遗留条目\n---\n\n## Why\nx\n\n## What Changes\n- y\n',
  );
  if (
    existsSync(join(repo.root, 'llmanspec', 'config.yaml')) ||
    existsSync(join(repo.root, 'llmanspec', 'specs'))
  ) {
    throw new Error('fixture 仍构成有效实例根');
  }
  ctx.fixtures['无实例含changes仓库'] = { repo };
});

bdd.when('在该仓库运行 show 该 change 并在同一目录以 --directory 显式限定', (ctx) => {
  const { repo } = ctx.fixtures['无实例含changes仓库'] as { repo: TempRepo };
  const picked = (args: string[]) => {
    const r = runCli(args, repo.root, process.env);
    return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  ctx.fixtures['无实例show结果'] = {
    plain: picked(['show', 'only', '--output', 'human']),
    scoped: picked(['show', 'only', '--directory', repo.root]),
    listed: picked(['list']),
  };
});

bdd.thenStep('缺省形态读出该 change 而显式 --directory 形态与 list 都报域错误', (ctx) => {
  const r = ctx.fixtures['无实例show结果'] as {
    plain: RunResult;
    scoped: RunResult;
    listed: RunResult;
  };
  if (r.plain.code !== 0) throw new Error(`缺省 show 未保持单根行为:\n${r.plain.out}`);
  if (!r.plain.out.includes('单根遗留条目')) {
    throw new Error(`缺省 show 未读出该 change:\n${r.plain.out}`);
  }
  for (const [name, ran] of [
    ['show --directory', r.scoped],
    ['list', r.listed],
  ] as const) {
    if (ran.code !== 1) throw new Error(`${name} 未按域错误退出(${ran.code}):\n${ran.out}`);
    if (!ran.out.includes('no llmanspec root at or above')) {
      throw new Error(`${name} 未报域错误:\n${ran.out}`);
    }
    if (ran.out.includes('ENOENT')) throw new Error(`${name} 泄漏了底层错误:\n${ran.out}`);
  }
});
