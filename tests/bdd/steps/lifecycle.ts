import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bdd } from '../runner.ts';
import { CLI, type CliResult, type TempRepo, makeTempRepo, seedChange, runCli } from './shared.ts';

bdd.given('一个已提交的临时 git 仓库含 change "{id}" 的 proposal', (ctx, id) => {
  const repo = makeTempRepo();
  seedChange(repo, id, {
    proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
    commit: 'draft',
  });
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.when('对其运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['start结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
  } satisfies CliResult;
  ctx.fixtures['attach结果'] = { code: result.code, stdout: result.stdout };
  ctx.fixtures['attachcli结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('分支 {branch} 被创建且被检出', (ctx, branch) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const current = repo.run('git', ['branch', '--show-current']).stdout.trim();
  if (current !== branch) throw new Error(`expected branch ${branch}, got ${current}`);
});

bdd.thenStep('frontmatter 含 branch 与 base_branch', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes('branch: sdd/') || !proposal.includes('base_branch: main')) {
    throw new Error(`binding keys missing in proposal:\n${proposal}`);
  }
});

bdd.given('一个已完成 start 并在特性分支有新提交的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-add-feature';
  seedChange(repo, id, {
    proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
    commit: 'draft',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'demo.feature'),
    '# language: zh-CN\n# capability: demo\n# purpose: p\n# scope: llmanspec/\n\n功能: demo\n\n  @req:r9\n  规则: r9\n    系统 MUST x\n',
  );
  writeFileSync(join(repo.root, 'feature.txt'), 'hello\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat: hello']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.when('对其运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.thenStep('目标分支获得单条 archive(sdd) 提交', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const subjects = repo.run('git', ['log', '--format=%s', 'main']).stdout.trim().split('\n');
  if (!(subjects[0] ?? '').startsWith(`archive(sdd): ${id}`)) {
    throw new Error(`expected archive close-out commit, got: ${subjects.join(' | ')}`);
  }
});

bdd.thenStep('change 目录已自 changes 删除且无 archive 子目录', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (existsSync(join(repo.root, 'llmanspec', 'changes', id))) {
    throw new Error(`change dir ${id} was not removed on archive`);
  }
  if (existsSync(join(repo.root, 'llmanspec', 'changes', 'archive'))) {
    throw new Error('archive subdir must not be created on close-out');
  }
});

bdd.given('一个含活跃下游依赖的已 start 临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'base-change';
  seedChange(repo, id, {
    proposal: '---\ndepends_on: []\ntitle: 基础能力\n---\n\n## Why\nx\n',
    commit: 'draft base',
  });
  seedChange(repo, 'downstream-change', {
    proposal: `---\ndepends_on: [${id}]\ntitle: 下游依赖\n---\n\n## Why\ny\n`,
    commit: 'draft downstream',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'base.feature'),
    '# language: zh-CN\n# purpose: p\n\n功能: base\n\n  @req:r99\n  规则: r99\n    系统 MUST x\n',
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat base']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.when('对前置 change 运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.thenStep('目标分支获得含结构化 trailer 的 archive(sdd) 提交', (ctx) => {
  const r = ctx.fixtures['finalize结果'] as CliResult;
  if (r.exitCode !== 0) throw new Error(`archive failed: ${r.stdout}${r.stderr ?? ''}`);
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const body = repo.run('git', ['log', '-1', '--format=%B', 'main']).stdout;
  for (const marker of [
    `archive(sdd): ${id}`,
    `Change-Id: ${id}`,
    'Specs: base',
    'Reqs: @req:r99',
    'Unblocked: downstream-change',
  ]) {
    if (!body.includes(marker)) throw new Error(`missing trailer "${marker}" in:\n${body}`);
  }
});

bdd.thenStep('下游活跃 change 的 depends_on 已自动剪除前置 id', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const text = readFileSync(
    join(repo.root, 'llmanspec', 'changes', 'downstream-change', 'proposal.md'),
    'utf8',
  );
  if (!text.includes('depends_on: []')) {
    throw new Error(`downstream depends_on was not pruned:\n${text}`);
  }
});

bdd.given('一个已 start 且任务全勾的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-arch';
  seedChange(repo, id, { files: { 'tasks.md': '# Tasks\n- [x] done\n' }, commit: 'draft' });
  repo.run('bun', [CLI, 'change', 'start', id]);
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'demo.feature'),
    '# language: zh-CN\n# capability: demo\n# purpose: p\n# scope: llmanspec/\n\n功能: demo\n\n  @req:r9\n  规则: r9\n    系统 MUST x\n',
  );
  writeFileSync(join(repo.root, 'feature.txt'), 'hello\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.when('运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['archive结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('目标分支获得 archive(sdd) 提交且 change 目录已删除', (ctx) => {
  const r = ctx.fixtures['archive结果'] as { code: number; stdout: string; stderr?: string };
  if (r.code !== 0) throw new Error(`archive failed: ${r.stdout}${r.stderr ?? ''}`);
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const log = repo.run('git', ['log', '--oneline', '-1']).stdout;
  if (!log.includes(`archive(sdd): ${id}`)) throw new Error(`close-out commit missing: ${log}`);
  if (existsSync(join(repo.root, 'llmanspec', 'changes', id))) {
    throw new Error('change dir not deleted on archive');
  }
  if (existsSync(join(repo.root, 'llmanspec', 'changes', 'archive'))) {
    throw new Error('archive subdir should not exist');
  }
});

bdd.given('一个带未勾任务的已绑定 change 仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-gate';
  seedChange(repo, id, {
    files: { 'tasks.md': '# Tasks\n- [ ] pending-one\n- [x] ok\n' },
    commit: 'draft',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.thenStep('报错列出未勾任务且不产生归档', (ctx) => {
  const r = ctx.fixtures['archive结果'] as { code: number; stdout: string; stderr?: string };
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  if (r.code === 0) throw new Error(`archive should be blocked: ${r.stdout}`);
  if (!`${r.stdout}${r.stderr ?? ''}`.includes('pending-one')) {
    throw new Error(`pending item not listed: ${r.stdout}${r.stderr ?? ''}`);
  }
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', 'demo-gate'))) {
    throw new Error('change dir removed despite task gate');
  }
});

bdd.when('运行 change archive 并附加遗留兼容旗标', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const legacy = ['--skip-', 'specs'].join('');
  const result = repo.run('bun', [CLI, 'change', 'archive', id, legacy]);
  ctx.fixtures['archive结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('报 unknown option 且归档未产生', (ctx) => {
  const r = ctx.fixtures['archive结果'] as { code: number; stdout: string; stderr?: string };
  if (r.code === 0 || !`${r.stderr ?? ''}`.toLowerCase().includes('unknown option')) {
    throw new Error(`expected unknown option, got code=${r.code} stderr=${r.stderr}`);
  }
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', 'demo-arch'))) {
    throw new Error('archive ran despite unknown legacy flag');
  }
});

bdd.thenStep('特性分支上的变更内容出现在目标分支', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  if (!existsSync(join(repo.root, 'feature.txt'))) {
    throw new Error('feature.txt did not land on target branch');
  }
});

interface AttachResult {
  code: number;
  stdout: string;
}

bdd.when('在默认分支上对其运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['attach结果'] = { code: result.code, stdout: result.stdout } satisfies AttachResult;
  ctx.fixtures['attach输出'] = `${result.stdout}${result.stderr}`;
});

bdd.thenStep('默认分支上 start 创建 sdd 分支', (ctx) => {
  const result = ctx.fixtures['attach结果'] as AttachResult;
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (result.code !== 0) throw new Error(`start on the default branch failed: ${result.stdout}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes(`branch: sdd/${id}`)) {
    throw new Error(`expected a new sdd branch binding:\n${proposal}`);
  }
});

bdd.thenStep('attach 绑定写入当前分支', (ctx) => {
  const result = ctx.fixtures['attach结果'] as AttachResult;
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (result.code !== 0) throw new Error(`attach failed on feature branch: ${result.stdout}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes('branch: feat/attach')) {
    throw new Error(`binding for feat/attach missing:\n${proposal}`);
  }
});

interface NextIdResult {
  maxNumber: number | null;
  nextNumber: number;
}

bdd.given('一个含 c10-active 与嵌套 c2620 目录的 llmanspec 树', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-nextid-'));
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  const mk = (rel: string): void => {
    mkdirSync(join(root, 'llmanspec', rel), { recursive: true });
    writeFileSync(join(root, 'llmanspec', rel, 'proposal.md'), '---\ndepends_on: []\n---\nx\n');
  };
  mk('changes/c10-active');
  mkdirSync(join(root, 'llmanspec', 'delayed-changes', 'c2620-tool-x'), { recursive: true });
  ctx.fixtures['nextid工作区'] = { root };
});

bdd.given('一个含符号链接目录与真实编号目录的 llmanspec 树', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-nextid-link-'));
  const mk = (rel: string): void => {
    mkdirSync(join(root, 'llmanspec', rel), { recursive: true });
    writeFileSync(join(root, 'llmanspec', rel, 'proposal.md'), '---\ndepends_on: []\n---\nx\n');
  };
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  mk('changes/c30-real');
  mkdirSync(join(root, 'external-target', 'sub', 'c70-inner'), { recursive: true });
  symlinkSync(join(root, 'external-target'), join(root, 'llmanspec', 'changes', 'c50-link'), 'dir');
  ctx.fixtures['nextid工作区'] = { root };
});

bdd.when('运行 change next-id --json', (ctx) => {
  const { root } = ctx.fixtures['nextid工作区'] as { root: string };
  const proc = runCli(['change', 'next-id', '--json'], root);
  const parsed = JSON.parse(proc.stdout ?? '{}') as NextIdResult;
  ctx.fixtures['nextid结果'] = parsed;
});

bdd.thenStep('maxNumber 为 {n:d} 且 nextNumber 为 {m:d}', (ctx, maxN: string, nextN: string) => {
  const r = ctx.fixtures['nextid结果'] as NextIdResult;
  if (r.maxNumber !== Number(maxN) || r.nextNumber !== Number(nextN)) {
    throw new Error(`expected max=${maxN} next=${nextN}, got ${JSON.stringify(r)}`);
  }
});

bdd.given('一个已初始化的临时 llmanspec 工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-dryrun-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  ctx.fixtures['dryrun工作区'] = { root };
});

bdd.when('运行 change new --from "{text}" --dry-run', (ctx, text: string) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const proc = runCli(['change', 'new', '--from', text, '--dry-run'], root);
  ctx.fixtures['dryrun结果'] = {
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
    code: proc.status ?? 1,
  };
});

bdd.thenStep('输出派生 id 且不创建 changes 目录', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const { out, code } = ctx.fixtures['dryrun结果'] as { out: string; code: number };
  if (code !== 0) throw new Error(`dry-run exited non-zero: ${out}`);
  if (out.trim() !== 'port-the-importer') {
    throw new Error(`expected bare derived id, got: ${out}`);
  }
  if (existsSync(join(root, 'llmanspec', 'changes'))) {
    throw new Error('dry-run created the changes directory');
  }
});

bdd.given('一个已 attach 的 feature 分支仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-bind';
  seedChange(repo, id, { commit: 'draft' });
  repo.run('git', ['switch', '-qc', 'feat/bind']);
  repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.when('无 force 再次运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['attach重绑'] = { code: result.code, stdout: result.stdout, stderr: result.stderr };
});

