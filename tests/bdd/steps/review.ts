// Domain step definitions: review-freeze 能力 — 覆盖 r23/r25(review
// 五类信号与 criticalCount 退出码一致、freeze → thaw 回置)与 r33
// (review --capability 过滤:locked/validate 保持全局)。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bdd } from '../runner.ts';
import { CLI, type CliResult, type TempRepo, makeTempRepo, runCli } from './shared.ts';

// ---------------------------------------------------------------------------
// review-freeze capability — live CLI review + freeze → thaw
// ---------------------------------------------------------------------------

bdd.when('运行 review', (ctx) => {
  const proc = runCli(['review', '--json']);
  const out = proc.stdout ?? '';
  try {
    const parsed = JSON.parse(out) as {
      signals: { kind: string }[];
      summary: Record<string, number>;
    };
    const kinds = new Set(parsed.signals.map((s) => s.kind));
    ctx.fixtures['review'] = {
      kinds,
      summary: parsed.summary,
      exitCode: proc.status ?? 1,
    };
  } catch (error) {
    throw new Error(`review --json invalid: ${(error as Error).message}\n${out.slice(0, 300)}`, {
      cause: error,
    });
  }
});

bdd.thenStep('signals 覆盖三种 kind', (ctx) => {
  const kinds = (ctx.fixtures['review'] as { kinds: Set<string> }).kinds;
  for (const kind of ['unbound', 'locked', 'validate']) {
    if (!kinds.has(kind)) throw new Error(`missing signal kind: ${kind}`);
  }
});

bdd.thenStep('summary 含 criticalCount 与 warningCount', (ctx) => {
  const summary = (ctx.fixtures['review'] as { summary: Record<string, number> }).summary;
  if (typeof summary['criticalCount'] !== 'number' || typeof summary['warningCount'] !== 'number') {
    throw new TypeError(`summary missing counts: ${JSON.stringify(summary)}`);
  }
});

bdd.given('一个含已归档目录的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const archiveDir = join(repo.root, 'llmanspec', 'changes', 'archive');
  mkdirSync(join(archiveDir, '2026-01-01-old-demo'), { recursive: true });
  writeFileSync(join(archiveDir, '2026-01-01-old-demo', 'proposal.md'), '# frozen demo\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'archive dir']);
  ctx.fixtures['冻结仓库'] = { root: repo.root, repo };
});

bdd.when('运行 freeze 后再 thaw 回置该目录', (ctx) => {
  const repo = (ctx.fixtures['冻结仓库'] as { repo: TempRepo }).repo;
  const freeze = repo.run('bun', [CLI, 'freeze', '--before', '2026-02-01']);
  if (freeze.code !== 0) {
    throw new Error(`freeze failed:\n${freeze.stdout}`);
  }
  const thaw = repo.run('bun', [CLI, 'thaw', '--change', '2026-01-01-old-demo']);
  ctx.fixtures['thaw结果'] = {
    exitCode: thaw.code,
    stdout: thaw.stdout,
  } satisfies CliResult;
});

bdd.thenStep('目录完整回到 changes/archive 下', (ctx) => {
  const repo = (ctx.fixtures['冻结仓库'] as { repo: TempRepo }).repo;
  if (!existsSync(join(repo.root, 'llmanspec/changes/archive/2026-01-01-old-demo/proposal.md'))) {
    throw new Error('thawed dir missing proposal.md');
  }
});

bdd.thenStep('内容与冻结前一致', (ctx) => {
  const repo = (ctx.fixtures['冻结仓库'] as { repo: TempRepo }).repo;
  const content = readFileSync(
    join(repo.root, 'llmanspec/changes/archive/2026-01-01-old-demo/proposal.md'),
    'utf8',
  );
  if (!content.includes('# frozen demo')) throw new Error(`content drifted: ${content}`);
});

bdd.thenStep('退出码与 criticalCount 一致', (ctx) => {
  const review = ctx.fixtures['review'] as
    | {
        exitCode: number;
        summary: { criticalCount: number };
      }
    | undefined;
  if (!review) throw new Error('no review fixture');
  const expected = review.summary.criticalCount > 0 ? 1 : 0;
  if (review.exitCode !== expected) {
    throw new Error(
      `exit ${review.exitCode} inconsistent with criticalCount ${review.summary.criticalCount}`,
    );
  }
});

// ---------------------------------------------------------------------------
// r33 — review --capability filter (acceptance)
// ---------------------------------------------------------------------------

interface ReviewFilterResult {
  signals: { kind: string; capability: string }[];
  capability?: string;
}

bdd.when('运行 review --json 并限定单一 capability', (ctx) => {
  // Pick the probe capability from the live tree so the step survives renames.
  const full = runCli(['review', '--json']);
  let capability = '';
  let signals: { kind: string; capability: string }[] = [];
  try {
    const all = (JSON.parse(full.stdout ?? '{}') as ReviewFilterResult).signals ?? [];
    capability = all.find((signal) => signal.kind === 'unbound')?.capability ?? '';
    if (capability !== '') {
      const proc = runCli(['review', '--json', '--capability', capability]);
      signals = (JSON.parse(proc.stdout ?? '{}') as ReviewFilterResult).signals ?? [];
    }
  } catch {
    // leave empty — the then-step will fail with a clear message
  }
  ctx.fixtures['review过滤'] = { signals, capability };
});

