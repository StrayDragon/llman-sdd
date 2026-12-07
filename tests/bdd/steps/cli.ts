import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { bdd } from '../runner.ts';
import { CLI, REPO_ROOT, makeTempRepo, runCli as spawnCli, seedChange } from './shared.ts';

interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[], root: string = REPO_ROOT): CliRun {
  const proc = spawnCli(args, root);
  return { code: proc.status ?? 1, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
}

/** Record a CLI result under both this module's key and the smoke `命令结果` key. */
function recordResult(ctx: { fixtures: Record<string, unknown> }, r: CliRun): void {
  ctx.fixtures['cli结果'] = r;
  ctx.fixtures['命令结果'] = { code: r.code, stdout: r.stdout };
}

function runBoth(a: CliRun, b: CliRun): CliRun {
  return {
    code: Math.max(a.code, b.code),
    stdout: `${a.stdout}\n${b.stdout}`,
    stderr: `${a.stderr}${b.stderr}`,
  };
}

bdd.thenStep('两输出均为单行 JSON 且可被 JSON.parse', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  for (const line of r.stdout.trim().split('\n')) {
    if (line.trim() === '') continue;
    if (line.includes('\n')) throw new Error(`not single-line: ${line}`);
    try {
      JSON.parse(line);
    } catch (error) {
      throw new Error(`output is not parseable JSON: ${line}\n${(error as Error).message}`, {
        cause: error,
      });
    }
  }
});

bdd.when('运行 CLI 的未知命令 {command}', (ctx, command) => {
  recordResult(ctx, runCli([command]));
});

bdd.when('运行 CLI 触发一个域错误(如指向不存在的 change)', (ctx) => {
  recordResult(ctx, runCli(['show', 'no-such-change-id']));
});

bdd.thenStep('stderr 以 "{prefix}" 开头且不含 "Error: error:"', (ctx, prefix) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (!r.stderr.startsWith(prefix)) {
    throw new Error(`stderr does not start with "${prefix}": ${JSON.stringify(r.stderr)}`);
  }
  if (r.stderr.includes('Error: error:')) {
    throw new Error(`stderr has a doubled "Error: error:" prefix: ${JSON.stringify(r.stderr)}`);
  }
});

bdd.when('运行 show 该 change --output compact-json', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string } | undefined)?.root ?? REPO_ROOT;
  ctx.fixtures['cli结果'] = runCli(['show', 'live-change', '--output', 'compact-json'], root);
});

bdd.when('运行 review --compact-json 与 review --output compact-json', (ctx) => {
  const a = runCli(['review', '--compact-json']);
  const b = runCli(['review', '--output', 'compact-json']);
  ctx.fixtures['cli结果'] = runBoth(a, b);
});

bdd.when('运行 CLI 任意命令并附加该兼容旗标', (ctx) => {
  const legacyFlag = ['--no-', 'interactive'].join('');
  recordResult(ctx, runCli(['list', legacyFlag]));
});

bdd.thenStep('报 unknown option 且退出码为 2', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (r.code !== 2 || !r.stderr.toLowerCase().includes('unknown option')) {
    throw new Error(
      `expected unknown option with exit 2, got code=${r.code} stderr=${JSON.stringify(r.stderr)}`,
    );
  }
});

bdd.thenStep('输出恰为单行且可被 JSON.parse', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  const trimmed = r.stdout.trim();
  if (trimmed.includes('\n')) throw new Error(`expected single-line output:\n${r.stdout}`);
  try {
    JSON.parse(trimmed);
  } catch (error) {
    throw new Error(`output is not parseable JSON: ${trimmed}\n${(error as Error).message}`, {
      cause: error,
    });
  }
});

bdd.when('运行 CLI 不带任何子命令与参数', (ctx) => {
  recordResult(ctx, runCli([]));
});

bdd.when('运行 CLI 的 change 分组不带子命令', (ctx) => {
  recordResult(ctx, runCli(['change']));
});

bdd.when('运行 CLI 的 studio 分组不带子命令', (ctx) => {
  recordResult(ctx, runCli(['studio']));
});

bdd.when('运行 CLI 的 theorem 分组不带子命令', (ctx) => {
  recordResult(ctx, runCli(['theorem']));
});

bdd.given('一个含活跃 change alpha-fix 与 beta-fix 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'alpha-fix');
  seedChange(repo, 'beta-fix');
  ctx.fixtures['工作区'] = { root: repo.root };
});

bdd.when('运行 show nonexist', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string }).root;
  recordResult(ctx, runCli(['show', 'nonexist'], root));
});

bdd.thenStep('stderr 含 "change not found: nonexist" 且含 "Available:" 且退出码为 1', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (
    r.code !== 1 ||
    !r.stderr.includes('change not found: nonexist') ||
    !r.stderr.includes('Available:')
  ) {
    throw new Error(
      `expected not-found with Available, got ${r.code}: ${JSON.stringify(r.stderr)}`,
    );
  }
});

bdd.thenStep('stderr 含 "Usage:" 且不含空的 Error 行', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (!r.stderr.includes('Usage:')) {
    throw new Error(`stderr missing Usage: ${JSON.stringify(r.stderr)}`);
  }
  if (/(?:^|\n)Error:\s*$/mu.test(r.stderr)) {
    throw new Error(`stderr has empty Error line: ${JSON.stringify(r.stderr)}`);
  }
});

bdd.when('运行 show 不带 change id 参数', (ctx) => {
  recordResult(ctx, runCli(['show']));
});

bdd.when('运行 list --compact-json --output human', (ctx) => {
  recordResult(ctx, runCli(['list', '--compact-json', '--output', 'human']));
});