bdd.thenStep('报错提示已绑定', (ctx) => {
  const r = ctx.fixtures['attach重绑'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`rebind should fail without --force: ${r.stdout}`);
  if (!`${r.stdout}${r.stderr}`.includes('already attached')) {
    throw new Error(`unexpected error: ${r.stdout}${r.stderr}`);
  }
});

bdd.when('带 --force --base main 运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'bind']);
  const result = repo.run('bun', [CLI, 'change', 'start', id, '--force', '--base', 'main']);
  ctx.fixtures['attach重绑'] = { code: result.code, stdout: result.stdout, stderr: result.stderr };
});

bdd.thenStep('重绑成功且 base_branch 记录为 main', (ctx) => {
  const r = ctx.fixtures['attach重绑'] as { code: number; stdout: string };
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (r.code !== 0) throw new Error(`forced rebind failed: ${r.stdout}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes('base_branch: main')) throw new Error(`base_branch missing:\n${proposal}`);
});

bdd.when('运行 change archive --no-commit', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id, '--no-commit']);
  ctx.fixtures['finalize结果'] = { code: result.code, stdout: result.stdout };
});

bdd.thenStep('目录删盘完成且工作区留有未提交改动', (ctx) => {
  const r = ctx.fixtures['finalize结果'] as { code: number; stdout: string };
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (r.code !== 0) throw new Error(`no-commit archive failed: ${r.stdout}`);
  if (existsSync(join(repo.root, 'llmanspec', 'changes', id))) {
    throw new Error('change dir was not deleted after --no-commit');
  }
  const status = repo.run('git', ['status', '--porcelain']).stdout;
  if (status === '') throw new Error('expected uncommitted close-out changes after --no-commit');
});

bdd.when('运行 change diff --json', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'diff', id, '--json']);
  ctx.fixtures['diffjson结果'] = { code: result.code, stdout: result.stdout };
});

bdd.thenStep('commitCount 为 {n:d} 且 change 与 branch 字段正确', (ctx, count: string) => {
  const r = ctx.fixtures['diffjson结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`diff --json failed: ${r.stdout}`);
  const parsed = JSON.parse(r.stdout) as { change: string; branch: string; commitCount: number };
  if (parsed.commitCount !== Number(count)) throw new Error(`commitCount ${parsed.commitCount}`);
  if (!parsed.branch.startsWith('sdd/')) throw new Error(`branch field wrong: ${parsed.branch}`);
});

bdd.when('在默认分支追加 2 个提交后运行 change diff --json', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const featureBranch = repo.run('git', ['branch', '--show-current']).stdout.trim();
  repo.run('git', ['switch', 'main']);
  for (const i of [1, 2]) {
    writeFileSync(join(repo.root, `main-${i}.txt`), `advance ${i}\n`);
    repo.run('git', ['add', '-A']);
    repo.run('git', [
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      'commit',
      '-qm',
      `main advance ${i}`,
    ]);
  }
  repo.run('git', ['switch', featureBranch]);
  const result = repo.run('bun', [CLI, 'change', 'diff', id, '--json']);
  ctx.fixtures['diffjson结果'] = { code: result.code, stdout: result.stdout };
});

bdd.when('把 frontmatter base_sha 改写为默认分支最新提交后运行 change diff --json', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const mainHead = repo.run('git', ['rev-parse', 'main']).stdout.trim();
  const proposalPathOf = join(repo.root, 'llmanspec', 'changes', id, 'proposal.md');
  const text = readFileSync(proposalPathOf, 'utf8');
  writeFileSync(proposalPathOf, text.replace(/^base_sha: .*$/mu, `base_sha: ${mainHead}`));
  const result = repo.run('bun', [CLI, 'change', 'diff', id, '--json']);
  ctx.fixtures['diffjson结果'] = { code: result.code, stdout: result.stdout };
  ctx.fixtures['mainhead'] = mainHead;
});

bdd.thenStep('commitCount 为 1 且 base 字段回显改写后的 base_sha', (ctx) => {
  const r = ctx.fixtures['diffjson结果'] as { code: number; stdout: string };
  const mainHead = ctx.fixtures['mainhead'] as string;
  if (r.code !== 0) throw new Error(`diff --json failed: ${r.stdout}`);
  const parsed = JSON.parse(r.stdout) as { base: string; commitCount: number };
  if (parsed.commitCount !== 1) {
    throw new Error(
      `commitCount must stay 1 despite base_sha tampering, got ${parsed.commitCount}`,
    );
  }
  if (parsed.base !== mainHead) {
    throw new Error(`base must echo the tampered base_sha ${mainHead}, got ${parsed.base}`);
  }
});

bdd.when('运行 change diff --export-patch out/change.patch', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'diff', id, '--export-patch', 'out/change.patch']);
  ctx.fixtures['diffpatch结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('out/change.patch 含特性提交的 diff 且 stdout 不含 diff 正文', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['diffpatch结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`diff --export-patch failed: ${r.stdout}${r.stderr}`);
  const patch = readFileSync(join(repo.root, 'out', 'change.patch'), 'utf8');
  if (!patch.includes('feature.txt') || !/^diff --git /mu.test(patch)) {
    throw new Error(`patch file lacks the feature commit diff:\n${patch}`);
  }
  if (r.stdout.includes('diff --git') || r.stdout.includes('+++')) {
    throw new Error(`stdout must not carry the diff body:\n${r.stdout}`);
  }
});

interface LayoutRepoFixture {
  repo: TempRepo;
  id: string;
}

const LAYOUT_BRANCH: Record<string, string> = {
  'main+master': 'main',
  'main+master-pref': 'master',
  'master-only': 'master',
  'origin-head': 'devel',
  'origin-branch': 'zside',
  none: 'trunk',
};

function makeLayoutRepo(layout: string): TempRepo {
  const branch = LAYOUT_BRANCH[layout];
  if (branch === undefined) throw new Error(`unknown layout: ${layout}`);
  const repo = makeTempRepo({ branch, prefix: 'llman-baselayout-' });
  seedChange(repo, 'demo-base', { commit: 'seed' });
  const git = (args: string[]): void => void repo.run('git', args);
  if (layout === 'main+master') git(['branch', 'master']);
  if (layout === 'main+master-pref') {
    git(['branch', 'main']);
    git(['config', 'init.defaultBranch', 'master']);
  }
  if (layout === 'origin-head') {
    git(['update-ref', 'refs/remotes/origin/devel', 'HEAD']);
    git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/devel']);
  }
  if (layout === 'origin-branch') {
    git(['update-ref', 'refs/remotes/origin/zside', 'HEAD']);
  }
  return repo;
}

bdd.given('一个默认分支布局为 {layout} 的临时仓库', (ctx, layout) => {
  ctx.fixtures['布局仓库'] = { repo: makeLayoutRepo(layout), id: 'demo-base' };
});

bdd.when('运行 change start', (ctx) => {
  const { repo, id } = ctx.fixtures['布局仓库'] as LayoutRepoFixture;
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['start结果'] = {
    code: result.code,
    stdout: `${result.stdout}${result.stderr}`,
  };
});

bdd.thenStep('base_branch 记录为 {branch}', (ctx, branch) => {
  const { repo, id } = ctx.fixtures['布局仓库'] as LayoutRepoFixture;
  const r = ctx.fixtures['start结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`change start failed (expected base ${branch}): ${r.stdout}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes(`base_branch: ${branch}`)) {
    throw new Error(`expected base_branch: ${branch} in:\n${proposal}`);
  }
});

bdd.thenStep('报错提示缺少默认分支', (ctx) => {
  const r = ctx.fixtures['start结果'] as { code: number; stdout: string };
  if (r.code === 0) {
    throw new Error(`change start should fail without any default branch: ${r.stdout}`);
  }
  if (!r.stdout.includes('no local main/master or origin')) {
    throw new Error(`default-branch-missing message missing: ${r.stdout}`);
  }
});

interface StartCliResult {
  code: number;
  stdout: string;
  stderr: string;
}

bdd.given(
  '一个已提交的临时 git 仓库切到 {branch} 分支且含 change "{id}" 的 proposal',
  (ctx, branch: string, id: string) => {
    const repo = makeTempRepo();
    seedChange(repo, id, {
      proposal: '---\ndepends_on: []\n---\n\n## Why\nTODO\n',
      commit: 'draft',
    });
    repo.run('git', ['switch', '-qc', branch]);
    ctx.fixtures['仓库'] = { root: repo.root, repo };
    ctx.fixtures['change'] = { id };
  },
);

bdd.when('对其运行 change start --worktree', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'start', id, '--worktree']);
  ctx.fixtures['startcli结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies StartCliResult;
});

bdd.when('对其运行 change start --base {branch}', (ctx, base) => {
  const gate = ctx.fixtures['分支门仓库'] as { repo: TempRepo; id: string } | undefined;
  const repo = gate?.repo ?? (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = gate?.id ?? (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'start', id, '--base', base]);
  ctx.fixtures['startcli结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies StartCliResult;
  ctx.fixtures['分支门结果'] = result;
});

bdd.thenStep('当前分支保持 {branch}', (ctx, branch: string) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['startcli结果'] as StartCliResult;
  if (r.code !== 0) throw new Error(`change start failed: ${r.stdout}${r.stderr}`);
  const current = repo.run('git', ['branch', '--show-current']).stdout.trim();
  if (current !== branch) throw new Error(`expected checkout to stay on ${branch}, got ${current}`);
});

bdd.thenStep('当前检出保持 {branch}', (ctx, branch: string) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['startcli结果'] as StartCliResult;
  if (r.code !== 0) throw new Error(`change start failed: ${r.stdout}${r.stderr}`);
  const current = repo.run('git', ['branch', '--show-current']).stdout.trim();
  if (current !== branch) throw new Error(`expected checkout to stay on ${branch}, got ${current}`);
});

bdd.thenStep('worktree 目录存在且检出 {branch}', (ctx, branch: string) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['startcli结果'] as StartCliResult;
  const basename = repo.root.slice(repo.root.lastIndexOf('/') + 1);
  const parent = repo.root.slice(0, repo.root.lastIndexOf('/'));
  const wtPath = join(parent, `${basename}-${branch.replaceAll('/', '-')}`);
  if (!r.stdout.includes(wtPath)) {
    throw new Error(`worktree path ${wtPath} missing in output: ${r.stdout}`);
  }
  const inWt = spawnSync('git', ['-C', wtPath, 'branch', '--show-current'], {
    encoding: 'utf8',
  });
  const checked = (inWt.stdout ?? '').trim();
  if (checked !== branch) {
    throw new Error(`worktree ${wtPath} should hold ${branch}, got ${checked}`);
  }
});

