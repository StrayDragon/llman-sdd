import { bdd } from '../runner.ts';
import { CLI, makeTempRepo, type TempRepo } from './shared.ts';

interface StripFixture {
  repo: TempRepo;
  specRel: string;
}

// r100 — 迁移手册 per-version 注册表与范围查询
interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runPrompt(repo: TempRepo, extra: string[]): RunResult {
  const r = repo.run('bun', [CLI, 'project', 'migrate', 'prompt', ...extra]);
  return { code: r.code, stdout: r.stdout, stderr: r.stderr };
}

bdd.when('运行 project migrate prompt --from-version 0.12.0 --to-version 0.13.0', (ctx) => {
  const { repo } = ctx.fixtures['playbook仓库'] as StripFixture;
  ctx.fixtures['版本戳清理结果'] = runPrompt(repo, [
    '--from-version',
    '0.12.0',
    '--to-version',
    '0.13.0',
  ]);
});

bdd.thenStep('输出含删除两个版本戳路径的步骤', (ctx) => {
  const hit = ctx.fixtures['版本戳清理结果'] as RunResult;
  if (hit.code !== 0) throw new Error(`prompt failed:\n${hit.stdout}${hit.stderr}`);
  const text = `${hit.stdout}${hit.stderr}`;
  for (const needle of ['llmanspec/.sdd-state.json', 'llmanspec/.context/sdd-state.json']) {
    if (!text.includes(needle)) throw new Error(`missing ${needle} in playbook:\n${text}`);
  }
});

bdd.given('一个已安装本 CLI 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  ctx.fixtures['playbook仓库'] = { repo, specRel: '' } satisfies StripFixture;
});

bdd.when('运行 project migrate prompt --from-version 0.7.5 --to-version 0.9.0', (ctx) => {
  const { repo } = ctx.fixtures['playbook仓库'] as StripFixture;
  ctx.fixtures['playbook结果'] = runPrompt(repo, [
    '--from-version',
    '0.7.5',
    '--to-version',
    '0.9.0',
  ]);
});

bdd.thenStep('输出依次含 0.8.0 与 0.9.0 版本头及各条目的编号步骤与自检清单', (ctx) => {
  const hit = ctx.fixtures['playbook结果'] as RunResult;
  if (hit.code !== 0) throw new Error(`playbook failed:\n${hit.stdout}${hit.stderr}`);
  for (const needle of [
    '# Migration playbook: 0.7.5 -> 0.9.0',
    '## 0.8.0',
    '## 0.9.0',
    '#### Steps',
    '#### Verification checklist',
    '- [ ] ',
  ]) {
    if (!hit.stdout.includes(needle)) throw new Error(`playbook missing '${needle}'`);
  }
  if (hit.stdout.indexOf('## 0.8.0') >= hit.stdout.indexOf('## 0.9.0')) {
    throw new Error('versions must render in ascending order');
  }
});

bdd.thenStep('版本间以水平分割线分隔', (ctx) => {
  const hit = ctx.fixtures['playbook结果'] as RunResult;
  const dividers = hit.stdout.match(/^---$/gm)?.length ?? 0;
  if (dividers !== 1)
    throw new Error(`expected exactly 1 divider between 2 versions:\n${hit.stdout}`);
});

bdd.when('运行 project migrate prompt --from-version 0.8.0 --to-version 0.9.0', (ctx) => {
  const { repo } = ctx.fixtures['playbook仓库'] as StripFixture;
  ctx.fixtures['playbook结果'] = runPrompt(repo, [
    '--from-version',
    '0.8.0',
    '--to-version',
    '0.9.0',
  ]);
});

bdd.thenStep('输出含 0.9.0 版本头且不含治理元数据退役条目', (ctx) => {
  const hit = ctx.fixtures['playbook结果'] as RunResult;
  if (hit.code !== 0) throw new Error(`playbook failed:\n${hit.stdout}${hit.stderr}`);
  if (!hit.stdout.includes('## 0.9.0')) throw new Error('0.9.0 section missing');
  if (hit.stdout.includes('## 0.8.0') || hit.stdout.includes('Governance metadata retirement')) {
    throw new Error('left-open bound violated: 0.8.0 must be excluded');
  }
});

bdd.when('运行 project migrate prompt --from-version 0.8.0 --to-version 0.8.2', (ctx) => {
  const { repo } = ctx.fixtures['playbook仓库'] as StripFixture;
  ctx.fixtures['playbook结果'] = runPrompt(repo, [
    '--from-version',
    '0.8.0',
    '--to-version',
    '0.8.2',
  ]);
});

bdd.thenStep('输出含无登记迁移提示且退出码为 0', (ctx) => {
  const hit = ctx.fixtures['playbook结果'] as RunResult;
  if (hit.code !== 0) {
    throw new Error(`empty range must not fail:\n${hit.stdout}${hit.stderr}`);
  }
  if (!hit.stdout.includes('No documented migrations for 0.8.0 -> 0.8.2.')) {
    throw new Error(`empty range must print the no-migrations notice:\n${hit.stdout}`);
  }
});

bdd.when('运行 prompt 携带非法版本格式与携带 from 大于 to 两例', (ctx) => {
  const { repo } = ctx.fixtures['playbook仓库'] as StripFixture;
  const malformed = runPrompt(repo, ['--from-version', '0.9', '--to-version', '0.9.0']);
  const reversed = runPrompt(repo, ['--from-version', '0.9.0', '--to-version', '0.8.2']);
  ctx.fixtures['playbook结果'] = { malformed, reversed };
});

bdd.thenStep('均报错且非法格式例的错误信息含 x.y.z 格式提示', (ctx) => {
  const { malformed, reversed } = ctx.fixtures['playbook结果'] as {
    malformed: RunResult;
    reversed: RunResult;
  };
  if (malformed.code === 0) throw new Error('malformed version must fail');
  if (!`${malformed.stderr}${malformed.stdout}`.includes('x.y.z')) {
    throw new Error(`malformed-version error must hint the x.y.z format:\n${malformed.stderr}`);
  }
  if (reversed.code === 0) throw new Error('reversed range must fail');
});

bdd.when(
  '运行 project migrate prompt --version-expr "0.7.5->0.8.0" 与其再同给 --from-version 0.7.5 一例',
  (ctx) => {
    const { repo } = ctx.fixtures['playbook仓库'] as StripFixture;
    const legacy = runPrompt(repo, ['--version-expr', '0.7.5->0.8.0']);
    const conflict = runPrompt(repo, ['--version-expr', '0.7.5->0.8.0', '--from-version', '0.7.5']);
    ctx.fixtures['playbook结果'] = { legacy, conflict };
  },
);