bdd.thenStep('stdout 含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (!r.stdout.includes(text)) {
    throw new Error(`stdout must contain "${text}": ${JSON.stringify(r.stdout)}`);
  }
});

bdd.thenStep('stderr 含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (!r.stderr.includes(text)) {
    throw new Error(`stderr must contain "${text}": ${JSON.stringify(r.stderr)}`);
  }
});

bdd.thenStep('stderr 含 "{text}" 且不含 "{absent}"', (ctx, text: string, absent: string) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (!r.stderr.includes(text)) {
    throw new Error(`stderr must contain "${text}": ${JSON.stringify(r.stderr)}`);
  }
  if (r.stderr.includes(absent)) {
    throw new Error(`stderr must not contain "${absent}": ${JSON.stringify(r.stderr)}`);
  }
});

bdd.thenStep('stdout 不含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (r.stdout.includes(text)) {
    throw new Error(`stdout must not contain "${text}": ${JSON.stringify(r.stdout)}`);
  }
});

bdd.when('在子进程中 import CLI 入口模块', (ctx) => {
  const entry = pathToFileURL(CLI).href;
  const script = `import(${JSON.stringify(entry)}).then(() => console.log('imported'))`;
  const proc = spawnSync('bun', ['-e', script], { cwd: REPO_ROOT, encoding: 'utf8' });
  recordResult(ctx, {
    code: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
  });
});

function workspaceRoot(ctx: { fixtures: Record<string, unknown> }): string {
  return (ctx.fixtures['工作区'] as { root: string } | undefined)?.root ?? REPO_ROOT;
}

bdd.given('一个含活跃 change 与 specs 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'live-change', { commit: 'seed live change' });
  ctx.fixtures['工作区'] = { root: repo.root };
});

bdd.when('分别在该仓库根与其子目录运行 list --json', (ctx) => {
  const root = workspaceRoot(ctx);
  const sub = join(root, 'nested');
  mkdirSync(sub, { recursive: true });
  ctx.fixtures['根发现对照'] = {
    root: runCli(['list', '--json'], root),
    sub: runCli(['list', '--json'], sub),
  };
});

bdd.when('在该仓库的子目录运行 list --json', (ctx) => {
  const root = workspaceRoot(ctx);
  const sub = join(root, 'nested');
  mkdirSync(sub, { recursive: true });
  ctx.fixtures['根发现对照'] = {
    root: runCli(['list', '--json'], root),
    sub: runCli(['list', '--json'], sub),
  };
});

bdd.when('在仓库外的临时目录以 --directory 指向该仓库运行 list --json', (ctx) => {
  const root = workspaceRoot(ctx);
  const outside = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-outside-'));
  ctx.fixtures['根发现对照'] = {
    root: runCli(['list', '--json'], root),
    sub: runCli(['list', '--json', '--directory', root], outside),
  };
});

bdd.thenStep('两次输出逐字节一致', (ctx) => {
  const pair = ctx.fixtures['根发现对照'] as { root: CliRun; sub: CliRun };
  if (pair.root.code !== 0 || pair.sub.code !== 0) {
    throw new Error(
      `list must succeed in both cwds: root=${pair.root.code} sub=${pair.sub.code} ${pair.sub.stderr}`,
    );
  }
  if (pair.root.stdout !== pair.sub.stdout) {
    throw new Error(
      `list output differs by cwd:\nroot=${JSON.stringify(pair.root.stdout)}\nsub =${JSON.stringify(pair.sub.stdout)}`,
    );
  }
});

bdd.thenStep('输出含该 change 且与仓库根运行结果一致', (ctx) => {
  const pair = ctx.fixtures['根发现对照'] as { root: CliRun; sub: CliRun };
  if (!pair.sub.stdout.includes('live-change')) {
    throw new Error(`expected live-change in output: ${JSON.stringify(pair.sub.stdout)}`);
  }
  if (pair.root.stdout !== pair.sub.stdout) {
    throw new Error(
      `output differs from repo-root run:\nroot=${JSON.stringify(pair.root.stdout)}\nsub =${JSON.stringify(pair.sub.stdout)}`,
    );
  }
});

bdd.when('在该目录运行 list', (ctx) => {
  const { root } = ctx.fixtures['空目录工作区'] as { root: string };
  recordResult(ctx, runCli(['list'], root));
});

bdd.when('运行 change new demo-jit-hint', (ctx) => {
  const { root } = ctx.fixtures['dryrun工作区'] as { root: string };
  recordResult(ctx, runCli(['change', 'new', 'demo-jit-hint'], root));
});

bdd.thenStep('stderr 含 "next:" 且含 "change start demo-jit-hint"', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (
    r.code !== 0 ||
    !r.stderr.includes('[hint] next:') ||
    !r.stderr.includes('change start demo-jit-hint')
  ) {
    throw new Error(
      `expected JIT [hint] next: on stderr, got code=${r.code} stderr=${JSON.stringify(r.stderr)}`,
    );
  }
});

bdd.when('以 json 模式运行 validate --specs', (ctx) => {
  recordResult(ctx, runCli(['validate', '--specs', '--json']));
});

bdd.thenStep('stdout 为合法 JSON 且不含 "next:" 文本行', (ctx) => {
  const r = ctx.fixtures['cli结果'] as CliRun;
  if (r.code !== 0) {
    throw new Error(`validate --specs --json exited ${r.code}: ${r.stderr}`);
  }
  JSON.parse(r.stdout);
  if (r.stdout.includes('next:') || r.stderr.includes('next:')) {
    throw new Error(
      `JSON mode must not emit next: hint; stdout=${JSON.stringify(r.stdout)} stderr=${JSON.stringify(r.stderr)}`,
    );
  }
});