bdd.thenStep('frontmatter base_branch 记录 {branch}', (ctx, branch: string) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const r = ctx.fixtures['startcli结果'] as StartCliResult;
  if (r.code !== 0) throw new Error(`change start failed: ${r.stdout}${r.stderr}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes(`base_branch: ${branch}`)) {
    throw new Error(`expected base_branch: ${branch} in:\n${proposal}`);
  }
});

const worktreePathFor = (repo: TempRepo, branch: string): string => {
  const basename = repo.root.slice(repo.root.lastIndexOf('/') + 1);
  const parent = repo.root.slice(0, repo.root.lastIndexOf('/'));
  return join(parent, `${basename}-${branch.replaceAll('/', '-')}`);
};

bdd.thenStep(
  'worktree 内 frontmatter 含 branch {branch} 且 base_branch 记录 {base}',
  (ctx, branch: string, base: string) => {
    const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
    const id = (ctx.fixtures['change'] as { id: string }).id;
    const r = ctx.fixtures['startcli结果'] as StartCliResult;
    if (r.code !== 0) throw new Error(`change start failed: ${r.stdout}${r.stderr}`);
    const proposal = readFileSync(
      join(worktreePathFor(repo, branch), 'llmanspec', 'changes', id, 'proposal.md'),
      'utf8',
    );
    if (!proposal.includes(`branch: ${branch}`)) {
      throw new Error(`worktree proposal must carry branch ${branch}:\n${proposal}`);
    }
    if (!proposal.includes(`base_branch: ${base}`)) {
      throw new Error(`worktree proposal must record base_branch ${base}:\n${proposal}`);
    }
  },
);

bdd.thenStep('发起检出工作树干净且 proposal 未变', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const r = ctx.fixtures['startcli结果'] as StartCliResult;
  if (r.code !== 0) throw new Error(`change start failed: ${r.stdout}${r.stderr}`);
  const status = repo.run('git', ['status', '--porcelain']).stdout;
  if (status !== '') throw new Error(`initiating checkout must stay clean:\n${status}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (
    proposal.includes('branch:') ||
    proposal.includes('base_branch:') ||
    proposal.includes('base_sha:')
  ) {
    throw new Error(`initiating proposal must stay byte-identical (no binding keys):\n${proposal}`);
  }
});

bdd.when('预先创建其 worktree 目标目录后运行 change start --worktree', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const wtPath = worktreePathFor(repo, `sdd/${id}`);
  mkdirSync(wtPath, { recursive: true });
  ctx.fixtures['worktree前条目数'] = repo
    .run('git', ['worktree', 'list'])
    .stdout.trim()
    .split('\n').length;
  const result = repo.run('bun', [CLI, 'change', 'start', id, '--worktree']);
  ctx.fixtures['startcli结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies StartCliResult;
});

bdd.thenStep('报错含 "{text}" 且未创建分支 {branch}', (ctx, text: string, branch: string) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['startcli结果'] as StartCliResult;
  if (r.code === 0) throw new Error(`change start should have failed: ${r.stdout}${r.stderr}`);
  if (!`${r.stdout}${r.stderr}`.includes(text)) {
    throw new Error(`error must contain "${text}": ${r.stdout}${r.stderr}`);
  }
  const refExists =
    repo.run('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).code === 0;
  if (refExists) throw new Error(`branch ${branch} must not be created on gate failure`);
});

bdd.thenStep('git worktree 条目数不变', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const before = ctx.fixtures['worktree前条目数'] as number;
  const after = repo.run('git', ['worktree', 'list']).stdout.trim().split('\n').length;
  if (before !== after) throw new Error(`worktree entry count changed: ${before} → ${after}`);
});

bdd.given('一个已提交的临时 git 仓库切到非默认分支且含已提交 change 的 proposal', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'demo-feat', {
    proposal: '---\ndepends_on: []\n---\n\n## Why\nTODO\n',
    commit: 'draft',
  });
  repo.run('git', ['switch', '-qc', 'topic/one']);
  ctx.fixtures['分支门仓库'] = { repo, id: 'demo-feat' };
});

bdd.when('在非默认分支对其运行 change start', (ctx) => {
  const { repo, id } = ctx.fixtures['分支门仓库'] as { repo: TempRepo; id: string };
  ctx.fixtures['分支门结果'] = repo.run('bun', [CLI, 'change', 'start', id]);
});

bdd.thenStep('绑定写入当前分支且未创建 sdd 分支', (ctx) => {
  const { repo, id } = ctx.fixtures['分支门仓库'] as { repo: TempRepo; id: string };
  const r = ctx.fixtures['分支门结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`start should bind the current branch: ${r.stdout}${r.stderr}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes('branch: topic/one')) {
    throw new Error(`expected the current branch to be bound:\n${proposal}`);
  }
  const refExists =
    repo.run('git', ['show-ref', '--verify', '--quiet', 'refs/heads/sdd/demo-feat']).code === 0;
  if (refExists)
    throw new Error('sdd/demo-feat must not be created when binding the current branch');
});

bdd.given('一个已切到特性分支且已提交 change 的临时仓库(无绑定)', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'demo-attach-base', {
    proposal: '---\ndepends_on: []\n---\n\n## Why\nTODO\n',
    commit: 'draft',
  });
  repo.run('git', ['switch', '-qc', 'topic/base']);
  ctx.fixtures['分支门仓库'] = { repo, id: 'demo-attach-base', defaultBranch: 'main' };
});

bdd.when('对其运行 change start --base {branch}', (ctx, base: string) => {
  const { repo, id } = ctx.fixtures['分支门仓库'] as { repo: TempRepo; id: string };
  ctx.fixtures['分支门结果'] = repo.run('bun', [CLI, 'change', 'start', id, '--base', base]);
});

bdd.thenStep('attach 报错含 "{text}" 且不写绑定', (ctx, text: string) => {
  const { repo, id } = ctx.fixtures['分支门仓库'] as { repo: TempRepo; id: string };
  const r = ctx.fixtures['分支门结果'] as { code: number; stdout: string; stderr: string };
  const out = `${r.stdout}${r.stderr}`;
  if (r.code === 0 || !out.includes(text)) {
    throw new Error(`expected error containing "${text}": ${out}`);
  }
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (proposal.includes('branch: ')) {
    throw new Error('binding must not be written on attach gate failure');
  }
});

interface HoldFixture {
  repo: TempRepo;
  holderPath: string;
  id: string;
}

function makeHeldTargetRepo(dirtyHolder: boolean): HoldFixture {
  const repo = makeTempRepo();
  const id = 'demo-hold';
  seedChange(repo, id, {
    proposal: '---\ndepends_on: []\n---\n\n## Why\nTODO\n',
    commit: 'draft',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  const holderPath = `${repo.root}-holder`;
  repo.run('git', ['worktree', 'add', holderPath, 'main']);
  if (dirtyHolder) writeFileSync(join(holderPath, 'uncommitted.txt'), 'dirty\n');
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'hold.feature'),
    '# language: zh-CN\n# capability: hold\n# purpose: p\n# scope: llmanspec/\n\n功能: hold\n\n  @req:r7\n  规则: r7\n    系统 MUST x\n',
  );
  writeFileSync(join(repo.root, 'feature.txt'), 'hello\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat: hello']);
  return { repo, holderPath, id };
}

bdd.given('一个目标分支被其他干净 worktree 持有且已完成 start 并有特性提交的临时仓库', (ctx) => {
  const fx = makeHeldTargetRepo(false);
  ctx.fixtures['持有仓库'] = fx;
  ctx.fixtures['仓库'] = { root: fx.repo.root, repo: fx.repo };
  ctx.fixtures['change'] = { id: fx.id };
});

bdd.given('一个目标分支被其他脏 worktree 持有且已完成 start 并有特性提交的临时仓库', (ctx) => {
  const fx = makeHeldTargetRepo(true);
  ctx.fixtures['持有仓库'] = fx;
  ctx.fixtures['仓库'] = { root: fx.repo.root, repo: fx.repo };
  ctx.fixtures['change'] = { id: fx.id };
});

bdd.thenStep('目标分支获得 archive 提交', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['finalize结果'] as { exitCode: number; stdout: string; stderr?: string };
  if (r.exitCode !== 0) throw new Error(`finalize failed: ${r.stdout}${r.stderr ?? ''}`);
  const subject = repo.run('git', ['log', '--format=%s', '-1', 'main']).stdout.trim();
  if (!subject.startsWith('archive(sdd):')) {
    throw new Error(`expected archive(sdd) close-out commit on main, got: ${subject}`);
  }
});

bdd.thenStep('输出含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['finalize结果'] as { stdout: string };
  if (!r.stdout.includes(text)) {
    throw new Error(`expected "${text}" in finalize output: ${r.stdout}`);
  }
});

bdd.thenStep('持有 worktree 内完成删盘收口与内容合并', (ctx) => {
  const fx = ctx.fixtures['持有仓库'] as HoldFixture;
  if (existsSync(join(fx.holderPath, 'llmanspec', 'changes', fx.id))) {
    throw new Error(`changes/${fx.id} should have been removed in the holder worktree`);
  }
  if (existsSync(join(fx.holderPath, 'llmanspec', 'changes', 'archive'))) {
    throw new Error(`archive dir must not be created in holder worktree ${fx.holderPath}`);
  }
  if (!existsSync(join(fx.holderPath, 'feature.txt'))) {
    throw new Error(`feature content did not land in holder worktree ${fx.holderPath}`);
  }
});

bdd.thenStep('报错含持有 worktree 路径且目标分支无新提交', (ctx) => {
  const fx = ctx.fixtures['持有仓库'] as HoldFixture;
  const r = ctx.fixtures['finalize结果'] as { exitCode: number; stdout: string; stderr?: string };
  if (r.exitCode === 0) {
    throw new Error(`finalize should fail on dirty holder: ${r.stdout}`);
  }
  if (!`${r.stdout}${r.stderr ?? ''}`.includes(fx.holderPath)) {
    throw new Error(
      `error should contain holder path ${fx.holderPath}: ${r.stdout}${r.stderr ?? ''}`,
    );
  }
  const subject = fx.repo.run('git', ['log', '--format=%s', '-1', 'main']).stdout.trim();
  if (subject.startsWith('archive(sdd):')) {
    throw new Error(`zero-write violated: archive commit landed on main: ${subject}`);
  }
  if (!existsSync(join(fx.repo.root, 'llmanspec', 'changes', fx.id))) {
    throw new Error('zero-write violated: change dir was renamed in the current worktree');
  }
});

interface CrossWorktreeNextId {
  code: number;
  payload: { maxNumber: number | null; nextNumber: number; warnings: string[] };
}

const writeNumberedChange = (root: string, name: string): void => {
  const dir = join(root, 'llmanspec', 'changes', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\nx\n');
};

const commitAll = (repo: TempRepo, message: string): void => {
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', message]);
};

bdd.given('一个主检出含 c10 且关联 worktree 含更高编号目录的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeNumberedChange(repo.root, 'c10-active');
  commitAll(repo, 'seed c10');
  const sidePath = `${repo.root}-side`;
  const added = repo.run('git', ['worktree', 'add', '-b', 'feature/side', sidePath]);
  if (added.code !== 0) throw new Error(`worktree add failed: ${added.stderr}`);
  writeNumberedChange(sidePath, 'c2620-tool-x');
  ctx.fixtures['跨worktree'] = { root: repo.root, sidePath };
});

bdd.given('一个主检出与关联 worktree 均含相同编号目录的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeNumberedChange(repo.root, 'c2620-shared');
  commitAll(repo, 'seed c2620');
  const sidePath = `${repo.root}-side`;
  const added = repo.run('git', ['worktree', 'add', '-b', 'feature/side', sidePath]);
  if (added.code !== 0) throw new Error(`worktree add failed: ${added.stderr}`);
  ctx.fixtures['跨worktree'] = { root: repo.root, sidePath };
});