bdd.thenStep('unbound 信号仅含该 capability 且 locked 与 validate 保持全局', (ctx) => {
  const { signals, capability } = ctx.fixtures['review过滤'] as ReviewFilterResult;
  if (!capability) throw new Error('no unbound capability found for the filter probe');
  const perCap = signals.filter((s) => s.kind === 'unbound');
  if (perCap.length === 0) throw new Error('no per-capability signals emitted');
  const strangers = perCap.filter((s) => s.capability !== capability);
  if (strangers.length > 0) {
    throw new Error(`filter leaked other capabilities: ${JSON.stringify(strangers)}`);
  }
  if (!signals.some((s) => s.kind === 'locked')) throw new Error('locked signal missing');
  if (!signals.some((s) => s.kind === 'validate')) throw new Error('validate signal missing');
});

// ---------------------------------------------------------------------------
// r23/r25 补强 — review --export-html 自包含报告(acceptance);thaw 未知名
// 报错并列出可用条目(acceptance)。独立 fixture 与命名。
// ---------------------------------------------------------------------------

bdd.when('运行 review --export-html 到 {path}', (ctx, relPath: string) => {
  // 输出到 TMPDIR,避免在仓库工作树留下待清理产物(oxfmt/卫生面)。
  // 每次用独立临时目录,并发运行不互相覆盖同名文件。
  const outPath = join(mkdtempSync(join(tmpdir(), 'llman-review-export-')), 'report.html');
  const proc = runCli(['review', '--export-html', outPath]);
  ctx.fixtures['导出HTML'] = { status: proc.status ?? 1, path: outPath };
});

bdd.thenStep('导出 HTML 报告存在且自包含', (ctx) => {
  const { path } = ctx.fixtures['导出HTML'] as { status: number; path: string };
  // 文件必须产出;退出码仍随 criticalCount 语义(与本步骤无关)。
  if (!existsSync(path)) throw new Error(`exported HTML missing: ${path}`);
  const html = readFileSync(path, 'utf8');
  if (!html.includes('<!DOCTYPE html') && !html.includes('<html')) {
    throw new Error(`exported file is not HTML:\n${html.slice(0, 200)}`);
  }
  if (html.includes('src=') && !html.includes('data:')) {
    throw new Error('exported HTML must be self-contained (no external src)');
  }
});

bdd.given('一个含冻结归档条目与冷备的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const archiveDir = join(repo.root, 'llmanspec', 'changes', 'archive');
  mkdirSync(join(archiveDir, '2026-01-01-old-demo'), { recursive: true });
  writeFileSync(join(archiveDir, '2026-01-01-old-demo', 'proposal.md'), '# frozen demo\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'archive dir']);
  const freeze = repo.run('bun', [CLI, 'freeze', '--before', '2026-02-01']);
  if (freeze.code !== 0) throw new Error(`freeze setup failed:\n${freeze.stdout}`);
  ctx.fixtures['冻结仓库'] = { root: repo.root, repo };
});

bdd.when('运行 thaw --change "{name}"', (ctx, name: string) => {
  const repo = (ctx.fixtures['冻结仓库'] as { repo: TempRepo }).repo;
  const thaw = repo.run('bun', [CLI, 'thaw', '--change', name]);
  ctx.fixtures['thaw结果'] = {
    exitCode: thaw.code,
    stdout: thaw.stdout,
    stderr: thaw.stderr,
  } satisfies CliResult;
});

bdd.thenStep('thaw 未知名报错并列出可用条目', (ctx) => {
  const r = ctx.fixtures['thaw结果'] as CliResult;
  const out = `${r.stdout}${r.stderr ?? ''}`;
  if (r.exitCode === 0) throw new Error('thaw of an unknown change must fail');
  if (!out.includes('archived change(s) not found') && !out.includes('available')) {
    throw new Error(`unknown-name error must list availability:\n${out}`);
  }
  if (!out.includes('2026-01-01-old-demo')) {
    throw new Error(`available entries must be listed:\n${out}`);
  }
});

// ---------------------------------------------------------------------------
// fix-review-sweep-path — review sweep 与 validate --all 同判定(r23)
// ---------------------------------------------------------------------------

bdd.given('一个已初始化且 specs 合法的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  ctx.fixtures['sweep一致仓库'] = { root: repo.root, repo };
});

bdd.when('运行 review --json 与 validate --all', (ctx) => {
  const { repo } = ctx.fixtures['sweep一致仓库'] as { root: string; repo: TempRepo };
  const review = repo.run('bun', [CLI, 'review', '--json']);
  const validate = repo.run('bun', [CLI, 'validate', '--all']);
  let validateSignalFails = -1;
  try {
    const parsed = JSON.parse(review.stdout ?? '{}') as {
      signals: { kind: string; count: number }[];
    };
    validateSignalFails = parsed.signals.find((s) => s.kind === 'validate')?.count ?? -1;
  } catch {
    validateSignalFails = -1;
  }
  ctx.fixtures['sweep一致结果'] = {
    reviewCode: review.code,
    validateCode: validate.code,
    validateSignalFails,
    reviewOut: `${review.stdout ?? ''}${review.stderr ?? ''}`,
  };
});

bdd.thenStep('review 退出码 0 且 validate 信号无 FAIL', (ctx) => {
  const r = ctx.fixtures['sweep一致结果'] as {
    reviewCode: number;
    validateSignalFails: number;
    reviewOut: string;
  };
  if (r.reviewCode !== 0) {
    throw new Error(`review must exit 0 on a legal tree (sweep consistency):\n${r.reviewOut}`);
  }
  if (r.validateSignalFails !== 0) {
    throw new Error(
      `validate signal must report 0 sweep FAILs (consistent with validate --all), got ${r.validateSignalFails}`,
    );
  }
});

bdd.thenStep('validate --all 退出码 0', (ctx) => {
  const r = ctx.fixtures['sweep一致结果'] as { validateCode: number };
  if (r.validateCode !== 0) throw new Error('validate --all must exit 0 on the same tree');
});