bdd.given('一个关联 worktree 目录已被删除(git worktree list 标注 prunable)的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeNumberedChange(repo.root, 'c10-active');
  commitAll(repo, 'seed c10');
  const sidePath = `${repo.root}-side`;
  const added = repo.run('git', ['worktree', 'add', '-b', 'feature/side', sidePath]);
  if (added.code !== 0) throw new Error(`worktree add failed: ${added.stderr}`);
  rmSync(sidePath, { recursive: true, force: true });
  const list = repo.run('git', ['worktree', 'list', '--porcelain']);
  if (!list.stdout.includes('prunable')) {
    throw new Error(`side worktree not prunable after deletion:\n${list.stdout}`);
  }
  ctx.fixtures['跨worktree'] = { root: repo.root, sidePath };
});

bdd.when('在主检出运行 change next-id --json', (ctx) => {
  const { root } = ctx.fixtures['跨worktree'] as { root: string };
  const proc = runCli(['change', 'next-id', '--json'], root);
  ctx.fixtures['跨worktree结果'] = {
    code: proc.status ?? 1,
    payload: JSON.parse(proc.stdout ?? '{}'),
  } satisfies CrossWorktreeNextId;
});

bdd.thenStep(
  '跨 worktree maxNumber 为 {n:d} 且 nextNumber 为 {m:d}',
  (ctx, maxN: string, nextN: string) => {
    const r = ctx.fixtures['跨worktree结果'] as CrossWorktreeNextId;
    if (r.code !== 0) throw new Error(`next-id exited non-zero: ${JSON.stringify(r.payload)}`);
    if (r.payload.maxNumber !== Number(maxN) || r.payload.nextNumber !== Number(nextN)) {
      throw new Error(`expected max=${maxN} next=${nextN}, got ${JSON.stringify(r.payload)}`);
    }
  },
);

bdd.thenStep('warnings 提示编号 {n:d} 出现在多个 worktree', (ctx, n: string) => {
  const r = ctx.fixtures['跨worktree结果'] as CrossWorktreeNextId;
  const hit = r.payload.warnings.find(
    (w) => w.includes(`number ${n} `) && w.includes('multiple worktrees'),
  );
  if (!hit) {
    throw new Error(
      `expected cross-worktree warning for ${n}, got: ${JSON.stringify(r.payload.warnings)}`,
    );
  }
});

bdd.thenStep('warnings 为空且编号统计与无残留 worktree 时一致', (ctx) => {
  const r = ctx.fixtures['跨worktree结果'] as CrossWorktreeNextId;
  if (r.code !== 0) throw new Error(`next-id exited non-zero: ${JSON.stringify(r.payload)}`);
  if (r.payload.warnings.length > 0) {
    throw new Error(`expected no warnings, got: ${JSON.stringify(r.payload.warnings)}`);
  }
  if (r.payload.maxNumber !== 10 || r.payload.nextNumber !== 11) {
    throw new Error(`expected max=10 next=11, got ${JSON.stringify(r.payload)}`);
  }
});

bdd.thenStep('frontmatter base_sha 等于默认分支与新分支的 merge-base', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const mb = repo.run('git', ['merge-base', 'main', `sdd/${id}`]).stdout.trim();
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  const m = proposal.match(/^base_sha:\s*(\S+)\s*$/mu);
  if (m?.[1] !== mb) {
    throw new Error(`base_sha ${m?.[1]} != merge-base ${mb} in:\n${proposal}`);
  }
});

bdd.when('弄脏工作树后对其运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  writeFileSync(join(repo.root, 'wip.txt'), 'dirty\n');
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['startcli结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies StartCliResult;
});

bdd.thenStep('proposal 内容未变', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (proposal !== '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n') {
    throw new Error(`proposal must stay byte-identical on gate failure:\n${proposal}`);
  }
});

bdd.when('切到另一分支后运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  repo.run('git', ['switch', '-qc', 'unrelated']);
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.thenStep('报错含 "{text}" 且目标分支无新提交', (ctx, text) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const finalize = ctx.fixtures['finalize结果'] as CliResult | undefined;
  const archive = ctx.fixtures['archive结果'] as
    | { code: number; stdout: string; stderr?: string }
    | undefined;
  const r =
    finalize !== undefined
      ? { exitCode: finalize.exitCode, stdout: finalize.stdout, stderr: finalize.stderr }
      : archive !== undefined
        ? { exitCode: archive.code, stdout: archive.stdout, stderr: archive.stderr }
        : undefined;
  if (r === undefined) throw new Error('missing finalize/archive result fixture');
  if (r.exitCode === 0) throw new Error(`expected failure: ${r.stdout}${r.stderr ?? ''}`);
  if (!`${r.stdout}${r.stderr ?? ''}`.includes(text)) {
    throw new Error(`error must contain "${text}": ${r.stdout}${r.stderr ?? ''}`);
  }
  const subjects = repo.run('git', ['log', '--format=%s', 'main']).stdout.trim().split('\n');
  if ((subjects[0] ?? '').startsWith('archive(sdd):')) {
    throw new Error(`zero-write violated: archive commit on main: ${subjects[0]}`);
  }
});

bdd.thenStep('change 目录未被删除', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', id))) {
    throw new Error('change dir was deleted despite the failure path');
  }
});

bdd.given('一个目标分支与特性分支修改同一文件同一行的已 start 临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-conflict';
  seedChange(repo, id, {
    proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
    files: { 'shared.txt': 'base\n' },
    commit: 'draft',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'conflict.feature'),
    '# language: zh-CN\n# capability: conflict\n# purpose: p\n# scope: llmanspec/\n\n功能: conflict\n\n  @req:r9\n  规则: r9\n    系统 MUST x\n',
  );
  writeFileSync(join(repo.root, 'shared.txt'), 'feature\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat side']);
  repo.run('git', ['switch', 'main']);
  writeFileSync(join(repo.root, 'shared.txt'), 'mainline\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'main side']);
  repo.run('git', ['switch', `sdd/${id}`]);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.thenStep('报错且输出含冲突文件与修复 hint', (ctx) => {
  const r = ctx.fixtures['finalize结果'] as CliResult;
  const out = `${r.stdout}${r.stderr ?? ''}`;
  if (r.exitCode === 0) throw new Error(`merge conflict must exit non-zero:\n${out}`);
  if (!out.includes('shared.txt') || !out.includes('[hint] fix:')) {
    throw new Error(`conflict files or fix hint missing:\n${out}`);
  }
});

bdd.thenStep('目标分支无新提交且保持干净且 change 目录未被删除', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const subject = repo.run('git', ['log', '-1', '--format=%s', 'main']).stdout.trim();
  if (subject.startsWith('archive(sdd):')) {
    throw new Error(`target branch must not receive archive commit on conflict: ${subject}`);
  }
  const status = repo.run('git', ['status', '--porcelain']).stdout.trim();
  if (status !== '') throw new Error(`working tree must stay clean after rollback:\n${status}`);
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'))) {
    throw new Error(`changes/${id} must remain intact on conflict`);
  }
});

bdd.when('在 detached HEAD 上对其运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const head = repo.run('git', ['rev-parse', 'HEAD']).stdout.trim();
  repo.run('git', ['checkout', '-q', '--detach', head]);
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['attach结果'] = { code: result.code, stdout: result.stdout } satisfies AttachResult;
  ctx.fixtures['attach输出'] = `${result.stdout}${result.stderr}`;
});

bdd.thenStep('报错含默认分支名 "{branch}" 与建议动作 "{action}"', (ctx, branch, action) => {
  const r = ctx.fixtures['attach结果'] as AttachResult;
  const out = (ctx.fixtures['attach输出'] as string | undefined) ?? r.stdout;
  if (r.code === 0) throw new Error(`attach should fail on default branch: ${out}`);
  if (!out.includes(branch) || !out.includes(action)) {
    throw new Error(`error must name ${branch} and suggest ${action}:\n${out}`);
  }
});

bdd.thenStep('报错含 "{text}" 且不写绑定', (ctx, text) => {
  const r = ctx.fixtures['attach结果'] as AttachResult;
  const out = (ctx.fixtures['attach输出'] as string | undefined) ?? r.stdout;
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  if (r.code === 0) throw new Error(`attach should have failed: ${out}`);
  if (!out.includes(text)) throw new Error(`error must contain "${text}": ${out}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (proposal.includes('branch:')) {
    throw new Error(`binding written despite gate failure:\n${proposal}`);
  }
});

bdd.given(
  '一个含仅 proposal、含 design、含 design 与 tasks、已绑定四种形态 change 的临时仓库',
  (ctx) => {
    const repo = makeTempRepo();
    const mk = (id: string, files: Record<string, string>): void => {
      seedChange(repo, id, {
        proposal: '---\ndepends_on: []\n---\n\n## Why\nx\n',
        files,
      });
    };
    mk('demo-draft', {});
    mk('demo-designed', { 'design.md': '# design\n' });
    mk('demo-planned', { 'design.md': '# design\n', 'tasks.md': '# Tasks\n- [ ] t\n' });
    mk('demo-full', { 'design.md': '# design\n', 'tasks.md': '# Tasks\n- [x] t\n' });
    repo.run('git', ['add', '-A']);
    repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'seed']);
    repo.run('git', ['switch', '-qc', 'feat/stage']);
    repo.run('bun', [CLI, 'change', 'start', 'demo-full']);
    ctx.fixtures['stage仓库'] = { repo };
    ctx.fixtures['stage工作区'] = { root: repo.root };
  },
);

bdd.thenStep('四个 change 的 stage 依次为 draft、designed、planned、full', (ctx) => {
  const { repo } = ctx.fixtures['stage仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [CLI, 'list', '--json']);
  const parsed = JSON.parse(result.stdout) as { changes?: { name: string; stage: string }[] };
  const byName = new Map((parsed.changes ?? []).map((c) => [c.name, c.stage]));
  const expectStages: [string, string][] = [
    ['demo-draft', 'draft'],
    ['demo-designed', 'designed'],
    ['demo-planned', 'planned'],
    ['demo-full', 'full'],
  ];
  for (const [name, stage] of expectStages) {
    if (byName.get(name) !== stage) {
      throw new Error(`stage of ${name} must be ${stage}, got ${byName.get(name)}`);
    }
  }
});

bdd.thenStep('各 proposal 均不含 stage 字段', (ctx) => {
  const { repo } = ctx.fixtures['stage仓库'] as { repo: TempRepo };
  for (const name of ['demo-draft', 'demo-designed', 'demo-planned', 'demo-full']) {
    const proposal = readFileSync(
      join(repo.root, 'llmanspec', 'changes', name, 'proposal.md'),
      'utf8',
    );
    if (/^stage:/mu.test(proposal)) {
      throw new Error(`proposal of ${name} must not carry a stage field:\n${proposal}`);
    }
  }
});

bdd.given(
  '一个设计文件 "{design}"、任务文件 "{tasks}"、分支绑定 "{binding}" 的 change',
  (ctx, design, tasks, binding) => {
    const root = mkdtempSync(join(tmpdir(), 'llman-stage-combo-'));
    mkdirSync(join(root, 'llmanspec'), { recursive: true });
    writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
    const id = 'file-combo';
    const dir = join(root, 'llmanspec', 'changes', id);
    mkdirSync(dir, { recursive: true });
    const fm = ['---', 'depends_on: []', 'title: 文件组合'];
    if (binding === '有') {
      fm.push('branch: sdd/file-combo', 'base_branch: main', 'base_sha: abc');
    }
    fm.push('---', '', '## Why', 'x', '');
    writeFileSync(join(dir, 'proposal.md'), fm.join('\n'));
    if (design === '有') writeFileSync(join(dir, 'design.md'), '# design\n');
    if (tasks === '有') writeFileSync(join(dir, 'tasks.md'), '# Tasks\n- [ ] t\n');
    ctx.fixtures['stage工作区'] = { root };
    ctx.fixtures['文件组合id'] = id;
  },
);

bdd.thenStep('文件组合推断的 stage 为 "{stage}"', (ctx, stage) => {
  const { stages } = ctx.fixtures['stage结果'] as { stages: Record<string, string> };
  const id = ctx.fixtures['文件组合id'] as string;
  if (stages[id] !== stage) {
    throw new Error(`expected ${id} stage ${stage}, got ${JSON.stringify(stages)}`);
  }
});

bdd.given('一个仅含 3-third 与 2026-01-01-slug 目录的 llmanspec 树', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-nextid-plain-'));
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  for (const rel of ['changes/3-third', 'changes/archive/2026-01-01-slug']) {
    mkdirSync(join(root, 'llmanspec', rel), { recursive: true });
    writeFileSync(join(root, 'llmanspec', rel, 'proposal.md'), '---\ndepends_on: []\n---\nx\n');
  }
  ctx.fixtures['nextid工作区'] = { root };
});

bdd.thenStep('maxNumber 为 null 且 nextNumber 为 1', (ctx) => {
  const r = ctx.fixtures['nextid结果'] as NextIdResult;
  if (r.maxNumber !== null || r.nextNumber !== 1) {
    throw new Error(`expected max=null next=1, got ${JSON.stringify(r)}`);
  }
});

bdd.when('运行 change next-id', (ctx) => {
  const { root } = ctx.fixtures['nextid工作区'] as { root: string };
  const proc = runCli(['change', 'next-id'], root);
  ctx.fixtures['nextid人读'] = { code: proc.status ?? 1, stdout: proc.stdout ?? '' };
});

bdd.thenStep(
  'stdout 恰为 "no numbered change dirs found in tree" 与 "next free number: 1" 两行',
  (ctx) => {
    const r = ctx.fixtures['nextid人读'] as { code: number; stdout: string };
    if (r.code !== 0) throw new Error(`next-id exited non-zero: ${r.stdout}`);
    if (r.stdout.trim() !== 'no numbered change dirs found in tree\nnext free number: 1') {
      throw new Error(`unexpected human output:\n${r.stdout}`);
    }
  },
);

bdd.when('同时给出 id 与 --from 并带 --dry-run 运行 change new', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const proc = spawnSync(
    'bun',
    [CLI, 'change', 'new', 'explicit-id', '--from', 'port the importer', '--dry-run'],
    { cwd: root, encoding: 'utf8' },
  );
  ctx.fixtures['dryrun结果'] = {
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
    code: proc.status ?? 1,
  };
});

bdd.thenStep('报错且不创建 changes 目录', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const { out, code } = ctx.fixtures['dryrun结果'] as { out: string; code: number };
  if (code === 0) throw new Error(`mutually-exclusive call must fail: ${out}`);
  if (existsSync(join(root, 'llmanspec', 'changes'))) {
    throw new Error('changes directory must not be created');
  }
});

bdd.when('运行 change archive --dry-run', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id, '--dry-run']);
  ctx.fixtures['archive结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('输出收口计划且目标分支无新提交且 change 目录未被删除', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const r = ctx.fixtures['archive结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`archive --dry-run failed: ${r.stdout}${r.stderr}`);
  if (!r.stdout.includes(`remove llmanspec/changes/${id}`)) {
    throw new Error(`close-out plan missing:\n${r.stdout}`);
  }
  const subjects = repo.run('git', ['log', '--format=%s', 'main']).stdout.trim().split('\n');
  if ((subjects[0] ?? '').startsWith('archive(sdd):')) {
    throw new Error(`dry-run must not commit: ${subjects[0]}`);
  }
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', id))) {
    throw new Error('dry-run must not remove the change dir');
  }
});

bdd.when('弄脏工作树后运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  writeFileSync(join(repo.root, 'wip.txt'), 'dirty\n');
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['archive结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.when('清理工作树并切到默认分支后运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  repo.run('git', ['clean', '-fdq']);
  repo.run('git', ['switch', 'main']);
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['archive结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('报错且目标分支无新提交', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['archive结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`archive should fail on the default branch: ${r.stdout}`);
  const subjects = repo.run('git', ['log', '--format=%s', 'main']).stdout.trim().split('\n');
  if ((subjects[0] ?? '').startsWith('archive(sdd):')) {
    throw new Error(`zero-write violated: ${subjects[0]}`);
  }
});

bdd.when('运行 change archive --force', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id, '--force']);
  ctx.fixtures['archive结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('退出码为 2 且不产生归档', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['archive结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 2)
    throw new Error(`--force must be an unknown option (rc=2): ${r.code}\n${r.stderr}`);
  if (existsSync(join(repo.root, 'llmanspec', 'changes', 'archive'))) {
    throw new Error('archive dir was created');
  }
});

bdd.when('对已存在的 change id 运行 change new', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  mkdirSync(join(root, 'llmanspec', 'changes', 'taken-id'), { recursive: true });
  writeFileSync(
    join(root, 'llmanspec', 'changes', 'taken-id', 'proposal.md'),
    '---\ndepends_on: []\n---\n\n## Why\noriginal\n',
  );
  const proc = runCli(['change', 'new', 'taken-id'], root);
  ctx.fixtures['new结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  };
});

bdd.thenStep('报错含 "{text}" 且原 proposal 未变', (ctx, text) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const r = ctx.fixtures['new结果'] as { code: number; out: string };
  if (r.code === 0) throw new Error(`change new should fail on an existing id: ${r.out}`);
  if (!r.out.includes(text)) throw new Error(`error must contain "${text}":\n${r.out}`);
  const proposal = readFileSync(
    join(root, 'llmanspec', 'changes', 'taken-id', 'proposal.md'),
    'utf8',
  );
  if (proposal !== '---\ndepends_on: []\n---\n\n## Why\noriginal\n') {
    throw new Error(`original proposal must stay intact:\n${proposal}`);
  }
});

bdd.when('带 --force 再次运行 change new', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const proc = runCli(['change', 'new', 'taken-id', '--force'], root);
  ctx.fixtures['new结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  };
});

bdd.thenStep('proposal 被覆盖为骨架', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const r = ctx.fixtures['new结果'] as { code: number; out: string };
  if (r.code !== 0) throw new Error(`--force run failed: ${r.out}`);
  const proposal = readFileSync(
    join(root, 'llmanspec', 'changes', 'taken-id', 'proposal.md'),
    'utf8',
  );
  if (proposal.includes('## Why\noriginal')) {
    throw new Error(`proposal not overwritten:\n${proposal}`);
  }
});

bdd.when('运行 change new --from "{text}" --verb fix --dry-run', (ctx, text) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const proc = spawnSync(
    'bun',
    [CLI, 'change', 'new', '--from', text, '--verb', 'fix', '--dry-run'],
    { cwd: root, encoding: 'utf8' },
  );
  ctx.fixtures['dryrun结果'] = {
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
    code: proc.status ?? 1,
  };
});

bdd.thenStep('派生 id 以 "{prefix}" 开头', (ctx, prefix) => {
  const { out, code } = ctx.fixtures['dryrun结果'] as { out: string; code: number };
  if (code !== 0) throw new Error(`dry-run exited non-zero: ${out}`);
  if (!out.trim().startsWith(prefix)) {
    throw new Error(`derived id must start with "${prefix}", got: ${out}`);
  }
});

bdd.given(
  '一个已提交的临时 git 仓库含 change "{id}" 的 proposal 且 config sdd.branch_prefix 为 "{prefix}"',
  (ctx, id: string, prefix: string) => {
    const repo = makeTempRepo();
    writeFileSync(
      join(repo.root, 'llmanspec', 'config.yaml'),
      `schema: spec-driven\nsdd:\n  branch_prefix: "${prefix}"\n`,
    );
    seedChange(repo, id, {
      proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
      commit: 'draft',
    });
    ctx.fixtures['仓库'] = { root: repo.root, repo };
    ctx.fixtures['change'] = { id };
  },
);

bdd.when(
  '回到默认分支并以 --branch-prefix "{prefix}" 对新 change "{id}" 运行 change start',
  (ctx, prefix, id) => {
    const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
    repo.run('git', ['switch', 'main']);
    seedChange(repo, id, {
      proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
      commit: 'draft2',
    });
    const result = repo.run('bun', [CLI, 'change', 'start', id, '--branch-prefix', prefix]);
    ctx.fixtures['change'] = { id };
    ctx.fixtures['start结果'] = {
      exitCode: result.code,
      stdout: result.stdout,
      stderr: result.stderr,
    } satisfies CliResult;
  },
);

bdd.given('一个已完成 start 并在特性分支有新提交且 live specs 含种子缺陷的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-sweep';
  seedChange(repo, id, {
    proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
    commit: 'draft',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'broken.feature'),
    '# language: zh-CN\n# capability: broken\n# purpose: p\n# scope: llmanspec/\n\n功能: broken\n\n  规则: 缺句柄\n    系统 MUST x\n',
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
});

bdd.when('运行 change archive --no-check', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id, '--no-check']);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.given(
  '一个已完成 start 并在特性分支有两个新提交且 config sdd.merge_method 为 "{method}" 的临时仓库',
  (ctx, method: string) => {
    const repo = makeTempRepo();
    writeFileSync(
      join(repo.root, 'llmanspec', 'config.yaml'),
      `schema: spec-driven\nsdd:\n  merge_method: "${method}"\n`,
    );
    const id = 'demo-merge';
    seedChange(repo, id, {
      proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
      commit: 'draft',
    });
    repo.run('bun', [CLI, 'change', 'start', id]);
    writeFileSync(
      join(repo.root, 'llmanspec', 'specs', 'merge.feature'),
      '# language: zh-CN\n# capability: merge\n# purpose: p\n# scope: llmanspec/\n\n功能: merge\n\n  @req:r9\n  规则: r9\n    系统 MUST x\n',
    );
    for (const n of [1, 2]) {
      writeFileSync(join(repo.root, `feat${n}.txt`), `x${n}\n`);
      repo.run('git', ['add', '-A']);
      repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', `feat ${n}`]);
    }
    ctx.fixtures['仓库'] = { root: repo.root, repo };
    ctx.fixtures['change'] = { id };
  },
);

bdd.thenStep('目标分支包含特性分支的两个原始提交', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const r = ctx.fixtures['finalize结果'] as CliResult;
  if (r.exitCode !== 0) throw new Error(`ff finalize failed: ${r.stdout}${r.stderr ?? ''}`);
  const log = repo.run('git', ['log', '--format=%s', 'main']).stdout.trim().split('\n');
  if (!log.includes('feat 1') || !log.includes('feat 2')) {
    throw new Error(`ff merge must keep both original commits, got: ${log.join(' | ')}`);
  }
});

bdd.when('以 --method bogus 运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id, '--method', 'bogus']);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.thenStep('报错含 "{text}"', (ctx, text) => {
  const finalize = ctx.fixtures['finalize结果'] as CliResult | undefined;
  const dryrun = ctx.fixtures['dryrun结果'] as { out: string; code: number } | undefined;
  const archive = ctx.fixtures['archive结果'] as
    | { code: number; stdout: string; stderr?: string }
    | undefined;
  if (finalize !== undefined) {
    const out = `${finalize.stdout}${finalize.stderr ?? ''}`;
    if (finalize.exitCode === 0) throw new Error(`expected failure: ${out}`);
    if (!out.includes(text)) throw new Error(`error must contain "${text}": ${out}`);
    return;
  }
  if (dryrun !== undefined) {
    if (dryrun.code === 0) throw new Error(`expected failure: ${dryrun.out}`);
    if (!dryrun.out.includes(text)) throw new Error(`error must contain "${text}":\n${dryrun.out}`);
    return;
  }
  if (archive !== undefined) {
    const out = `${archive.stdout}${archive.stderr ?? ''}`;
    if (archive.code === 0) throw new Error(`expected failure: ${out}`);
    if (!out.includes(text)) throw new Error(`error must contain "${text}": ${out}`);
    return;
  }
  throw new Error('missing finalize/dryrun/archive result fixture');
});

bdd.given('一个配置模板且主树含 c1 与链接 worktree 含 c50 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  mkdirSync(join(repo.root, 'llmanspec', 'changes', 'c1-seed'), { recursive: true });
  writeFileSync(
    join(repo.root, 'llmanspec', 'config.yaml'),
    'schema: spec-driven\nchange_id:\n  template: "c{{ llman_sdd_unique_id }}-{{ subject }}"\n',
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', ['commit', '-qm', 'seed c1']);
  const basename = repo.root.slice(repo.root.lastIndexOf('/') + 1);
  const wt = join(repo.root, '..', `${basename}-wt`);
  repo.run('git', ['worktree', 'add', '-q', wt, '-b', 'wt-side']);
  mkdirSync(join(wt, 'llmanspec', 'changes', 'c50-other'), { recursive: true });
  ctx.fixtures['nextid工作区'] = { root: repo.root };
  ctx.fixtures['dryrun工作区'] = { root: repo.root };
});

bdd.given('一个 change_id.template 引用未定义变量 "{tpl}" 的临时仓库', (ctx, tpl) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-tpl-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(
    join(root, 'llmanspec', 'config.yaml'),
    `schema: spec-driven\nchange_id:\n  template: "${tpl}"\n`,
  );
  ctx.fixtures['dryrun工作区'] = { root };
});

bdd.thenStep('报错含 "{word}" 且不创建 changes 目录', (ctx, word) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  const { out, code } = ctx.fixtures['dryrun结果'] as { out: string; code: number };
  if (code === 0) throw new Error(`render must fail on an undefined variable: ${out}`);
  if (!out.includes(word)) throw new Error(`error must mention "${word}":\n${out}`);
  if (existsSync(join(root, 'llmanspec', 'changes'))) {
    throw new Error('changes directory must not be created');
  }
});

bdd.when(
  '把 template 改为引用 "{tpl}" 后以无动词描述 "{desc}" 运行 change new --from --dry-run',
  (ctx, tpl, desc) => {
    const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
    writeFileSync(
      join(root, 'llmanspec', 'config.yaml'),
      `schema: spec-driven\nchange_id:\n  template: "x-${tpl}"\n`,
    );
    const proc = runCli(['change', 'new', '--from', desc, '--dry-run'], root);
    ctx.fixtures['dryrun结果'] = {
      out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
      code: proc.status ?? 1,
    };
  },
);

bdd.thenStep('报错含 "{word}"', (ctx, word) => {
  const { out, code } = ctx.fixtures['dryrun结果'] as { out: string; code: number };
  if (code === 0) throw new Error(`render must fail: ${out}`);
  if (!out.includes(word)) throw new Error(`error must mention "${word}":\n${out}`);
});

bdd.thenStep('输出不含 "{text}"', (ctx, text) => {
  const r = ctx.fixtures['finalize结果'] as CliResult;
  if (`${r.stdout}${r.stderr ?? ''}`.includes(text)) {
    throw new Error(`output must not contain "${text}": ${r.stdout}`);
  }
});

bdd.given(
  '一个已完成 start 且 tasks.md 含未勾选任务「- [ ] T6: 收口——finalize」的临时仓库',
  (ctx) => {
    const repo = makeTempRepo();
    const id = 'demo-closeout';
    seedChange(repo, id, {
      proposal: '---\ndepends_on: []\n---\n\n## Why\n\nTODO\n',
      files: {
        'design.md': '# design\n',
        'tasks.md': '# Tasks\n- [ ] T6: 收口——finalize\n',
      },
      commit: 'draft',
    });
    repo.run('bun', [CLI, 'change', 'start', id]);
    ctx.fixtures['仓库'] = { root: repo.root, repo };
    ctx.fixtures['change'] = { id };
  },
);

bdd.thenStep('报错列出未勾任务且含 "finalize is a pipeline step"', (ctx) => {
  const r = ctx.fixtures['finalize结果'] as CliResult;
  const out = `${r.stdout}${r.stderr ?? ''}`;
  if (r.exitCode === 0) throw new Error('finalize should be blocked by the task gate');
  if (!out.includes('T6: 收口——finalize') && !out.includes('收口——finalize')) {
    throw new Error(`pending close-out task not listed:\n${out}`);
  }
  if (!out.includes('finalize is a pipeline step')) {
    throw new Error(`pipeline-step hint missing:\n${out}`);
  }
});

bdd.thenStep('目标分支无新提交且 change 目录未被删除', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const subjects = repo.run('git', ['log', '--format=%s', 'main']).stdout.trim().split('\n');
  if ((subjects[0] ?? '').startsWith('archive(sdd):')) {
    throw new Error(`finalize committed despite gate: ${subjects[0]}`);
  }
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', id))) {
    throw new Error('change dir renamed despite gate');
  }
  if (existsSync(join(repo.root, 'llmanspec', 'changes', 'archive', id))) {
    throw new Error('archive dir created despite gate');
  }
});

const EXEC_SPEC = `# language: zh-CN
# capability: tip
# purpose: p
# scope: llmanspec/

功能: tip

  @req:r9
  规则: 规则
    计算 MUST 给出整数

    场景: 跑一下
      假如 有账单
      当 计算
      那么 得到整数
`;

function seedCloseOutHarness(
  ctx: { fixtures: Record<string, unknown> },
  opts: { command: string | null; danglingCommand?: string | null; needsSpecsChange: boolean },
): void {
  const repo = makeTempRepo();
  const specs: string[] = [];
  if (opts.command !== null) specs.push(`  check_command: "${opts.command}"`);
  if (opts.danglingCommand) specs.push(`  check_dangling_bdd_command: "${opts.danglingCommand}"`);
  if (specs.length > 0) {
    writeFileSync(
      join(repo.root, 'llmanspec', 'config.yaml'),
      `schema: spec-driven\nspecs:\n${specs.join('\n')}\n`,
    );
  }
  writeFileSync(join(repo.root, 'llmanspec', 'specs', 'tip.feature'), EXEC_SPEC);
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'spec']);
  const id = 'demo-harness';
  const needs = opts.needsSpecsChange ? '' : 'needs_specs_change: false\n';
  seedChange(repo, id, {
    proposal: `---\ndepends_on: []\n${needs}---\n\n## Why\n\nTODO\n`,
    commit: 'draft',
  });
  repo.run('bun', [CLI, 'change', 'start', id]);
  if (opts.needsSpecsChange) {
    writeFileSync(
      join(repo.root, 'llmanspec', 'specs', 'harness.feature'),
      '# language: zh-CN\n# capability: harness\n# purpose: p\n# scope: llmanspec/\n\n功能: harness\n\n  @req:r8\n  规则: r8\n    系统 MUST x\n',
    );
  }
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'bind']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['change'] = { id };
  ctx.fixtures['validate仓库'] = { repo, id };
}

bdd.given(
  '一个已完成 start、活规格含可执行场景且 check_command 写标记文件并成功的临时仓库',
  (ctx) => {
    seedCloseOutHarness(ctx, { command: 'echo ran >> .harness.log', needsSpecsChange: true });
  },
);

bdd.given(
  '一个已完成 start、活规格含可执行场景且 check_command 以退出码 1 失败的临时仓库',
  (ctx) => {
    seedCloseOutHarness(ctx, { command: 'exit 1', needsSpecsChange: true });
  },
);

bdd.given('一个已完成 start、活规格含可执行场景且未配置 check_command 的临时仓库', (ctx) => {
  seedCloseOutHarness(ctx, { command: null, needsSpecsChange: true });
});

bdd.given(
  '一个已完成 start、needs_specs_change 为 false、活规格含可执行场景且未配置 check_command 的临时仓库',
  (ctx) => {
    seedCloseOutHarness(ctx, { command: null, needsSpecsChange: false });
  },
);

bdd.given(
  '一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 写反向标记文件并成功的临时仓库',
  (ctx) => {
    seedCloseOutHarness(ctx, {
      command: 'echo ran >> .harness.log',
      danglingCommand: 'echo ran >> .reverse.log',
      needsSpecsChange: true,
    });
  },
);

bdd.given(
  '一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 以退出码 1 失败的临时仓库',
  (ctx) => {
    seedCloseOutHarness(ctx, {
      command: 'echo ran >> .harness.log',
      danglingCommand: 'exit 1',
      needsSpecsChange: true,
    });
  },
);

bdd.given(
  '一个已完成 start、needs_specs_change 为 false、活规格含可执行场景且 check_dangling_bdd_command 写反向标记文件并成功的临时仓库',
  (ctx) => {
    seedCloseOutHarness(ctx, {
      command: 'echo ran >> .harness.log',
      danglingCommand: 'echo ran >> .reverse.log',
      needsSpecsChange: false,
    });
  },
);

bdd.when('对其运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id]);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.when('在设置 LLMAN_SDD_HARNESS_ACTIVE=1 的环境下运行 change archive', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const proc = runCli(['change', 'archive', id], repo.root, {
    ...process.env,
    LLMAN_SDD_HARNESS_ACTIVE: '1',
  });
  ctx.fixtures['finalize结果'] = {
    exitCode: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
  } satisfies CliResult;
});

bdd.thenStep('标准错误含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['finalize结果'] as CliResult;
  if (r.exitCode !== 0) {
    throw new Error(`expected success, got ${r.exitCode}: ${r.stdout}${r.stderr ?? ''}`);
  }
  if (!(r.stderr ?? '').includes(text)) {
    throw new Error(`stderr must contain "${text}": ${r.stderr ?? ''}`);
  }
});

bdd.thenStep('标准错误不含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['finalize结果'] as CliResult;
  if ((r.stderr ?? '').includes(text)) {
    throw new Error(`stderr must not contain "${text}": ${r.stderr ?? ''}`);
  }
});

interface AttachCliResult {
  code: number;
  stdout: string;
  stderr: string;
}

bdd.given('topic 之外存在本地分支 feature/src', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  repo.run('git', ['branch', 'feature/src']);
});

bdd.given('{branch} 分支配置 branch.<name>.base 为 {base}', (ctx, branch: string, base: string) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  repo.run('git', ['branch', base]);
  repo.run('git', ['config', `branch.${branch}.base`, base]);
});

bdd.given('{branch} 分支以 set-upstream-to 跟踪本地分支 {base}', (ctx, branch, base) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  repo.run('git', ['branch', base]);
  repo.run('git', ['branch', `--set-upstream-to=${base}`, branch]);
});

bdd.given('{branch} 分支的 upstream 为 remote-tracking 引用 {ref}', (ctx, branch, ref) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  repo.run('git', ['update-ref', `refs/remotes/${ref}`, 'HEAD']);
  repo.run('git', ['config', `branch.${branch}.remote`, 'origin']);
  repo.run('git', ['config', `branch.${branch}.merge`, `refs/remotes/${ref}`]);
});

bdd.when('对其运行 change start', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['attachcli结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies AttachCliResult;
});

bdd.thenStep('attach 后 frontmatter base_branch 记录 {branch}', (ctx, branch) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const r = ctx.fixtures['attachcli结果'] as AttachCliResult;
  if (r.code !== 0) throw new Error(`attach failed: ${r.stdout}${r.stderr}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes(`base_branch: ${branch}`)) {
    throw new Error(`expected base_branch: ${branch} in:\n${proposal}`);
  }
});

bdd.thenStep('标准错误含偏离 WARNING 且来源为 {source}', (ctx, source: string) => {
  const attach = ctx.fixtures['attachcli结果'] as AttachCliResult | undefined;
  const start = ctx.fixtures['startcli结果'] as StartCliResult | undefined;
  const r = attach ?? start;
  if (r === undefined) throw new Error('missing attach/start result fixture');
  if (r.code !== 0) throw new Error(`command failed: ${r.stdout}${r.stderr}`);
  const err = r.stderr ?? '';
  for (const needle of ['deviates', source, '--base']) {
    if (!err.includes(needle)) {
      throw new Error(`deviation warning must contain "${needle}": ${err}`);
    }
  }
});

bdd.thenStep('标准错误不含偏离 WARNING', (ctx) => {
  const attach = ctx.fixtures['attachcli结果'] as AttachCliResult | undefined;
  const start = ctx.fixtures['startcli结果'] as StartCliResult | undefined;
  const r = attach ?? start;
  if (r === undefined) throw new Error('missing attach/start result fixture');
  if (r.code !== 0) throw new Error(`command failed: ${r.stdout}${r.stderr}`);
  if ((r.stderr ?? '').includes('deviates')) {
    throw new Error(`no deviation warning expected on the default fallback: ${r.stderr}`);
  }
});

bdd.when('对其运行 change archive --into {branch}', (ctx, branch) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const result = repo.run('bun', [CLI, 'change', 'archive', id, '--into', branch]);
  ctx.fixtures['finalize结果'] = {
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  } satisfies CliResult;
});

bdd.thenStep('输出含就地收口提示且特性分支获得单条 archive(sdd) 提交', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const id = (ctx.fixtures['change'] as { id: string }).id;
  const r = ctx.fixtures['finalize结果'] as CliResult;
  if (r.exitCode !== 0) throw new Error(`finalize failed: ${r.stdout}${r.stderr ?? ''}`);
  const out = `${r.stdout}${r.stderr ?? ''}`;
  if (!out.includes('in-place close-out')) {
    throw new Error(`in-place close-out notice missing:\n${out}`);
  }
  const current = repo.run('git', ['branch', '--show-current']).stdout.trim();
  const subject = repo.run('git', ['log', '--format=%s', '-1', current]).stdout.trim();
  if (subject !== `archive(sdd): ${id}`) {
    throw new Error(`expected single archive commit on ${current}, got: ${subject}`);
  }
});

const stackGitCommit = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm'];

bdd.given(
  '一个已提交并已完成前置 change "{parent}" start 的临时仓库，以及依赖 "{parent2}" 的新草案 "{child}"',
  (ctx, parent: string, _parent2: string, child: string) => {
    const repo = makeTempRepo();
    seedChange(repo, parent, {
      proposal: `---\ndepends_on: []\ntitle: 前置${parent}\n---\n\n## Why\np\n`,
      commit: `draft ${parent}`,
    });
    const started = repo.run('bun', [CLI, 'change', 'start', parent]);
    if (started.code !== 0)
      throw new Error(`start ${parent} failed: ${started.stdout}${started.stderr}`);
    mkdirSync(join(repo.root, 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(
      join(repo.root, 'llmanspec', 'specs', `${parent}.feature`),
      `# language: zh-CN\n# purpose: ${parent}\n功能: ${parent}\n`,
    );
    repo.run('git', ['add', '-A']);
    repo.run('git', [...stackGitCommit, `feat: ${parent}`]);
    repo.run('git', ['switch', 'main']);
    seedChange(repo, child, {
      proposal: `---\ndepends_on: [${parent}]\ntitle: 后继${child}\n---\n\n## Why\nc\n`,
      commit: `draft ${child}`,
    });
    ctx.fixtures['栈式仓库'] = { repo, parent, child };
  },
);

bdd.given(
  '一个已绑定两个活跃前驱 "{a}" 与 "{b}" 且含菱形依赖草案 "{c}" 的临时仓库',
  (ctx, a: string, b: string, c: string) => {
    const repo = makeTempRepo();
    for (const id of [a, b]) {
      seedChange(repo, id, {
        proposal: `---\ndepends_on: []\ntitle: 前驱${id}\n---\n\n## Why\n${id}\n`,
        commit: `draft ${id}`,
      });
      const s = repo.run('bun', [CLI, 'change', 'start', id]);
      if (s.code !== 0) throw new Error(`start ${id} failed: ${s.stdout}${s.stderr}`);
      repo.run('git', ['add', '-A']);
      repo.run('git', [...stackGitCommit, `bind ${id}`]);
      repo.run('git', ['switch', 'main']);
    }
    seedChange(repo, c, {
      proposal: `---\ndepends_on: [${a}, ${b}]\ntitle: 菱形${c}\n---\n\n## Why\n${c}\n`,
      commit: `draft ${c}`,
    });
    ctx.fixtures['栈式仓库'] = { repo, a, b, c };
  },
);

bdd.when('在默认分支运行 change start {id} --dry-run', (ctx, id: string) => {
  const { repo } = ctx.fixtures['栈式仓库'] as { repo: TempRepo };
  ctx.fixtures['栈式start结果'] = repo.run('bun', [CLI, 'change', 'start', id, '--dry-run']);
});

bdd.when('在默认分支运行 change start {id}', (ctx, id: string) => {
  const { repo } = ctx.fixtures['栈式仓库'] as { repo: TempRepo };
  ctx.fixtures['栈式start结果'] = repo.run('bun', [CLI, 'change', 'start', id]);
});

bdd.when('运行 change start {id} --no-stack', (ctx, id: string) => {
  const { repo } = ctx.fixtures['栈式仓库'] as { repo: TempRepo };
  ctx.fixtures['栈式start结果'] = repo.run('bun', [CLI, 'change', 'start', id, '--no-stack']);
});

bdd.thenStep(
  '分支 {branch} 从 {parentBranch} 分叉且 frontmatter base_branch 记录为 {parentBranch2}',
  (ctx, branch: string, parentBranch: string, parentBranch2: string) => {
    const { repo, child } = ctx.fixtures['栈式仓库'] as { repo: TempRepo; child: string };
    const r = ctx.fixtures['栈式start结果'] as { code: number; stdout: string; stderr: string };
    if (r.code !== 0) throw new Error(`stacked start failed: ${r.stdout}${r.stderr}`);
    const cur = repo.run('git', ['branch', '--show-current']).stdout.trim();
    if (cur !== branch) throw new Error(`expected current branch ${branch}, got ${cur}`);
    const parentSha = repo.run('git', ['rev-parse', parentBranch]).stdout.trim();
    const headSha = repo.run('git', ['rev-parse', 'HEAD']).stdout.trim();
    if (parentSha !== headSha) {
      throw new Error(`expected ${branch} (${headSha}) to fork at ${parentBranch} (${parentSha})`);
    }
    const proposal = readFileSync(
      join(repo.root, 'llmanspec', 'changes', child, 'proposal.md'),
      'utf8',
    );
    if (!proposal.includes(`base_branch: ${parentBranch2}`)) {
      throw new Error(`expected base_branch: ${parentBranch2} in:\n${proposal}`);
    }
  },
);

bdd.thenStep('{branch} 包含 {id} 的 proposal 绑定', (ctx, branch: string, id: string) => {
  const { repo } = ctx.fixtures['栈式仓库'] as { repo: TempRepo };
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'), 'utf8');
  if (!proposal.includes(`branch: ${branch}`)) {
    throw new Error(`proposal for ${id} missing branch: ${branch}:\n${proposal}`);
  }
});

bdd.thenStep('报错提示菱形多前驱冲突且未创建分支 {branch}', (ctx, branch: string) => {
  const { repo } = ctx.fixtures['栈式仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['栈式start结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`expected diamond rejection, got 0: ${r.stdout}${r.stderr}`);
  const combined = `${r.stdout}${r.stderr}`;
  if (!combined.includes('diamond') || !combined.includes('[hint] fix:')) {
    throw new Error(`expected diamond error + Chinese hint, got:\n${combined}`);
  }
  if (repo.run('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).code === 0) {
    throw new Error(`branch ${branch} must not exist after diamond rejection`);
  }
});

bdd.thenStep('分支 {branch} 从默认分支创建且 base_branch 为默认分支', (ctx, branch: string) => {
  const { repo, c } = ctx.fixtures['栈式仓库'] as { repo: TempRepo; c: string };
  const r = ctx.fixtures['栈式start结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`--no-stack start failed: ${r.stdout}${r.stderr}`);
  const cur = repo.run('git', ['branch', '--show-current']).stdout.trim();
  if (cur !== branch) throw new Error(`expected ${branch}, got ${cur}`);
  const proposal = readFileSync(join(repo.root, 'llmanspec', 'changes', c, 'proposal.md'), 'utf8');
  if (!proposal.includes('base_branch: main')) {
    throw new Error(`expected base_branch: main in:\n${proposal}`);
  }
});

bdd.thenStep(
  '输出含栈式基线 {parentBranch} 且未创建分支 {branch}',
  (ctx, parentBranch: string, branch: string) => {
    const { repo } = ctx.fixtures['栈式仓库'] as { repo: TempRepo };
    const r = ctx.fixtures['栈式start结果'] as { code: number; stdout: string; stderr: string };
    if (r.code !== 0) throw new Error(`--dry-run failed: ${r.stdout}${r.stderr}`);
    if (!r.stdout.includes(parentBranch)) {
      throw new Error(`dry-run output missing ${parentBranch}:\n${r.stdout}`);
    }
    if (repo.run('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).code === 0) {
      throw new Error(`dry-run must not create branch ${branch}`);
    }
  },
);

bdd.given('一个含三级栈式依赖 A -> B -> C 的临时仓库且均已 start 并各有提交', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'chain-a', {
    proposal: '---\ndepends_on: []\ntitle: 链A\n---\n\n## Why\na\n',
    commit: 'draft a',
  });
  seedChange(repo, 'chain-b', {
    proposal: '---\ndepends_on: [chain-a]\ntitle: 链B\n---\n\n## Why\nb\n',
    commit: 'draft b',
  });
  seedChange(repo, 'chain-c', {
    proposal: '---\ndepends_on: [chain-b]\ntitle: 链C\n---\n\n## Why\nc\n',
    commit: 'draft c',
  });

  mkdirSync(join(repo.root, 'llmanspec', 'specs'), { recursive: true });
  for (const [id, cap] of [
    ['chain-a', 'cap-a'],
    ['chain-b', 'cap-b'],
    ['chain-c', 'cap-c'],
  ] as const) {
    repo.run('git', ['switch', 'main']);
    const s = repo.run('bun', [CLI, 'change', 'start', id]);
    if (s.code !== 0) throw new Error(`start ${id} failed: ${s.stdout}${s.stderr}`);
    writeFileSync(
      join(repo.root, 'llmanspec', 'specs', `${cap}.feature`),
      `# language: zh-CN\n# purpose: ${cap}\n功能: ${cap}\n`,
    );
    repo.run('git', ['add', '-A']);
    repo.run('git', [...stackGitCommit, `feat: ${id}`]);
  }
  ctx.fixtures['三级栈仓库'] = { repo };
});

bdd.when('依次对 A 与 B 运行 change archive', (ctx) => {
  const { repo } = ctx.fixtures['三级栈仓库'] as { repo: TempRepo };
  repo.run('git', ['switch', 'sdd/chain-a']);
  const resA = repo.run('bun', [CLI, 'change', 'archive', 'chain-a', '--no-check']);
  const bBaseAfterA = repo.run('git', [
    'show',
    'sdd/chain-b:llmanspec/changes/chain-b/proposal.md',
  ]).stdout;
  const cBaseAfterA = repo.run('git', [
    'show',
    'sdd/chain-c:llmanspec/changes/chain-c/proposal.md',
  ]).stdout;
  const aBranchExistsAfterA =
    repo.run('git', ['show-ref', '--verify', '--quiet', 'refs/heads/sdd/chain-a']).code === 0;

  repo.run('git', ['switch', 'sdd/chain-b']);
  const resB = repo.run('bun', [CLI, 'change', 'archive', 'chain-b', '--no-check']);
  ctx.fixtures['三级栈结果'] = { resA, resB, bBaseAfterA, cBaseAfterA, aBranchExistsAfterA };
});

bdd.thenStep(
  'A 归档后 B 重栈到默认分支且 C 重栈到新 B，且 A 的特性分支在 squash 下默认保留',
  (ctx) => {
    const r = ctx.fixtures['三级栈结果'] as {
      resA: { code: number; stdout: string; stderr: string };
      bBaseAfterA: string;
      cBaseAfterA: string;
      aBranchExistsAfterA: boolean;
    };
    if (r.resA.code !== 0) throw new Error(`archive A failed: ${r.resA.stdout}${r.resA.stderr}`);
    if (!r.bBaseAfterA.includes('base_branch: main')) {
      throw new Error(`expected B base_branch: main after A archive:\n${r.bBaseAfterA}`);
    }
    if (!r.cBaseAfterA.includes('base_branch: sdd/chain-b')) {
      throw new Error(`expected C base_branch: sdd/chain-b after A archive:\n${r.cBaseAfterA}`);
    }
    if (!r.aBranchExistsAfterA) {
      throw new Error('squash archive must keep sdd/chain-a by default for review');
    }
  },
);

bdd.thenStep('B 归档后 C 重栈到默认分支且 C 上至多只有 1 条 restack 元数据提交', (ctx) => {
  const { repo } = ctx.fixtures['三级栈仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['三级栈结果'] as {
    resB: { code: number; stdout: string; stderr: string };
  };
  if (r.resB.code !== 0) throw new Error(`archive B failed: ${r.resB.stdout}${r.resB.stderr}`);
  const cProposal = repo.run('git', [
    'show',
    'sdd/chain-c:llmanspec/changes/chain-c/proposal.md',
  ]).stdout;
  if (!cProposal.includes('base_branch: main')) {
    throw new Error(`expected C base_branch: main after B archive:\n${cProposal}`);
  }
  const subjects = repo.run('git', ['log', '--format=%s', 'main..sdd/chain-c']).stdout.split('\n');
  const restackCount = subjects.filter((s) => s.startsWith('chore(sdd): restack ')).length;
  if (restackCount > 1) {
    throw new Error(
      `expected <= 1 restack metadata commit on sdd/chain-c, got ${restackCount}: ${subjects.join(', ')}`,
    );
  }
});

bdd.given(
  '一个上游 A 与下游栈式 B 修改同一行且 A 归档前目标分支产生冲突变更的栈式临时仓库',
  (ctx) => {
    const repo = makeTempRepo();
    writeFileSync(join(repo.root, 'shared.txt'), 'base\n');
    repo.run('git', ['add', '-A']);
    repo.run('git', [...stackGitCommit, 'seed shared']);
    seedChange(repo, 'up-a', {
      proposal: '---\ndepends_on: []\ntitle: 上游A\n---\n\n## Why\na\n',
      commit: 'draft a',
    });
    seedChange(repo, 'dn-b', {
      proposal: '---\ndepends_on: [up-a]\ntitle: 下游B\n---\n\n## Why\nb\n',
      commit: 'draft b',
    });
    repo.run('bun', [CLI, 'change', 'start', 'up-a']);
    mkdirSync(join(repo.root, 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(
      join(repo.root, 'llmanspec', 'specs', 'up-a.feature'),
      '# language: zh-CN\n# purpose: up-a\n功能: up-a\n',
    );
    repo.run('git', ['add', '-A']);
    repo.run('git', [...stackGitCommit, 'feat: up-a']);

    repo.run('git', ['switch', 'main']);
    repo.run('bun', [CLI, 'change', 'start', 'dn-b']);
    writeFileSync(join(repo.root, 'shared.txt'), 'from-b\n');
    repo.run('git', ['add', '-A']);
    repo.run('git', [...stackGitCommit, 'feat: dn-b']);

    repo.run('git', ['switch', 'main']);
    writeFileSync(join(repo.root, 'shared.txt'), 'from-main\n');
    repo.run('git', ['add', '-A']);
    repo.run('git', [...stackGitCommit, 'feat: main conflict']);

    repo.run('git', ['switch', 'sdd/up-a']);
    ctx.fixtures['重栈冲突仓库'] = { repo };
  },
);

bdd.when('对 A 运行 change archive --delete-branch', (ctx) => {
  const { repo } = ctx.fixtures['重栈冲突仓库'] as { repo: TempRepo };
  ctx.fixtures['重栈冲突结果'] = repo.run('bun', [
    CLI,
    'change',
    'archive',
    'up-a',
    '--no-check',
    '--delete-branch',
  ]);
});

bdd.thenStep('A 归档成功提交到目标分支且 B 冲突已原子回滚保洁', (ctx) => {
  const { repo } = ctx.fixtures['重栈冲突仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['重栈冲突结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`archive A should still succeed: ${r.stdout}${r.stderr}`);
  const subject = repo.run('git', ['log', '-1', '--format=%s', 'main']).stdout.trim();
  if (!subject.startsWith('archive(sdd): up-a')) {
    throw new Error(`expected archive commit on main, got ${subject}`);
  }
  if (repo.run('git', ['status', '--porcelain']).stdout.trim() !== '') {
    throw new Error('working tree must stay clean after restack conflict abort');
  }
});

bdd.thenStep('A 的原特性分支被保活且输出含 restack 冲突与中文修复 hint', (ctx) => {
  const { repo } = ctx.fixtures['重栈冲突仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['重栈冲突结果'] as { code: number; stdout: string; stderr: string };
  if (repo.run('git', ['show-ref', '--verify', '--quiet', 'refs/heads/sdd/up-a']).code !== 0) {
    throw new Error('sdd/up-a must be preserved when downstream restack conflicts');
  }
  const combined = `${r.stdout}${r.stderr}`;
  if (!combined.includes('[CONFLICT] restack') || !combined.includes('[hint] fix:')) {
    throw new Error(`expected restack conflict + Chinese hint:\n${combined}`);
  }
});

bdd.given('一个已栈式启动 B 且上游主线已前进的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'up-a', {
    proposal: '---\ndepends_on: []\ntitle: 上游A\n---\n\n## Why\na\n',
    commit: 'draft a',
  });
  seedChange(repo, 'dn-b', {
    proposal: '---\ndepends_on: [up-a]\ntitle: 下游B\n---\n\n## Why\nb\n',
    commit: 'draft b',
  });
  repo.run('bun', [CLI, 'change', 'start', 'up-a']);
  writeFileSync(join(repo.root, 'a.txt'), 'a\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...stackGitCommit, 'feat: a']);

  repo.run('git', ['switch', 'main']);
  repo.run('bun', [CLI, 'change', 'start', 'dn-b']);
  writeFileSync(join(repo.root, 'b.txt'), 'b\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...stackGitCommit, 'feat: b']);

  repo.run('git', ['switch', 'main']);
  writeFileSync(join(repo.root, 'main-advance.txt'), 'm\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...stackGitCommit, 'feat: advance main']);
  ctx.fixtures['手动重栈仓库'] = {
    repo,
    shaBefore: repo.run('git', ['rev-parse', 'sdd/dn-b']).stdout.trim(),
  };
});

bdd.when('对 B 运行 change restack --dry-run', (ctx) => {
  const { repo } = ctx.fixtures['手动重栈仓库'] as { repo: TempRepo };
  ctx.fixtures['手动重栈结果'] = repo.run('bun', [CLI, 'change', 'restack', 'dn-b', '--dry-run']);
});

bdd.thenStep('输出重栈预演计划且分支提交未变', (ctx) => {
  const { repo, shaBefore } = ctx.fixtures['手动重栈仓库'] as { repo: TempRepo; shaBefore: string };
  const r = ctx.fixtures['手动重栈结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`restack --dry-run failed: ${r.stdout}${r.stderr}`);
  if (!r.stdout.includes('Would restack')) {
    throw new Error(`expected dry-run plan output:\n${r.stdout}`);
  }
  const shaAfter = repo.run('git', ['rev-parse', 'sdd/dn-b']).stdout.trim();
  if (shaAfter !== shaBefore) {
    throw new Error(`dry-run must not move branch: ${shaBefore} -> ${shaAfter}`);
  }
});

bdd.when('对 B 运行 change restack --onto main', (ctx) => {
  const { repo } = ctx.fixtures['手动重栈仓库'] as { repo: TempRepo };
  ctx.fixtures['手动重栈结果'] = repo.run('bun', [
    CLI,
    'change',
    'restack',
    'dn-b',
    '--onto',
    'main',
  ]);
});

bdd.thenStep('B 成功重栈到 main 且 frontmatter base_branch 更新为 main', (ctx) => {
  const { repo } = ctx.fixtures['手动重栈仓库'] as { repo: TempRepo };
  const r = ctx.fixtures['手动重栈结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`restack --onto main failed: ${r.stdout}${r.stderr}`);
  const proposal = repo.run('git', ['show', 'sdd/dn-b:llmanspec/changes/dn-b/proposal.md']).stdout;
  if (!proposal.includes('base_branch: main')) {
    throw new Error(`expected base_branch: main after restack:\n${proposal}`);
  }
});
