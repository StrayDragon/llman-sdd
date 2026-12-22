/**
 * 验证域步骤：no-op、completeness/脏 specs WARNING、frontmatter 合法字段门、
 * 孤儿验收 WARNING，全部走 CLI 子进程。
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { discoverSpecs, validateAllSpecs, type DiscoveryIo } from '@llman-sdd/core';

import { bdd } from '../runner.ts';
import { CLI, type TempRepo, makeTempRepo, runCli } from './shared.ts';

interface SpecsDirFixture {
  io: DiscoveryIo;
  specsDir: string;
}

interface ValidateResult {
  failed: boolean;
  lines: string[];
}

bdd.given('一个含缺 @req 与重复 req_id 缺陷的 specs 目录', (ctx) => {
  const files: Record<string, string> = {
    'llmanspec/specs/noreq.feature': `# language: zh-CN\n# capability: noreq\n# purpose: p\n# scope: llmanspec/\n\n功能: noreq\n\n  规则: 缺句柄\n    系统 MUST x\n`,
    'llmanspec/specs/dupa.feature': `# language: zh-CN\n# capability: dupa\n# purpose: p\n# scope: llmanspec/\n\n功能: dupa\n\n  @req:r20\n  规则: ok\n    系统 MUST x\n`,
    'llmanspec/specs/dupb.feature': `# language: zh-CN\n# capability: dupb\n# purpose: p\n# scope: llmanspec/\n\n功能: dupb\n\n  @req:r20\n  规则: ok\n    系统 MUST x\n`,
  };
  const io: DiscoveryIo = {
    exists: (p) => p.startsWith('llmanspec/'),
    isDirectory: (p) => p === 'llmanspec/' || p === 'llmanspec/specs' || p === 'llmanspec/specs/',
    listDir: (p) => {
      const names = Object.keys(files).map((f) => f.slice('llmanspec/specs/'.length));
      return p === 'llmanspec/specs' || p === 'llmanspec/specs/' ? names : [];
    },
    readText: (p) => files[p] ?? '',
  };
  ctx.fixtures['缺陷目录'] = { io, specsDir: 'llmanspec/specs' };
});

bdd.when('运行 specs 校验', (ctx) => {
  const fixture = ctx.fixtures['缺陷目录'] as SpecsDirFixture | undefined;
  if (!fixture) throw new Error('no specs-dir fixture — did the 假如 step run?');
  const entries = discoverSpecs(fixture.specsDir, fixture.io);
  const report = validateAllSpecs(entries);
  ctx.fixtures['校验结果'] = { failed: report.failed, lines: report.lines };
});

bdd.thenStep('FAIL 集合恰为缺 @req 与重复 req_id 涉事的 capability', (ctx) => {
  const result = ctx.fixtures['校验结果'] as ValidateResult | undefined;
  const failCaps = (result?.lines ?? [])
    .filter((l) => l.startsWith('失败 spec/'))
    .map((l) => l.slice('失败 spec/'.length))
    .toSorted();
  const expected = ['dupa', 'dupb', 'noreq'].toSorted();
  if (JSON.stringify(failCaps) !== JSON.stringify(expected)) {
    throw new Error(
      `FAIL set must be exactly ${expected.join(', ')} (缺 @req + 重复 req_id 涉事 capability), got: ${failCaps.join(', ')}`,
    );
  }
});

bdd.given('一个单 capability 文件内两条规则挂同一 @req 的 specs 目录', (ctx) => {
  const files: Record<string, string> = {
    'llmanspec/specs/dupsame.feature': `# language: zh-CN\n# capability: dupsame\n# purpose: p\n# scope: llmanspec/\n\n功能: dupsame\n\n  @req:r21\n  规则: 甲\n    系统 MUST x\n\n  @req:r21\n  规则: 乙\n    系统 MUST y\n`,
  };
  const io: DiscoveryIo = {
    exists: (p) => p.startsWith('llmanspec/'),
    isDirectory: (p) => p === 'llmanspec/' || p === 'llmanspec/specs' || p === 'llmanspec/specs/',
    listDir: (p) => {
      const names = Object.keys(files).map((f) => f.slice('llmanspec/specs/'.length));
      return p === 'llmanspec/specs' || p === 'llmanspec/specs/' ? names : [];
    },
    readText: (p) => files[p] ?? '',
  };
  ctx.fixtures['缺陷目录'] = { io, specsDir: 'llmanspec/specs' };
});

bdd.thenStep('FAIL 集合恰为该 capability', (ctx) => {
  const result = ctx.fixtures['校验结果'] as ValidateResult | undefined;
  const failCaps = (result?.lines ?? [])
    .filter((l) => l.startsWith('失败 spec/'))
    .map((l) => l.slice('失败 spec/'.length));
  if (JSON.stringify(failCaps) !== JSON.stringify(['dupsame'])) {
    throw new Error(
      `FAIL set must be exactly dupsame (同文件重复 req_id 涉事 capability), got: ${failCaps.join(', ')}`,
    );
  }
});

bdd.thenStep('退出码非零', (ctx) => {
  const cli = ctx.fixtures['validate结果'] as { code: number } | undefined;
  if (cli !== undefined) {
    if (cli.code === 0) throw new Error('expected a non-zero exit code');
    return;
  }
  const result = ctx.fixtures['校验结果'] as ValidateResult | undefined;
  if (!result?.failed) throw new Error('expected validation to fail');
});

bdd.given('一个含 specs 与已绑定 change 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-val';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'draft']);
  ctx.fixtures['validate仓库'] = { root: repo.root, repo, id };
});

bdd.when('运行 validate --stage full 指向 draft 阶段 change', (ctx) => {
  const { root, repo, id } = ctx.fixtures['validate仓库'] as {
    root: string;
    repo: TempRepo;
    id: string;
  };
  const result = repo.run('bun', [CLI, 'validate', id, '--stage', 'full']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('退出码非零且按产物报阶段强制缺失(前代语义)', (ctx) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`stage gate should fail: ${r.stdout}`);
  if (!`${r.stdout}${r.stderr}`.includes('Stage forced to')) {
    throw new Error(`stage gate message missing: ${r.stdout}${r.stderr}`);
  }
});

const harnessSpec = (cap: string, req: string): string =>
  `# language: zh-CN\n# capability: ${cap}\n# purpose: p\n# scope: llmanspec/\n\n功能: ${cap}\n\n  @req:${req}\n  规则: 规则\n    系统 MUST x\n`;

function harnessRepo(opts: { check?: string; dangling?: string }): TempRepo {
  const repo = makeTempRepo();
  rmSync(join(repo.root, 'llmanspec', 'specs', 'sample.feature'));
  writeFileSync(join(repo.root, 'llmanspec', 'specs', 'alpha.feature'), harnessSpec('alpha', 'r7'));
  writeFileSync(join(repo.root, 'llmanspec', 'specs', 'beta.feature'), harnessSpec('beta', 'r8'));
  const specs: string[] = [];
  if (opts.check !== undefined) specs.push(`  check_command: '${opts.check}'`);
  if (opts.dangling !== undefined) specs.push(`  check_dangling_bdd_command: '${opts.dangling}'`);
  const body =
    specs.length === 0
      ? 'schema: spec-driven\n'
      : `schema: spec-driven\nspecs:\n${specs.join('\n')}\n`;
  writeFileSync(join(repo.root, 'llmanspec', 'config.yaml'), body);
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'harness fixture']);
  return repo;
}

bdd.given('一个含两个 capability 且 check_command 按 feature_name 写标记文件的临时仓库', (ctx) => {
  const repo = harnessRepo({ check: 'echo {feature_name} >> .harness.log' });
  ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
});

bdd.given('一个含两个 capability 且 check_command 无占位符并写标记文件的临时仓库', (ctx) => {
  const repo = harnessRepo({ check: 'echo run >> .harness.log' });
  ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
});

bdd.given('一个含两个 capability 且 check_command 以退出码 3 失败的临时仓库', (ctx) => {
  const repo = harnessRepo({ check: 'exit 3' });
  ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
});

bdd.given(
  '一个含两个 capability 且仅 check_dangling_bdd_command 无占位符并写反向标记文件的临时仓库',
  (ctx) => {
    const repo = harnessRepo({ dangling: 'echo run >> .reverse.log' });
    ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
  },
);

bdd.given(
  '一个含两个 capability 且 check_command 与 check_dangling_bdd_command 均无占位符并分别写标记文件的临时仓库',
  (ctx) => {
    const repo = harnessRepo({
      check: 'echo run >> .harness.log',
      dangling: 'echo run >> .reverse.log',
    });
    ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
  },
);

bdd.given(
  '一个含两个 capability 且 check_dangling_bdd_command 以退出码 3 失败的临时仓库',
  (ctx) => {
    const repo = harnessRepo({ dangling: 'exit 3' });
    ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
  },
);

bdd.given(
  '一个含两个 capability 且 check_dangling_bdd_command 无占位符并写反向标记文件的临时仓库',
  (ctx) => {
    const repo = harnessRepo({ dangling: 'echo run >> .reverse.log' });
    ctx.fixtures['validate仓库'] = { repo, id: 'alpha' } satisfies ValidateRepoFixture;
  },
);

bdd.when('运行 validate --specs', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [CLI, 'validate', '--specs']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.when('运行 validate --specs --check', (ctx) => {
  const fixture =
    (ctx.fixtures['验证仓库'] as ValidateRepoFixture | undefined) ??
    (ctx.fixtures['validate仓库'] as ValidateRepoFixture | undefined);
  if (fixture === undefined) throw new Error('no temp repo fixture — did the 假如 step run?');
  const { repo } = fixture;
  const result = repo.run('bun', [CLI, 'validate', '--specs', '--check']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.when('运行 validate --specs --json', (ctx) => {
  const five = ctx.fixtures['transitions四类仓库'] as { repo: TempRepo } | undefined;
  const { repo } = five ?? (ctx.fixtures['validate仓库'] as { repo: TempRepo });
  const result = repo.run('bun', [CLI, 'validate', '--specs', '--json']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.when('运行 validate --specs --check --json', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [CLI, 'validate', '--specs', '--check', '--json']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.when(
  '在设置 LLMAN_SDD_HARNESS_ACTIVE=1 的环境下运行 validate --specs --check --json --include-info',
  (ctx) => {
    const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
    const proc = runCli(['validate', '--specs', '--check', '--json', '--include-info'], repo.root, {
      ...process.env,
      LLMAN_SDD_HARNESS_ACTIVE: '1',
    });
    ctx.fixtures['validate结果'] = {
      code: proc.status ?? 1,
      stdout: proc.stdout ?? '',
      stderr: proc.stderr ?? '',
    };
    ctx.fixtures['命令结果'] = {
      code: proc.status ?? 1,
      stdout: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
    };
  },
);

bdd.when('运行 validate --specs --check --json --include-info', (ctx) => {
  const fixture =
    (ctx.fixtures['验证仓库'] as ValidateRepoFixture | undefined) ??
    (ctx.fixtures['validate仓库'] as ValidateRepoFixture | undefined);
  if (fixture === undefined) throw new Error('no temp repo fixture — did the 假如 step run?');
  const { repo } = fixture;
  const result = repo.run('bun', [
    CLI,
    'validate',
    '--specs',
    '--check',
    '--json',
    '--include-info',
  ]);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.when('运行 review 与 show 任一 capability', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  const review = repo.run('bun', [CLI, 'review', '--json']);
  const show = repo.run('bun', [CLI, 'show', 'alpha', '--type', 'spec', '--output', 'json']);
  ctx.fixtures['validate结果'] = {
    code: review.code === 0 ? show.code : review.code,
    stdout: `${review.stdout}${show.stdout}`,
    stderr: `${review.stderr}${show.stderr}`,
  };
  ctx.fixtures['命令结果'] = {
    code: review.code === 0 ? show.code : review.code,
    stdout: `${review.stdout}${show.stdout}`,
  };
});

const markerLines = (ctx: { fixtures: Record<string, unknown> }): string[] => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  return readFileSync(join(repo.root, '.harness.log'), 'utf8').trim().split('\n').toSorted();
};

bdd.thenStep('标记文件行集合等于全部 capability id', (ctx) => {
  const lines = markerLines(ctx);
  const expected = ['alpha', 'beta'];
  if (JSON.stringify(lines) !== JSON.stringify(expected)) {
    throw new Error(
      `marker lines must equal ${JSON.stringify(expected)}, got ${JSON.stringify(lines)}`,
    );
  }
});

bdd.thenStep('标记文件恰有 1 行', (ctx) => {
  const lines = markerLines(ctx);
  if (lines.length !== 1 || lines[0] === '') {
    throw new Error(`marker file must hold exactly one line, got: ${JSON.stringify(lines)}`);
  }
});

bdd.thenStep('标记文件不存在', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  if (existsSync(join(repo.root, '.harness.log'))) {
    throw new Error('marker file must not exist when the harness did not run');
  }
});

const reverseMarkerLines = (ctx: { fixtures: Record<string, unknown> }): string[] => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  return readFileSync(join(repo.root, '.reverse.log'), 'utf8').trim().split('\n').toSorted();
};

bdd.thenStep('反向标记文件恰有 1 行', (ctx) => {
  const lines = reverseMarkerLines(ctx);
  if (lines.length !== 1 || lines[0] === '') {
    throw new Error(
      `reverse marker file must hold exactly one line, got: ${JSON.stringify(lines)}`,
    );
  }
});

bdd.thenStep('反向标记文件不存在', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  if (existsSync(join(repo.root, '.reverse.log'))) {
    throw new Error('reverse marker file must not exist when the reverse harness did not run');
  }
});

bdd.thenStep('输出不含 "未配置 specs.check_command"', (ctx) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string; stderr: string };
  if (`${r.stdout}${r.stderr}`.includes('未配置 specs.check_command')) {
    throw new Error(`output must not contain 未配置 specs.check_command: ${r.stdout}${r.stderr}`);
  }
});

bdd.thenStep('stderr 含 "{text}" 的人类可读提示且退出码为 0', (ctx, text: string) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string; stderr: string };
  if (r.code !== 0) throw new Error(`validate must exit 0, got ${r.code}: ${r.stderr}`);
  if (!r.stderr.includes(text)) {
    throw new Error(`stderr must contain "${text}", got: ${r.stderr}`);
  }
});

bdd.thenStep('每个 spec 条目 valid 为 false 且含 "{text}" 的 ERROR', (ctx, text: string) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string; stderr: string };
  const parsed = JSON.parse(r.stdout) as {
    items: { id: string; valid: boolean; issues: { level: string; message: string }[] }[];
  };
  if (parsed.items.length === 0) throw new Error(`no spec items in: ${r.stdout}`);
  for (const item of parsed.items) {
    if (item.valid) throw new Error(`spec ${item.id} must be invalid: ${r.stdout}`);
    const hit = item.issues.find((x) => x.level === 'ERROR' && x.message.includes(text));
    if (hit === undefined) {
      throw new Error(
        `spec ${item.id} lacks ERROR containing "${text}": ${JSON.stringify(item.issues)}`,
      );
    }
  }
});

bdd.thenStep('输出含 "{text}" 的 INFO', (ctx, text: string) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string; stderr: string };
  const parsed = JSON.parse(r.stdout) as {
    items: { issues: { level: string; message: string }[] }[];
  };
  const hit = parsed.items
    .flatMap((i) => i.issues)
    .find((x) => x.level === 'INFO' && x.message.includes(text));
  if (hit === undefined) {
    throw new Error(`no INFO issue containing "${text}" in: ${r.stdout}`);
  }
});

bdd.thenStep('help 文案说明缺省跳过 harness 且 --check 显式执行', (ctx) => {
  const out = (ctx.fixtures['命令结果'] as { stdout: string }).stdout;
  if (!out.includes('run the spec check') || !out.includes('default skips')) {
    throw new Error(`help text must state opt-in --check + default skip:\n${out}`);
  }
});

bdd.given('一个含 pending 规则的有效 spec 工作区', (ctx) => {
  const repo = makeTempRepo();
  mkdirSync(join(repo.root, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'auth.feature'),
    '# language: zh-CN\n# capability: auth\n# purpose: p\n# scope: llmanspec/\n\n功能: auth\n\n  @req:r2\n  规则: 规则\n    系统 MUST x\n',
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init']);
  ctx.fixtures['info仓库'] = repo;
});

bdd.when('运行 validate --all --json 与 validate --all --json --include-info', (ctx) => {
  const repo = ctx.fixtures['info仓库'] as TempRepo;
  const def = repo.run('bun', [CLI, 'validate', '--all', '--json']);
  const full = repo.run('bun', [CLI, 'validate', '--all', '--json', '--include-info']);
  ctx.fixtures['info两态'] = {
    def: { code: def.code, stdout: def.stdout },
    full: { code: full.code, stdout: full.stdout },
  };
});

interface InfoValidateRun {
  code: number;
  stdout: string;
}

bdd.thenStep('缺省输出不含 INFO 级 issue 且 include-info 输出含 INFO 级 issue', (ctx) => {
  const { def, full } = ctx.fixtures['info两态'] as {
    def: InfoValidateRun;
    full: InfoValidateRun;
  };
  const parse = (r: InfoValidateRun): { level: string; id: string }[] => {
    const d = JSON.parse(r.stdout) as {
      items: { id: string; issues: { level: string }[] }[];
    };
    return d.items.flatMap((i) => i.issues.map((issue) => ({ level: issue.level, id: i.id })));
  };
  const defIssues = parse(def);
  const fullIssues = parse(full);
  if (defIssues.some((i) => i.level === 'INFO')) {
    throw new Error(`default output must drop INFO issues: ${def.stdout}`);
  }
  if (!fullIssues.some((i) => i.level === 'INFO')) {
    throw new Error(`--include-info must keep INFO issues: ${full.stdout}`);
  }
});

bdd.thenStep('两次运行的 valid 判定与退出码一致', (ctx) => {
  const { def, full } = ctx.fixtures['info两态'] as {
    def: InfoValidateRun;
    full: InfoValidateRun;
  };
  const validOf = (r: InfoValidateRun): unknown =>
    (JSON.parse(r.stdout) as { items: { id: string; valid: boolean }[] }).items.map((i) => [
      i.id,
      i.valid,
    ]);
  if (JSON.stringify(validOf(def)) !== JSON.stringify(validOf(full))) {
    throw new Error('valid verdicts diverged between default and --include-info runs');
  }
  if (def.code !== full.code) {
    throw new Error(`exit codes diverged: ${def.code} vs ${full.code}`);
  }
});

interface ValidateRepoFixture {
  repo: TempRepo;
  id: string;
}

const gitCommit = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm'];

/** Combined-output CLI run against a temp repo. */
function runCliCombined(repo: TempRepo, args: string[]): { code: number; stdout: string } {
  const r = repo.run('bun', [CLI, ...args]);
  return { code: r.code, stdout: `${r.stdout}${r.stderr}` };
}

const requireValidateRepo = (ctx: { fixtures: Record<string, unknown> }): ValidateRepoFixture => {
  const fixture = ctx.fixtures['验证仓库'] as ValidateRepoFixture | undefined;
  if (!fixture) throw new Error('no temp repo fixture — did the 假如 step run?');
  return fixture;
};

bdd.given('一个含种子缺陷 spec 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'broken.feature'),
    '# language: zh-CN\n# capability: broken\n# purpose: p\n# scope: llmanspec/\n\n功能: broken\n\n  规则: 缺句柄\n    系统 MUST x\n',
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'seed defect']);
  ctx.fixtures['验证仓库'] = { repo, id: 'broken' } satisfies ValidateRepoFixture;
});

bdd.when('在该仓库运行 validate --specs --output human', (ctx) => {
  const { repo } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', '--specs', '--output', 'human']);
});

bdd.given('一个含有效 specs 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  ctx.fixtures['验证仓库'] = { repo, id: 'sample' } satisfies ValidateRepoFixture;
});

bdd.when('运行 validate --help', (ctx) => {
  const fixture =
    (ctx.fixtures['验证仓库'] as ValidateRepoFixture | undefined) ??
    (ctx.fixtures['validate仓库'] as ValidateRepoFixture | undefined);
  if (fixture === undefined) throw new Error('no temp repo fixture — did the 假如 step run?');
  ctx.fixtures['命令结果'] = runCliCombined(fixture.repo, ['validate', '--help']);
});

// r63 — completeness WARNING (full-not-landed, skill guidance) + workspace-level
// dirty live specs WARNING on the default branch. JSON mode is the observation
// seam: single-item human output stays silent for valid items, so the WARNING
bdd.given('一个 stage=full 已绑定但 specs 未 landed 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-landed';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  writeFileSync(join(dir, 'design.md'), '# design\n');
  writeFileSync(join(dir, 'tasks.md'), '# Tasks\n- [x] done\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.when('对该 change 运行 validate --json', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id, '--json']);
});

// 审计:同上(change 域单目标,--strict 只升级 WARNING)
bdd.when('对该 change 运行 validate --json --strict', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id, '--json', '--strict']);
});

bdd.thenStep('specs not landed 条目级别为 ERROR 且退出码非零', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  if (r.code === 0) throw new Error(`--strict run must exit non-zero: ${r.stdout}`);
  const hit = requireIssues(ctx).find((x) => x.message.includes('specs not landed'));
  if (hit === undefined) throw new Error(`specs not landed entry missing: ${r.stdout}`);
  if (hit.level !== 'ERROR') {
    throw new Error(`--strict must escalate the entry to ERROR, got ${hit.level}`);
  }
});

const requireIssues = (ctx: {
  fixtures: Record<string, unknown>;
}): { level: string; path: string; message: string }[] => {
  const r = ctx.fixtures['命令结果'] as { stdout: string };
  let text = r.stdout;
  const trimmed = text.replace(/\nError: 校验失败\s*$/u, '');
  if (trimmed.trim() !== '') text = trimmed;
  const parsed = JSON.parse(text) as {
    items: { issues: { level: string; path: string; message: string }[] }[];
  };
  return parsed.items.flatMap((i) => i.issues);
};

bdd.thenStep('输出含 specs not landed WARNING 且带 llman-sdd-specs 引导', (ctx) => {
  const hit = requireIssues(ctx).find((x) => x.message.includes('specs not landed'));
  if (!hit) {
    throw new Error(`specs-not-landed WARNING missing:\n${JSON.stringify(requireIssues(ctx))}`);
  }
  if (hit.level !== 'WARNING') throw new Error(`expected WARNING, got ${hit.level}`);
  if (!hit.message.includes('llman-sdd-specs')) {
    throw new Error(`specs skill guidance missing:\n${hit.message}`);
  }
});

bdd.thenStep('不建议重跑 change start', (ctx) => {
  const hit = requireIssues(ctx).find((x) => x.message.includes('specs not landed'));
  if (!hit?.message.includes('do NOT re-run change start')) {
    throw new Error(`anti-guidance against re-running change start missing:\n${hit?.message}`);
  }
});

bdd.when('切回默认分支并弄脏 llmanspec/specs 后再次运行 validate', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  repo.run('git', ['switch', 'main']);
  const specPath = join(repo.root, 'llmanspec', 'specs', 'sample.feature');
  writeFileSync(specPath, `${readFileSync(specPath, 'utf8')}\n# dirty edit\n`);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id, '--output', 'human']);
});

bdd.thenStep('输出含工作区级脏 specs WARNING', (ctx) => {
  const out = (ctx.fixtures['命令结果'] as { stdout: string }).stdout;
  if (!out.includes('live specs dirty on default branch')) {
    throw new Error(`workspace-level dirty-specs WARNING missing:\n${out}`);
  }
});

bdd.given('一个 proposal frontmatter 含未知字段 "{field}" 的临时仓库', (ctx, field) => {
  const repo = makeTempRepo();
  const id = 'demo-fm';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'proposal.md'),
    `---\ndepends_on: []\n${field}: draft\n---\n\n## Why\nx\n`,
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.when('对该 change 运行 validate --output human', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id, '--output', 'human']);
});

bdd.thenStep('输出含未知字段 "{field}" 与合法字段集提示', (ctx, field) => {
  const out = (ctx.fixtures['命令结果'] as { stdout: string }).stdout;
  if (!out.includes(`unknown field '${field}'`)) {
    throw new Error(`unknown-field message for '${field}' missing:\n${out}`);
  }
  if (
    !out.includes('depends_on, blocks, branch, base_branch, base_sha, needs_specs_change, title')
  ) {
    throw new Error(`allowed-field set missing from message:\n${out}`);
  }
});

bdd.when('把 frontmatter 改写为七个合法字段后再次运行 validate', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  writeFileSync(
    join(repo.root, 'llmanspec', 'changes', id, 'proposal.md'),
    '---\ndepends_on: []\nblocks: []\ntitle: demo\nbranch: sdd/demo-fm\nbase_branch: main\nbase_sha: abc\nneeds_specs_change: false\n---\n\n## Why\nx\n',
  );
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id, '--output', 'human']);
});

bdd.given('一个活跃 change 的 proposal frontmatter 无 title 字段的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-title';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.given('一个活跃 change 的 proposal frontmatter 为 title: 空串的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-empty-title';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\ntitle: ""\n---\n\n## Why\nx\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.given('一个经 change new 刚生成骨架的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-skel';
  repo.run('bun', [CLI, 'change', 'new', id]);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.when('对该 change 运行 validate', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id]);
});

bdd.when('对该骨架 change 运行 validate', (ctx) => {
  const { repo, id } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id]);
});

bdd.thenStep('输出含缺 title 的 ERROR 且退出码非零', (ctx) => {
  const { code, stdout } = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  if (code === 0) throw new Error(`validate must fail on missing title:\n${stdout}`);
  if (!stdout.includes("requires a non-empty 'title'")) {
    throw new Error(`title gate message missing:\n${stdout}`);
  }
});

bdd.thenStep('输出含 title 为空的 ERROR', (ctx) => {
  const { stdout } = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  if (!stdout.includes("requires a non-empty 'title'")) {
    throw new Error(`title gate message missing:\n${stdout}`);
  }
});

bdd.thenStep('骨架自带的非空 title 占位通过本门（无 title 相关 ERROR）', (ctx) => {
  const { stdout } = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  if (stdout.includes("requires a non-empty 'title'")) {
    throw new Error(`skeleton must carry a non-empty title placeholder:\n${stdout}`);
  }
});

bdd.thenStep('引导以 specs-landed 门为实现入门且不含 "{text}"', (ctx, text) => {
  const hit = requireIssues(ctx).find((x) => x.message.includes('specs not landed'));
  if (!hit?.message.includes('specs-landed gate')) {
    throw new Error(`specs-landed gate guidance missing:\n${hit?.message}`);
  }
  if (hit.message.includes(text)) {
    throw new Error(`guidance must not contain "${text}":\n${hit.message}`);
  }
});

bdd.when(
  '依次触发非法 change_id.pattern、不存在的 attach --base、detached HEAD 与非绑定分支 finalize 四条失败路径',
  (ctx) => {
    const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
    const id = (ctx.fixtures['change'] as { id: string }).id;
    const outputs: string[] = [];

    const configPath = join(repo.root, 'llmanspec', 'config.yaml');
    writeFileSync(configPath, "schema: spec-driven\nchange_id:\n  pattern: '^zzz$'\n");
    const v = repo.run('bun', [CLI, 'validate', id, '--json']);
    outputs.push(`${v.stdout}${v.stderr}`);
    writeFileSync(configPath, 'schema: spec-driven\n');

    const a = repo.run('bun', [CLI, 'change', 'start', id, '--force', '--base', 'no-such-branch']);
    outputs.push(`${a.stdout}${a.stderr}`);

    repo.run('git', ['checkout', '-q', '--detach']);
    const d = repo.run('bun', [CLI, 'change', 'start', id, '--force']);
    outputs.push(`${d.stdout}${d.stderr}`);

    repo.run('git', ['switch', '-qC', 'other-branch']);
    const f = repo.run('bun', [CLI, 'change', 'archive', id]);
    outputs.push(`${f.stdout}${f.stderr}`);

    ctx.fixtures['四路径输出'] = outputs;
  },
);

bdd.thenStep('四次输出均不含内部需求编号', (ctx) => {
  const outputs = ctx.fixtures['四路径输出'] as string[];
  if (outputs.length !== 4) throw new Error(`expected 4 outputs, got ${outputs.length}`);
  for (const [i, out] of outputs.entries()) {
    if (
      /\((?:[a-z-]+ )?r\d+[^)]*\)/u.test(out) ||
      /\b(?:sdd-workflow|spec-format|predecessor) r\d+\b/u.test(out)
    ) {
      throw new Error(`output ${i + 1} leaks internal requirement ids:\n${out}`);
    }
  }
});

bdd.thenStep(
  'detached HEAD 与非绑定分支的报错分别含 "{a}" 与 "{b}"',
  (ctx, a: string, b: string) => {
    const outputs = ctx.fixtures['四路径输出'] as string[];
    const detached = outputs[2] ?? '';
    const wrongBranch = outputs[3] ?? '';
    if (!detached.includes(a)) {
      throw new Error(`detached-HEAD output must contain "${a}":\n${detached}`);
    }
    if (!wrongBranch.includes(b)) {
      throw new Error(`non-bound-branch output must contain "${b}":\n${wrongBranch}`);
    }
  },
);

bdd.given('一个含活跃 change "{other}" 的临时仓库', (ctx, other) => {
  const repo = makeTempRepo();
  const writeProposal = (id: string, frontmatter: string): void => {
    const dir = join(repo.root, 'llmanspec', 'changes', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'proposal.md'), frontmatter);
  };
  writeProposal(other, '---\ndepends_on: []\ntitle: 其他活跃\n---\n\n## Why\nx\n');
  writeProposal('demo-ghost', '---\ndepends_on: [ghost]\ntitle: 未知依赖\n---\n\n## Why\nx\n');
  writeProposal('demo-active', `---\ndepends_on: [${other}]\ntitle: 活跃依赖\n---\n\n## Why\nx\n`);
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'seed deps']);
  ctx.fixtures['依赖仓库'] = {
    repo,
    changes: { ghost: 'demo-ghost', [other]: 'demo-active' },
  };
});

bdd.when('对 depends_on 为 "{dep}" 的 change 运行 validate --json', (ctx, dep) => {
  const { repo, changes } = ctx.fixtures['依赖仓库'] as {
    repo: TempRepo;
    changes: Record<string, string>;
  };
  const id = changes[dep];
  if (id === undefined) throw new Error(`no seeded change for dep '${dep}'`);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', id, '--json']);
});

bdd.thenStep('输出含 "references unknown change: {dep}" 的 ERROR', (ctx, dep) => {
  const hit = requireIssues(ctx).find(
    (x) => x.level === 'ERROR' && x.message.includes(`references unknown change: ${dep}`),
  );
  if (!hit) {
    throw new Error(
      `unknown-change ERROR for '${dep}' missing:\n${JSON.stringify(requireIssues(ctx))}`,
    );
  }
});

bdd.thenStep('该 change 无依赖相关 issue', (ctx) => {
  const depIssues = requireIssues(ctx).filter(
    (x) =>
      x.message.includes('references unknown change') ||
      x.path.startsWith('proposal.md/frontmatter.depends_on') ||
      x.path.startsWith('proposal.md/frontmatter.blocks'),
  );
  if (depIssues.length > 0) {
    throw new Error(
      `dependency issues reported for an archived dep:\n${JSON.stringify(depIssues)}`,
    );
  }
});

bdd.given('一个 stage=full 已绑定但 specs 未 landed 且正文含 "{text}" 的临时仓库', (ctx, text) => {
  const repo = makeTempRepo();
  const id = 'demo-landed';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), `---\ndepends_on: []\n---\n\n## Why\nx\n\n${text}\n`);
  writeFileSync(join(dir, 'design.md'), '# design\n');
  writeFileSync(join(dir, 'tasks.md'), '# Tasks\n- [x] done\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

// req_id)、norule(零规则);WARNING 面:noscope(缺 scope 路径)、orphan
const mixedDefectSpecs: Record<string, string> = {
  'noheader.feature':
    '# language: zh-CN\n功能: noheader\n\n  @req:r101\n  规则: ok\n    系统 MUST x\n',
  'noreq.feature':
    '# language: zh-CN\n# capability: noreq\n# purpose: p\n# scope: llmanspec/\n\n功能: noreq\n\n  规则: ok\n    系统 MUST x\n',
  'dupca.feature':
    '# language: zh-CN\n# capability: dupca\n# purpose: p\n# scope: llmanspec/\n\n功能: dupca\n\n  @req:r106\n  规则: ok\n    系统 MUST x\n',
  'dupcb.feature':
    '# language: zh-CN\n# capability: dupcb\n# purpose: p\n# scope: llmanspec/\n\n功能: dupcb\n\n  @req:r106\n  规则: ok\n    系统 MUST x\n',
  'noscope.feature':
    '# language: zh-CN\n# capability: noscope\n# purpose: p\n# scope: packages/core/src/does-not-exist-xyz/\n\n功能: noscope\n\n  @req:r107\n  规则: ok\n    系统 MUST x\n',
  'orphan.feature':
    '# language: zh-CN\n# capability: orphan\n# purpose: p\n# scope: llmanspec/\n\n功能: orphan\n\n  场景: 孤儿场景\n    假如 前置\n    当 动作\n    那么 结果\n\n  @req:r108\n  规则: ok\n    系统 MUST x\n',
  'norule.feature':
    '# language: zh-CN\n# capability: norule\n# purpose: p\n# scope: llmanspec/\n\n功能: norule\n\n  场景: acc\n    假如 一个有效工作区\n    当 运行校验\n    那么 退出码为 0\n',
  'badtitle.feature':
    '# language: zh-CN\n# purpose: p\n\n功能: wrong-title\n\n  @req:r109\n  规则: ok\n    系统 MUST x\n',
};

bdd.given('一个每类种子缺陷各占一个 capability 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  for (const [name, content] of Object.entries(mixedDefectSpecs)) {
    writeFileSync(join(repo.root, 'llmanspec', 'specs', name), content);
  }
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'mixed defect fixture']);
  ctx.fixtures['validate仓库'] = { repo, id: 'noscope' } satisfies ValidateRepoFixture;
});

interface DefectJsonItem {
  id: string;
  valid: boolean;
  issues: { level: string; path?: string; message: string }[];
}

const requireDefectItems = (ctx: { fixtures: Record<string, unknown> }): DefectJsonItem[] => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string };
  const parsed = JSON.parse(r.stdout) as { items?: DefectJsonItem[] };
  return parsed.items ?? [];
};

bdd.thenStep(
  '缺 purpose 头、功能标题与 spec id 不一致、缺 @req、重复 req_id 与零规则 capability 各 capability 均 valid 为 false 且各含对应 ERROR',
  (ctx) => {
    const byId = new Map(requireDefectItems(ctx).map((i) => [i.id, i]));
    const checks: [string, string][] = [
      ['noheader', '`# purpose:` header comment must not be empty'],
      ['badtitle', 'Feature title must match assigned spec id'],
      ['noreq', 'rule must carry an @req'],
      ['dupca', 'global duplicate req_id'],
      ['dupcb', 'global duplicate req_id'],
      ['norule', 'spec must define at least one rule'],
    ];
    for (const [cap, marker] of checks) {
      const item = byId.get(cap);
      if (!item) throw new Error(`defect capability '${cap}' not in items`);
      if (item.valid === true) throw new Error(`'${cap}' must be invalid`);
      if (!item.issues.some((x) => x.level === 'ERROR' && x.message.includes(marker))) {
        throw new Error(
          `'${cap}' must carry the '${marker}' ERROR:\n${JSON.stringify(item.issues)}`,
        );
      }
    }
  },
);

bdd.given('一个全部 specs 结构合格的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'noscope.feature'),
    '# language: zh-CN\n# capability: noscope\n# purpose: p\n# scope: packages/core/src/does-not-exist-xyz/\n\n功能: noscope\n\n  @req:r107\n  规则: ok\n    系统 MUST x\n',
  );
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'scope-warning fixture']);
  ctx.fixtures['validate仓库'] = { repo, id: 'noscope' } satisfies ValidateRepoFixture;
});

bdd.when('运行 validate --specs --output human', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [CLI, 'validate', '--specs', '--strict', '--output', 'human']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.when('运行 validate --specs --output json', (ctx) => {
  const { repo } = ctx.fixtures['validate仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [CLI, 'validate', '--specs', '--strict', '--output', 'json']);
  ctx.fixtures['validate结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
  ctx.fixtures['命令结果'] = { code: result.code, stdout: `${result.stdout}${result.stderr}` };
});

bdd.thenStep('stdout 为 TOON 且退出码为 0', (ctx) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`default output must exit 0:\n${r.stdout}`);
  if (!r.stdout.trimStart().startsWith('items[')) {
    throw new Error(`default output must be TOON (starts with items[):\n${r.stdout}`);
  }
  if (r.stdout.includes('Next steps')) {
    throw new Error('Next steps guidance must not appear in TOON output');
  }
});

bdd.thenStep('stdout 含 合计 收尾且不含 "下一步"', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`human green run must exit 0:\n${r.stdout}`);
  if (!r.stdout.includes('合计：')) {
    throw new Error(`human mode must end with Totals line:\n${r.stdout}`);
  }
  if (r.stdout.includes('下一步：')) {
    throw new Error('Next steps guidance must not appear for green runs');
  }
});

bdd.thenStep('stdout 为含 items、summary 与 version 的 JSON 且不含 "下一步"', (ctx) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`green json run must exit 0:\n${r.stdout}`);
  const parsed = JSON.parse(r.stdout) as Record<string, unknown>;
  for (const key of ['items', 'summary', 'version'] as const) {
    if (!(key in parsed)) throw new Error(`json output must carry '${key}':\n${r.stdout}`);
  }
  if (r.stdout.includes('Next steps')) {
    throw new Error('Next steps guidance must not appear in JSON output');
  }
});

bdd.given('一个同时存在名为 "dual" 的 spec 与 change 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'dual.feature'),
    '# language: zh-CN\n# capability: dual\n# purpose: p\n# scope: llmanspec/\n\n功能: dual\n\n  @req:r200\n  规则: 规则\n    系统 MUST x\n',
  );
  const dir = join(repo.root, 'llmanspec', 'changes', 'dual');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'dual fixture']);
  ctx.fixtures['验证仓库'] = { repo, id: 'dual' } satisfies ValidateRepoFixture;
});

bdd.when('运行 validate dual --type change --json', (ctx) => {
  const { repo } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, [
    'validate',
    'dual',
    '--type',
    'change',
    '--json',
  ]);
});

bdd.when('运行 validate dual --type spec --json', (ctx) => {
  const { repo } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', 'dual', '--type', 'spec', '--json']);
});

bdd.thenStep('items 仅含 type 为 {type} 的条目', (ctx, type: string) => {
  const r = ctx.fixtures['命令结果'] as { stdout: string };
  const parsed = JSON.parse(r.stdout) as { items?: { type: string }[] };
  const items = parsed.items ?? [];
  if (items.length === 0) throw new Error(`expected at least one item of type '${type}'`);
  for (const it of items) {
    if (it.type !== type) {
      throw new Error(`item type must be '${type}', got '${it.type}':\n${r.stdout}`);
    }
  }
});

bdd.when('运行 validate --changes --json', (ctx) => {
  const { repo } = requireValidateRepo(ctx);
  ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', '--changes', '--json']);
});

bdd.given('一个含两处嵌套同名活跃 change "{id}" 的临时仓库', (ctx, id) => {
  const repo = makeTempRepo();
  const mk = (rel: string, frontmatter: string): void => {
    const dir = join(repo.root, 'llmanspec', 'changes', rel);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'proposal.md'), frontmatter);
  };
  mk(`group-a/${id}`, '---\ndepends_on: []\ntitle: 重复一\n---\n\n## Why\nx\n');
  mk(`group-b/${id}`, '---\ndepends_on: []\ntitle: 重复二\n---\n\n## Why\ny\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'seed duplicate']);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.given('一个仅含活跃 change "{id}" 的临时仓库', (ctx, id) => {
  const repo = makeTempRepo();
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'seed unique']);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.thenStep('输出含 "duplicate change id: {id}" 的 ERROR', (ctx, id) => {
  const hit = requireIssues(ctx).find(
    (x) => x.level === 'ERROR' && x.message.includes(`duplicate change id: ${id}`),
  );
  if (!hit) {
    throw new Error(`duplicate-change-id ERROR missing:\n${JSON.stringify(requireIssues(ctx))}`);
  }
});

bdd.thenStep('输出不含 "duplicate change id"', (ctx) => {
  const hits = requireIssues(ctx).filter((x) => x.message.includes('duplicate change id'));
  if (hits.length > 0) {
    throw new Error(`unexpected duplicate-change-id ERROR:\n${JSON.stringify(hits)}`);
  }
});

// align-report-cli-surface D9/B23: 收口伪任务 WARNING(r78)。夹具:已绑定 change
bdd.given('一个已绑定且含未勾选任务「- [ ] T6: 收口——finalize」的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-closeout';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  writeFileSync(join(dir, 'design.md'), '# design\n');
  writeFileSync(join(dir, 'tasks.md'), '# Tasks\n- [ ] T6: 收口——finalize\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.given('一个已绑定且含未勾选任务「- [ ] T3: 修复 finalize 任务门」的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const id = 'demo-fixgate';
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  writeFileSync(join(dir, 'design.md'), '# design\n');
  writeFileSync(join(dir, 'tasks.md'), '# Tasks\n- [ ] T3: 修复 finalize 任务门\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'draft']);
  repo.run('bun', [CLI, 'change', 'start', id]);
  ctx.fixtures['验证仓库'] = { repo, id } satisfies ValidateRepoFixture;
});

bdd.thenStep('输出含 path 为 tasks 的 WARNING 且含 "finalize is a pipeline step"', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { stdout: string };
  const parsed = JSON.parse(r.stdout) as { items?: DefectJsonItem[] };
  const tasks = (parsed.items ?? [])
    .flatMap((i) => i.issues ?? [])
    .filter((x) => x.level === 'WARNING' && x.path === 'tasks');
  if (tasks.length === 0) throw new Error(`no tasks-path WARNING:\n${r.stdout}`);
  if (!tasks.some((x) => x.message.includes('finalize is a pipeline step'))) {
    throw new Error(`missing pipeline-step hint:\n${JSON.stringify(tasks)}`);
  }
});

bdd.thenStep('退出码不因该 WARNING 变化(非 strict)', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  // 非 strict:单 change 的 WARNING 不改变退出码;exit 0(无 ERROR)
  if (r.code === 0) return;
  const parsed = JSON.parse(r.stdout) as { items?: DefectJsonItem[] };
  const hasError = (parsed.items ?? []).some((i) => !i.valid);
  if (!hasError) throw new Error(`exit ${r.code} despite no ERROR:\n${r.stdout}`);
});

bdd.thenStep('输出不含 "finalize is a pipeline step"', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { stdout: string };
  if (r.stdout.includes('finalize is a pipeline step')) {
    throw new Error('close-out hint must not fire for a task ABOUT close-out');
  }
});

const STATE_HDR = '| 当前 | 触发 | 目标 |';
const STATE_HDR_COND = '| 当前 | 触发 | 条件 | 目标 |';
const FLOW_HDR = '| 当前步骤 | 分支 | 下一步 |';

const ZH_CYCLE = `        | on | toggle | off |
        | off | toggle | on |`;

const ISLAND_ROWS = `        | a | e1 | b |
        | orphan | e0 | c |`;

const PLACEHOLDER_STEPS = `      假如 固定
      当 固定
      那么 固定`;

function graphFeature(
  cap: string,
  reqId: string,
  scenario: string,
  tags: string,
  header: string,
  rows: string,
  ruleSuffix = '',
  steps = '',
): string {
  const stepBlock = steps ? `${steps}\n` : '';
  return `# language: zh-CN
# purpose: ${cap}
功能: ${cap}

  @req:${reqId}
  规则: rule
    系统 MUST x

${tags}    场景大纲: ${scenario}
${stepBlock}      例子:
        ${header}
${rows}${ruleSuffix}
`;
}

function wireTransition(
  ctx: { fixtures: Record<string, unknown> },
  cap: string,
  feature: string,
): void {
  const repo = transitionsRepo({ [`${cap}.feature`]: feature });
  ctx.fixtures['validate仓库'] = { repo };
}

function transitionsRepo(files: Record<string, string>): TempRepo {
  const repo = makeTempRepo();
  mkdirSync(join(repo.root, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(join(repo.root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(repo.root, 'llmanspec', 'specs', name), content);
  }
  return repo;
}

const STATE_TAG = '    @state\n';

bdd.given('一个挂 @state 且缺触发列的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-force',
    graphFeature('sc-force', 'r51', 'force', STATE_TAG, '| 当前 | 目标 |', '        | a | b |\n'),
  );
});

bdd.given('一个同时挂 @flow 与 @state 的合法流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-conflict',
    graphFeature('sc-conflict', 'r52', 'conflict', '    @flow @state\n', STATE_HDR, ZH_CYCLE),
  );
});

bdd.given('一个无 tag 且含孤岛状态的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-island',
    graphFeature('sc-island', 'r53', 'island', '', '| from | event | to |', ISLAND_ROWS),
  );
});

bdd.given('一个无 tag 且表头为 当前 触发 目标 的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-island-zh',
    graphFeature('sc-island-zh', 'r54', 'island-zh', '', STATE_HDR, ISLAND_ROWS),
  );
});

bdd.given('一个挂 @state 且带占位符步骤的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-unbound',
    graphFeature(
      'sc-unbound',
      'r55',
      'unbound',
      STATE_TAG,
      STATE_HDR,
      ZH_CYCLE,
      '',
      PLACEHOLDER_STEPS,
    ),
  );
});

bdd.given('一个触发单元格为空的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-empty',
    graphFeature(
      'sc-empty',
      'r56',
      'empty',
      STATE_TAG,
      STATE_HDR,
      '        | a | e1 | b |\n        | b |  | a |',
    ),
  );
});

bdd.given('一个只有一个状态的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-one',
    graphFeature('sc-one', 'r57', 'one', STATE_TAG, STATE_HDR, '        | a | loop | a |'),
  );
});

bdd.given('一个使用中文列名且来回切换的合法流转表临时仓库', (ctx) => {
  wireTransition(ctx, 'sc-zh', graphFeature('sc-zh', 'r58', 'zh', STATE_TAG, STATE_HDR, ZH_CYCLE));
});

bdd.given('一个使用中文列名且缺触发列的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-zh-missing',
    graphFeature(
      'sc-zh-missing',
      'r59',
      'zh-missing',
      STATE_TAG,
      '| 当前 | 目标 |',
      '        | on | off |\n        | off | on |',
    ),
  );
});

bdd.given('一个挂 @state 且使用 from event to 列名的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-en-cols',
    graphFeature('sc-en-cols', 'r60', 'en-cols', STATE_TAG, '| from | event | to |', ISLAND_ROWS),
  );
});

bdd.given('一个挂 @state 且使用 初始状态 事件 目标状态 列名的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-old-zh-cols',
    graphFeature(
      'sc-old-zh-cols',
      'r61',
      'old-zh',
      STATE_TAG,
      '| 初始状态 | 事件 | 目标状态 |',
      '        | on | toggle | off |\n        | off | toggle | on |',
    ),
  );
});

bdd.given('一个同一事件指向两个目标状态的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-conflict-target',
    graphFeature(
      'sc-conflict-target',
      'r62',
      'conflict-target',
      STATE_TAG,
      STATE_HDR,
      '        | a | go | b |\n        | a | go | c |\n        | b | back | a |\n        | c | back | a |',
    ),
  );
});

bdd.given('一个同一转移重复两行的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-dup',
    graphFeature(
      'sc-dup',
      'r63',
      'dup',
      STATE_TAG,
      STATE_HDR,
      '        | a | go | b |\n        | a | go | b |\n        | b | back | a |',
    ),
  );
});

bdd.given('一个同一触发按不同条件通往不同目标且都能回到初始状态的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-conds',
    graphFeature(
      'sc-conds',
      'r64',
      'conds',
      STATE_TAG,
      STATE_HDR_COND,
      '        | a | go | g1 | b |\n        | a | go | g2 | c |\n        | b | back | g1 | a |\n        | c | back | g2 | a |',
    ),
  );
});

bdd.given('一个存在终态但有状态到不了终态的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-terminal',
    graphFeature(
      'sc-terminal',
      'r65',
      'terminal',
      STATE_TAG,
      STATE_HDR,
      '        | a | e1 | b |\n        | a | e2 | c |\n        | b | self | b |',
    ),
  );
});

bdd.given('一个没有终态且存在回不到初始状态的环区的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-sink',
    graphFeature(
      'sc-sink',
      'r66',
      'sink',
      STATE_TAG,
      STATE_HDR,
      '        | a | e1 | b |\n        | b | e2 | c |\n        | c | e3 | b |',
    ),
  );
});

bdd.given('一个进入后只指向自身的吸收态流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-absorb',
    graphFeature(
      'sc-absorb',
      'r67',
      'absorb',
      STATE_TAG,
      STATE_HDR,
      '        | a | e1 | b |\n        | b | e2 | b |',
    ),
  );
});

bdd.given('一个两个状态互相到达的合法流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-cycle',
    graphFeature('sc-cycle', 'r68', 'cycle', STATE_TAG, STATE_HDR, ZH_CYCLE),
  );
});

bdd.given('一个挂 @state 且含孤岛状态的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-state-island',
    graphFeature('sc-state-island', 'r69', 'state-island', STATE_TAG, STATE_HDR, ISLAND_ROWS),
  );
});

bdd.given('一个 @nodes 声明类型为并行且同起点扇出的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'sc-parallel',
    graphFeature(
      'sc-parallel',
      'r70',
      'parallel',
      STATE_TAG,
      STATE_HDR,
      `        | a | go | b |
        | a | go | c |
        | b | back | a |
        | c | back | a |`,
      `
    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 类型 | 人类说明 |
        | a | 并行 | 扇出 |
        | b |  |  |
        | c |  |  |
`,
    ),
  );
});

function nodesRow(node: string, nest: string, extraRows = ''): string {
  return `
    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 引用 |
        | ${node} | ${nest} |${extraRows}`;
}

function nestedPairFeature(
  cap: string,
  nestCell: string,
  opts?: { extraHostRow?: string; hostNode?: string; childNestsHost?: boolean },
): string {
  const hostNode = opts?.hostNode ?? 'on';
  const extra = opts?.extraHostRow ?? '';
  const childNest = opts?.childNestsHost
    ? `
    @nodes
    场景大纲: 子属性
      例子:
        | 节点 | 引用 |
        | idle | @req:r80 |`
    : '';
  return `# language: zh-CN
# purpose: ${cap}
功能: ${cap}

  @req:r80
  规则: host
    系统 MUST x

    @state
    场景大纲: host-flow
      例子:
        ${STATE_HDR}
${ZH_CYCLE}${nodesRow(hostNode, nestCell, extra)}

  @req:r81
  规则: child
    系统 MUST y

    @state
    场景大纲: child-flow
      例子:
        ${STATE_HDR}
        | idle | run | done |
        | done | reset | idle |${childNest}
`;
}

bdd.given('一个 @nodes 引用不存在 req 的临时仓库', (ctx) => {
  wireTransition(ctx, 'n1-red', nestedPairFeature('n1-red', '@req:r999'));
});

bdd.given('一个 @nodes 引用同仓另一规则唯一状态机的临时仓库', (ctx) => {
  wireTransition(ctx, 'n1-green', nestedPairFeature('n1-green', '@req:r81'));
});

bdd.given('一个两台机器互相嵌套成环的临时仓库', (ctx) => {
  wireTransition(ctx, 'n2-red', nestedPairFeature('n2-red', '@req:r81', { childNestsHost: true }));
});

bdd.given('一个单向嵌套无环的临时仓库', (ctx) => {
  wireTransition(ctx, 'n2-green', nestedPairFeature('n2-green', '@req:r81'));
});

bdd.given('一个 @nodes 宿主节点不在转移表中的临时仓库', (ctx) => {
  wireTransition(ctx, 'n3-red', nestedPairFeature('n3-red', '@req:r81', { hostNode: 'ghost' }));
});

bdd.given('一个 @nodes 宿主节点存在于转移表的临时仓库', (ctx) => {
  wireTransition(ctx, 'n3-green', nestedPairFeature('n3-green', '@req:r81'));
});

bdd.given('一个同一宿主节点在 @nodes 中出现两行的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'n4-red',
    nestedPairFeature('n4-red', '@req:r81', {
      extraHostRow: '\n        | on | @req:r81 |',
    }),
  );
});

bdd.given('一个每个宿主节点在 @nodes 中只出现一行的临时仓库', (ctx) => {
  wireTransition(ctx, 'n4-green', nestedPairFeature('n4-green', '@req:r81'));
});

bdd.given('一个同规则两台机器共享节点名且 @nodes 映射该名的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'n5-red',
    `# language: zh-CN
# purpose: n5-red
功能: n5-red

  @req:r82
  规则: multi
    系统 MUST x

    @state
    场景大纲: ma
      例子:
        ${STATE_HDR}
${ZH_CYCLE}

    @state
    场景大纲: mb
      例子:
        ${STATE_HDR}
        | on | x | other |
        | other | y | on |

    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 引用 |
        | on | @req:r82#mb |
`,
  );
});

bdd.given('一个同规则两台机器节点名互不重叠且 @nodes 可消歧的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'n5-green',
    `# language: zh-CN
# purpose: n5-green
功能: n5-green

  @req:r83
  规则: multi
    系统 MUST x

    @state
    场景大纲: ma
      例子:
        ${STATE_HDR}
${ZH_CYCLE}

    @state
    场景大纲: mb
      例子:
        ${STATE_HDR}
        | idle | run | done |
        | done | reset | idle |

    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 引用 |
        | idle | @req:r86 |

  @req:r86
  规则: child
    系统 MUST y

    @state
    场景大纲: child-flow
      例子:
        ${STATE_HDR}
        | a | e | b |
        | b | e | a |
`,
  );
});

bdd.given('一个引用目标含命名出口但父边未承接的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'n6-red',
    `# language: zh-CN
# purpose: n6-red
功能: n6-red

  @req:r90
  规则: parent
    系统 MUST x

    @state
    场景大纲: parent-flow
      例子:
        ${STATE_HDR}
        | 审核 | enter | 草稿 |
        | 草稿 | 提交 | 审核 |
        | 审核 | 跳过 | 完成 |

    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 引用 |
        | 审核 | @req:r91#child-flow |

  @req:r91
  规则: child
    系统 MUST y

    @state
    场景大纲: child-flow
      例子:
        ${STATE_HDR}
        | 草稿 | go | [结束:通过] |
        | 草稿 | reset | 草稿 |
`,
  );
});

bdd.given('一个引用目标命名出口与父边触发对齐的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'n6-green',
    `# language: zh-CN
# purpose: n6-green
功能: n6-green

  @req:r92
  规则: parent
    系统 MUST x

    @state
    场景大纲: parent-flow
      例子:
        ${STATE_HDR}
        | 审核 | enter | 草稿 |
        | 草稿 | 提交 | 审核 |
        | 审核 | 通过 | 完成 |
        | 审核 | 跳过 | 完成 |

    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 引用 |
        | 审核 | @req:r93#child-flow |

  @req:r93
  规则: child
    系统 MUST y

    @state
    场景大纲: child-flow
      例子:
        ${STATE_HDR}
        | 草稿 | go | [结束:通过] |
        | 草稿 | reset | 草稿 |
`,
  );
});

bdd.given('一个挂 @flow 且含回不到初始状态的环区的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'flow-trap',
    graphFeature(
      'flow-trap',
      'r85',
      'trap',
      '    @flow\n',
      FLOW_HDR,
      `        | on | go | trapped |
        | trapped | stay | trapped |`,
    ),
  );
});

bdd.given('一个挂 @decision_table 且只有一行的例子表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'dt-small',
    graphFeature(
      'dt-small',
      'r86',
      'dt',
      '    @decision_table\n',
      '| 条件 | 结果 |',
      '        | a | x |',
    ),
  );
});

bdd.given('一个挂 @decision_table 且条件组合冲突的例子表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'dt-conflict',
    graphFeature(
      'dt-conflict',
      'r87',
      'dt',
      '    @decision_table\n',
      '| 金额 | 角色 | 结果 |',
      `        | 高 | 经理 | 通过 |
        | 高 | 经理 | 驳回 |`,
    ),
  );
});

bdd.given('一个无 tag 且像决策表的例子表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'dt-untagged',
    graphFeature(
      'dt-untagged',
      'r88',
      'like-dt',
      '',
      '| 条件1 | 条件2 | 结果 |',
      `        | a | b | x |
        | c | d | y |`,
    ),
  );
});

bdd.given('一个 @nodes 叶子缺少人类说明的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'a1-leaf',
    graphFeature(
      'a1-leaf',
      'r89',
      'host',
      STATE_TAG,
      STATE_HDR,
      ZH_CYCLE,
      `
    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 |
        | on |
`,
    ),
  );
});

const quotedRefHost = (cap: string, ref: string): string => `# language: zh-CN
# purpose: ${cap}
功能: ${cap}

  @req:r90
  规则: host
    系统 MUST x

    @state
    场景大纲: host-flow
      例子:
        | 当前 | 触发 | 目标 |
        | on | toggle | off |
        | off | toggle | on |

    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 引用 |
        | on | ${ref} |

  @req:r91
  规则: child
    系统 MUST y

    @state
    场景大纲: 子 机
      例子:
        | 当前 | 触发 | 目标 |
        | idle | run | done |
        | done | reset | idle |
`;

bdd.given('一个 @nodes 引用列使用双引号包裹带空格场景名的临时仓库', (ctx) => {
  wireTransition(ctx, 'q-ref-ok', quotedRefHost('q-ref-ok', '@req:r91#"子 机"'));
});

bdd.given('一个 @nodes 引用列场景名含空白且未加双引号的临时仓库', (ctx) => {
  wireTransition(ctx, 'q-ref-bad', quotedRefHost('q-ref-bad', '@req:r91#子 机'));
});

bdd.given('一个 @nodes 表含落地锚点列的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'n-bind',
    `# language: zh-CN
# purpose: n-bind
功能: n-bind

  @req:r93
  规则: host
    系统 MUST x

    @nodes
    场景大纲: 节点属性
      例子:
        | 节点 | 落地锚点 |
        | on | apps/cli/src/main.ts |
`,
  );
});

bdd.given('一个挂 @decision_table 且含验证列的决策表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'dt-verify',
    `# language: zh-CN
# purpose: dt-verify
功能: dt-verify

  @req:r94
  规则: 判定
    系统 MUST x

    @decision_table
    场景大纲: 判定表
      例子:
        | 条件1 | 条件2 | 验证 | 结果 |
        | a | b | @req:r94 | x |
        | c | d |  | y |
`,
  );
});

bdd.given('一个同规则内含两个同名场景的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'dup-scn',
    `# language: zh-CN
# purpose: dup-scn
功能: dup-scn

  @req:r95
  规则: dup
    系统 MUST x

    场景: 同名
      假如 已就绪
      当 执行
      那么 完成

    场景: 同名
      假如 已就绪
      当 执行
      那么 完成
`,
  );
});

bdd.thenStep('该 capability 判 ERROR 且消息含 "{text}"', (ctx, text) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string };
  if (r.code === 0) throw new Error(`expected non-zero exit\n${r.stdout}`);
  const parsed = JSON.parse(r.stdout) as {
    items?: {
      id: string;
      valid: boolean;
      issues: { level: string; path: string; message: string }[];
    }[];
  };
  const hit = (parsed.items ?? []).some((item) =>
    item.issues.some((issue) => issue.level === 'ERROR' && issue.message.includes(text)),
  );
  if (!hit) throw new Error(`missing ERROR containing "${text}":\n${r.stdout}`);
});

bdd.given('一个 @flow 验证列指向不存在 req 的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'vf-dangle',
    `# language: zh-CN
# purpose: vf-dangle
功能: vf-dangle

  @req:r70
  规则: 流
    系统 MUST x

    @flow
    场景大纲: 主流程
      例子:
        | 当前步骤 | 分支 | 下一步 | 验证 |
        | 开始 | go | 结束 | @req:r999 |
        | 结束 | back | 开始 | |
`,
  );
});

bdd.given('一个 @flow 验证列指向同仓可跑规则且含空格子的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'vf-ok',
    `# language: zh-CN
# purpose: vf-ok
功能: vf-ok

  @req:r71
  规则: 可跑
    系统 MUST x

    场景: 真场景
      假如 已就绪
      当 执行
      那么 完成

  @req:r72
  规则: 流
    系统 MUST y

    @flow
    场景大纲: 主流程
      例子:
        | 当前步骤 | 分支 | 下一步 | 验证 |
        | 开始 | go | 结束 | @req:r71 |
        | 结束 | back | 开始 | |
`,
  );
});

bdd.given('一个 @flow 验证列单元格不是 req 指针的临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'vf-syntax',
    `# language: zh-CN
# purpose: vf-syntax
功能: vf-syntax

  @req:r73
  规则: 流
    系统 MUST x

    @flow
    场景大纲: 主流程
      例子:
        | 当前步骤 | 分支 | 下一步 | 验证 |
        | 开始 | go | 结束 | 不是指针 |
        | 结束 | back | 开始 | |
`,
  );
});

bdd.given('一个挂 @state 且含验证列的流转表临时仓库', (ctx) => {
  wireTransition(
    ctx,
    'vf-state',
    graphFeature(
      'vf-state',
      'r74',
      '开关',
      STATE_TAG,
      '| 当前 | 触发 | 目标 | 验证 |',
      `        | on | toggle | off | @req:r1 |
        | off | toggle | on | |
`,
    ),
  );
});

bdd.thenStep('该流转表判 ERROR 且消息含 "{text}"', (ctx, text) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string };
  if (r.code === 0) throw new Error(`expected non-zero exit\n${r.stdout}`);
  const parsed = JSON.parse(r.stdout) as {
    items?: {
      id: string;
      valid: boolean;
      issues: { level: string; path: string; message: string }[];
    }[];
  };
  const gates = (parsed.items ?? []).filter((item) => item.id !== 'sample');
  if (gates.length !== 1) {
    throw new Error(`expected one gate spec, got ${gates.map((item) => item.id).join(',')}`);
  }
  const item = gates[0];
  if (item === undefined || item.valid) throw new Error(`gate spec must be invalid:\n${r.stdout}`);
  const hit = item.issues.find(
    (issue) =>
      issue.level === 'ERROR' &&
      issue.path.includes('/transitions/') &&
      issue.message.includes(text),
  );
  if (hit === undefined) {
    throw new Error(
      `missing transition ERROR containing "${text}": ${JSON.stringify(item.issues)}`,
    );
  }
});

bdd.thenStep('该 capability 通过且无状态流转 ERROR', (ctx) => {
  const r = ctx.fixtures['validate结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`expected exit 0, got ${r.code}\n${r.stdout}`);
  const parsed = JSON.parse(r.stdout) as {
    items?: { id: string; valid: boolean; issues: { path: string; message: string }[] }[];
  };
  const items = parsed.items ?? [];
  if (items.length === 0) throw new Error(`no spec items in:\n${r.stdout}`);
  for (const item of items) {
    if (!item.valid) throw new Error(`${item.id} must be valid:\n${r.stdout}`);
    const hit = item.issues.filter((issue) => issue.path.includes('/transitions/'));
    if (hit.length > 0 && !item.valid) {
      throw new Error(`unexpected transition ERROR: ${JSON.stringify(hit)}`);
    }
  }
});

// fix-review-sweep-path — spec id 推导路径形态无关(validation r12)

bdd.given('一个标题与基名一致的合法 specs 目录', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-abs-specs-'));
  const specsDir = join(root, 'llmanspec', 'specs');
  mkdirSync(specsDir, { recursive: true });
  writeFileSync(
    join(specsDir, 'auth.feature'),
    `# language: zh-CN\n# capability: auth\n# purpose: p\n# scope: llmanspec/\n\n功能: auth\n\n  @req:r90\n  规则: 合法规则\n    系统 MUST x\n`,
  );
  ctx.fixtures['合法目录'] = { root };
});

// 复刻 review sweep 的真实调用形态:绝对路径装载 + validateAllSpecs 缺省相对 specsDir。
bdd.when('以绝对根路径装载各 .feature 并运行 specs 校验', (ctx) => {
  const { root } = ctx.fixtures['合法目录'] as { root: string };
  const specsDir = join(root, 'llmanspec', 'specs');
  const io: DiscoveryIo = {
    exists: (p) => existsSync(p),
    isDirectory: (p) => statSync(p).isDirectory(),
    listDir: (p) => readdirSync(p),
    readText: (p) => readFileSync(p, 'utf8'),
  };
  const entries = discoverSpecs(specsDir, io);
  const report = validateAllSpecs(entries);
  ctx.fixtures['校验结果'] = { failed: report.failed, lines: report.lines };
});

bdd.thenStep('各 capability 均 valid 为 true 且无 spec id 失配 ERROR', (ctx) => {
  const result = ctx.fixtures['校验结果'] as ValidateResult | undefined;
  if (!result) throw new Error('no 校验结果 fixture');
  const mismatch = result.lines.filter((l) => l.includes('must match assigned spec id'));
  if (result.failed || mismatch.length !== 0) {
    throw new Error(
      `absolute-path sweep must be green with zero id-mismatch ERRORs:\n${result.lines.join('\n')}`,
    );
  }
});

function theoremFileBody(marker: string): string {
  return (
    [
      'id: guard',
      'title: Guard',
      'statement: |-',
      `  ${marker}`,
      'rationale: |-',
      '  Because it matters.',
    ].join('\n') + '\n'
  );
}

function theoremYamlFor(id: string, scope: string): string {
  return (
    [
      `id: ${id}`,
      `title: Theorem ${id}`,
      'statement: |-',
      `  Rule ${id} applies.`,
      'rationale: |-',
      '  Because it matters.',
      'severity: hard',
      'status: active',
      'scope:',
      `  - ${scope}`,
    ].join('\n') + '\n'
  );
}

bdd.given('一个包含按子目录组织的结构化 YAML 人类定理的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-theorems-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems', 'architecture'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(
    join(dir, 'llmanspec', 'theorems', 'architecture', 'core-zero-io.yaml'),
    theoremYamlFor('core-zero-io', 'packages/core/src/**'),
  );
  writeFileSync(
    join(dir, 'llmanspec', 'theorems', 'architecture', 'cli-dual-runtime.yaml'),
    theoremYamlFor('cli-dual-runtime', 'apps/cli/src/**'),
  );
  ctx.fixtures['r161Repo'] = { dir };
});

bdd.when(
  '依次运行 theorem check --strict、theorem list --for 匹配路径 --json，再写入文件名与 id 不符或非法 YAML 后运行 theorem check',
  (ctx) => {
    const { dir } = ctx.fixtures['r161Repo'] as { dir: string };
    try {
      const checkOk = runCli(['theorem', 'check', '--strict', '--directory', dir], dir);
      const listRes = runCli(
        ['theorem', 'list', '--for', 'packages/core/src/x.ts', '--json', '--directory', dir],
        dir,
      );
      writeFileSync(
        join(dir, 'llmanspec', 'theorems', 'architecture', 'wrong-name.yaml'),
        theoremYamlFor('renamed', 'apps/studio/src/**'),
      );
      const checkBadName = runCli(['theorem', 'check', '--strict', '--directory', dir], dir);
      rmSync(join(dir, 'llmanspec', 'theorems', 'architecture', 'wrong-name.yaml'), {
        force: true,
      });
      writeFileSync(
        join(dir, 'llmanspec', 'theorems', 'architecture', 'broken.yaml'),
        'id: [unclosed\n',
      );
      const checkBroken = runCli(['theorem', 'check', '--strict', '--directory', dir], dir);
      ctx.fixtures['r161Res'] = { checkOk, listRes, checkBadName, checkBroken };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

bdd.thenStep(
  '合法定理校验退出码为 0 且按 scope 仅召回匹配条目，非法定理被 check 以非零退出码拒绝',
  (ctx) => {
    const res = ctx.fixtures['r161Res'] as {
      checkOk: { status: number };
      listRes: { status: number; stdout: string };
      checkBadName: { status: number };
      checkBroken: { status: number };
    };
    if (res.checkOk.status !== 0) {
      throw new Error(
        `valid theorem set must pass check --strict, got rc=${String(res.checkOk.status)}`,
      );
    }
    const listed = JSON.parse(res.listRes.stdout) as { items: Array<{ id: string }> };
    const ids = listed.items.map((item) => item.id);
    if (ids.length !== 1 || ids[0] !== 'core-zero-io') {
      throw new Error(`scope recall must return only core-zero-io, got ${ids.join(',')}`);
    }
    if (res.checkBadName.status === 0) throw new Error('file/id mismatch must fail check');
    if (res.checkBroken.status === 0) throw new Error('malformed YAML must fail check');
  },
);

bdd.given('一个包含旧版 architecture.md 与 .theorems.lock.json 的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-legacy-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(
    join(dir, 'llmanspec', 'theorems', 'architecture.md'),
    [
      '## theorem:legacy-rule - Old rule',
      '- **statement**: Legacy statement.',
      '- **rationale**: Legacy rationale.',
    ].join('\n'),
  );
  writeFileSync(join(dir, 'llmanspec', 'theorems', '.theorems.lock.json'), '{}\n');
  ctx.fixtures['r161Legacy'] = { dir };
});

bdd.when('运行 theorem status --json 与 theorem check', (ctx) => {
  const { dir } = ctx.fixtures['r161Legacy'] as { dir: string };
  try {
    const statusRes = runCli(['theorem', 'status', '--json', '--directory', dir], dir);
    const checkRes = runCli(['theorem', 'check', '--directory', dir], dir);
    ctx.fixtures['r161LegacyRes'] = { statusRes, checkRes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.thenStep(
  'status 报告 S7_LEGACY_CONFLICT 并指引执行 theorem migrate 且 check 以非零退出码拒绝',
  (ctx) => {
    const res = ctx.fixtures['r161LegacyRes'] as {
      statusRes: { status: number; stdout: string };
      checkRes: { status: number };
    };
    const status = JSON.parse(res.statusRes.stdout) as { stateCode: string; recovery: string };
    if (status.stateCode !== 'S7_LEGACY_CONFLICT') {
      throw new Error(`expected S7_LEGACY_CONFLICT, got ${status.stateCode}`);
    }
    if (!status.recovery.includes('theorem migrate')) {
      throw new Error(`S7 recovery must point at theorem migrate, got: ${status.recovery}`);
    }
    if (res.checkRes.status === 0) throw new Error('legacy leftovers must fail check');
  },
);

bdd.given('一个含人类定理且在特性分支修改了定理文件的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-tty-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const file = join(dir, 'llmanspec', 'theorems', 'guard.yaml');
  writeFileSync(file, theoremFileBody('v1'), 'utf8');
  const git = (args: string[]): void => {
    spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@t']);
  git(['config', 'user.name', 't']);
  git(['add', '-A']);
  git(['commit', '-qm', 'init']);
  git(['checkout', '-q', '-b', 'feature']);
  writeFileSync(file, theoremFileBody('v2'), 'utf8');
  ctx.fixtures['r190Repo'] = { dir };
});

bdd.when(
  '在非 TTY 环境下运行 theorem add，以及在特性分支运行 theorem check --deny-changes',
  (ctx) => {
    const { dir } = ctx.fixtures['r190Repo'] as { dir: string };
    try {
      const addRes = runCli(['theorem', 'add', '--directory', dir], dir);
      const denyRes = runCli(['theorem', 'check', '--deny-changes', '--directory', dir], dir);
      ctx.fixtures['r190Res'] = { addRes, denyRes };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

bdd.given('一个含人类定理且在特性分支修改定理后又追加一次普通提交的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-multicommit-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const file = join(dir, 'llmanspec', 'theorems', 'guard.yaml');
  writeFileSync(file, theoremFileBody('v1'), 'utf8');
  const git = (args: string[]): void => {
    spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 't@t']);
  git(['config', 'user.name', 't']);
  git(['add', '-A']);
  git(['commit', '-qm', 'init']);
  git(['checkout', '-q', '-b', 'feature']);
  writeFileSync(file, theoremFileBody('v2'), 'utf8');
  git(['add', '-A']);
  git(['commit', '-qm', 'theorem edit']);
  writeFileSync(join(dir, 'README.md'), 'ordinary change\n', 'utf8');
  git(['add', '-A']);
  git(['commit', '-qm', 'ordinary change']);
  ctx.fixtures['r191MultiRepo'] = { dir };
});

bdd.when('在特性分支运行 theorem check --deny-changes', (ctx) => {
  const { dir } = ctx.fixtures['r191MultiRepo'] as { dir: string };
  try {
    ctx.fixtures['r191MultiRes'] = runCli(
      ['theorem', 'check', '--deny-changes', '--directory', dir],
      dir,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.thenStep('--deny-changes 仍以非零退出码阻断并指出被改动的定理文件', (ctx) => {
  const res = ctx.fixtures['r191MultiRes'] as { status: number; stderr: string; stdout: string };
  if (res.status === 0) {
    throw new Error('--deny-changes must fail even after an ordinary commit');
  }
  const text = res.stderr + res.stdout;
  if (!text.includes('guard.yaml')) {
    throw new Error('the blocking message must name the changed theorem file: ' + text);
  }
});

bdd.thenStep(
  '非 TTY 写命令以退出码 1 拒绝并输出人类升级提示，且 --deny-changes 检出定理改动并以非零退出码阻断',
  (ctx) => {
    const res = ctx.fixtures['r190Res'] as {
      addRes: { status: number; stderr: string };
      denyRes: { status: number; stderr: string };
    };
    if (res.addRes.status !== 1) {
      throw new Error(`non-TTY theorem add must exit 1, got ${String(res.addRes.status)}`);
    }
    if (
      !res.addRes.stderr.includes('交互式 TTY') ||
      !res.addRes.stderr.includes('项目定理（人类维护，只读）')
    ) {
      throw new Error(`missing Chinese TTY escalation text: ${res.addRes.stderr}`);
    }
    if (res.denyRes.status === 0) {
      throw new Error('--deny-changes must fail when theorem files changed');
    }
  },
);

interface QuietResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

bdd.given('一个不含 llmanspec/theorems 目录的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-quiet-absent-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  ctx.fixtures['quietRepo'] = { dir };
});

bdd.given('一个含未锁人类定理的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-quiet-unlocked-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(join(dir, 'llmanspec', 'theorems', 'guard.yaml'), theoremFileBody('v1'));
  ctx.fixtures['quietRepo'] = { dir };
});

bdd.given('一个含非法 YAML 人类定理的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-quiet-broken-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(join(dir, 'llmanspec', 'theorems', 'guard.yaml'), 'id: [unclosed\n');
  ctx.fixtures['quietRepo'] = { dir };
});

bdd.given('一个含空 llmanspec/theorems 目录的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-strict-empty-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  ctx.fixtures['quietRepo'] = { dir };
});

bdd.given('一个仅含 deprecated 人类定理的临时仓库', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-strict-deprecated-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(
    join(dir, 'llmanspec', 'theorems', 'guard.yaml'),
    [
      'id: guard',
      'title: Guard',
      'statement: |-',
      '  v1',
      'rationale: |-',
      '  Because it matters.',
      'status: deprecated',
    ].join('\n') + '\n',
  );
  ctx.fixtures['quietRepo'] = { dir };
});

function runQuietCli(ctx: { fixtures: Record<string, unknown> }, args: string[]): void {
  const { dir } = ctx.fixtures['quietRepo'] as { dir: string };
  try {
    ctx.fixtures['quietRes'] = runCli(args, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

bdd.when('运行 theorem check --quiet', (ctx) => {
  runQuietCli(ctx, ['theorem', 'check', '--quiet']);
});

bdd.when('运行 theorem check --strict --quiet', (ctx) => {
  runQuietCli(ctx, ['theorem', 'check', '--strict', '--quiet']);
});

bdd.when('运行 theorem check --quiet --json', (ctx) => {
  runQuietCli(ctx, ['theorem', 'check', '--quiet', '--json']);
});

bdd.when('运行 theorem check --require-theorems --quiet', (ctx) => {
  runQuietCli(ctx, ['theorem', 'check', '--require-theorems', '--quiet']);
});

bdd.when('运行 theorem check --strict 与 theorem check --require-theorems', (ctx) => {
  const { dir } = ctx.fixtures['quietRepo'] as { dir: string };
  try {
    const strictRes = runCli(['theorem', 'check', '--strict'], dir);
    const requireRes = runCli(['theorem', 'check', '--require-theorems'], dir);
    ctx.fixtures['strictRes'] = { strictRes, requireRes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.when('运行 theorem check --strict', (ctx) => {
  const { dir } = ctx.fixtures['quietRepo'] as { dir: string };
  try {
    ctx.fixtures['strictRes'] = { strictRes: runCli(['theorem', 'check', '--strict'], dir) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.thenStep(
  'theorem check --strict 退出码为 0 且 --require-theorems 以非零退出码拒绝并提示目录必须存在',
  (ctx) => {
    const res = ctx.fixtures['strictRes'] as {
      strictRes: QuietResult;
      requireRes: QuietResult;
    };
    if (res.strictRes.status !== 0) {
      throw new Error(
        `zero-theorem workspace must pass check --strict, got ${String(res.strictRes.status)}: ${res.strictRes.stderr}`,
      );
    }
    if (res.requireRes.status === 0) {
      throw new Error('--require-theorems must reject a project without llmanspec/theorems/');
    }
    const text = res.requireRes.stderr + res.requireRes.stdout;
    if (!text.includes('llmanspec/theorems/') || !text.includes('exist')) {
      throw new Error(`--require-theorems must report the missing directory: ${text}`);
    }
  },
);

bdd.thenStep(
  'theorem check --strict 退出码为 0 且 --require-theorems 以非零退出码拒绝并提示至少一条 active 定理',
  (ctx) => {
    const res = ctx.fixtures['strictRes'] as {
      strictRes: QuietResult;
      requireRes: QuietResult;
    };
    if (res.strictRes.status !== 0) {
      throw new Error(
        `empty theorem directory must pass check --strict, got ${String(res.strictRes.status)}: ${res.strictRes.stderr}`,
      );
    }
    if (res.requireRes.status === 0) {
      throw new Error('--require-theorems must reject an empty theorem directory');
    }
    const text = res.requireRes.stderr + res.requireRes.stdout;
    if (!text.includes('at least one active theorem')) {
      throw new Error(`--require-theorems must demand an active theorem: ${text}`);
    }
  },
);

bdd.thenStep('退出码为 1 且提示至少需要一条 active 定理', (ctx) => {
  const res = ctx.fixtures['strictRes'] as { strictRes: QuietResult };
  if (res.strictRes.status !== 1) {
    throw new Error(
      `deprecated-only theorem set must fail check --strict, got ${String(res.strictRes.status)}`,
    );
  }
  const text = res.strictRes.stderr + res.strictRes.stdout;
  if (!text.includes('strict mode requires at least one active theorem')) {
    throw new Error(`strict must demand an active theorem: ${text}`);
  }
});

bdd.thenStep('退出码为 0 且 stdout 与 stderr 均为空', (ctx) => {
  const res = ctx.fixtures['quietRes'] as QuietResult;
  if (res.status !== 0) {
    throw new Error(`quiet healthy pass must exit 0, got ${String(res.status)}`);
  }
  if (res.stdout !== '') {
    throw new Error(`quiet healthy pass must print nothing, got ${JSON.stringify(res.stdout)}`);
  }
  if (res.stderr !== '') {
    throw new Error(`quiet healthy pass must print nothing, got ${JSON.stringify(res.stderr)}`);
  }
});

bdd.thenStep('退出码为 0 且 stdout 为空且 stderr 含定理锁状态提醒', (ctx) => {
  const res = ctx.fixtures['quietRes'] as QuietResult;
  if (res.status !== 0) {
    throw new Error(`degraded quiet pass must exit 0, got ${String(res.status)}`);
  }
  if (res.stdout !== '') {
    throw new Error(
      `degraded quiet pass must keep stdout empty, got ${JSON.stringify(res.stdout)}`,
    );
  }
  if (!/项目定理 \(theorem\) 校验：S(3|4|5|8)/u.test(res.stderr)) {
    throw new Error(`missing lock reminder: ${JSON.stringify(res.stderr)}`);
  }
  if (!res.stderr.includes('lock')) {
    throw new Error(`reminder must mention locking: ${JSON.stringify(res.stderr)}`);
  }
});

bdd.thenStep('退出码为 2 且 stderr 含 "--quiet cannot be combined"', (ctx) => {
  const res = ctx.fixtures['quietRes'] as QuietResult;
  if (res.status !== 2) {
    throw new Error(`machine-output conflict must exit 2, got ${String(res.status)}`);
  }
  if (!res.stderr.includes('--quiet cannot be combined')) {
    throw new Error(`missing conflict text: ${JSON.stringify(res.stderr)}`);
  }
});

bdd.thenStep('退出码为 1 且 stdout 含 "ok: false" 且 stderr 含 "theorem check failed"', (ctx) => {
  const res = ctx.fixtures['quietRes'] as QuietResult;
  if (res.status !== 1) {
    throw new Error(`quiet failure must exit 1, got ${String(res.status)}`);
  }
  if (!res.stdout.includes('ok: false')) {
    throw new Error(`failure report must stay on stdout: ${JSON.stringify(res.stdout)}`);
  }
  if (!res.stderr.includes('theorem check failed')) {
    throw new Error(`missing failure line: ${JSON.stringify(res.stderr)}`);
  }
});

bdd.given('一个含两个同级已绑定活跃分支且均改动同一 specs 文件的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const specsDir = join(repo.root, 'llmanspec', 'specs');
  mkdirSync(specsDir, { recursive: true });
  writeFileSync(
    join(specsDir, 'shared.feature'),
    '# language: zh-CN\n# purpose: 共享能力\n功能: shared\n',
  );
  for (const id of ['sib-a', 'sib-b']) {
    const dir = join(repo.root, 'llmanspec', 'changes', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'proposal.md'),
      `---\ndepends_on: []\ntitle: 同级${id}\n---\n\n## Why\n${id}\n`,
    );
  }
  repo.run('git', ['add', '-A']);
  repo.run('git', [...gitCommit, 'seed siblings']);

  for (const id of ['sib-a', 'sib-b']) {
    repo.run('git', ['switch', 'main']);
    const started = repo.run('bun', [CLI, 'change', 'start', id]);
    if (started.code !== 0) {
      throw new Error(`start ${id} failed: ${started.stdout}${started.stderr}`);
    }
    writeFileSync(
      join(specsDir, 'shared.feature'),
      `# language: zh-CN\n# purpose: 共享能力-${id}\n功能: shared\n`,
    );
    repo.run('git', ['add', '-A']);
    repo.run('git', [...gitCommit, `feat: ${id} edits shared spec`]);
  }
  repo.run('git', ['switch', 'main']);
  ctx.fixtures['验证仓库'] = { repo };
});

bdd.thenStep('输出含 concurrent spec overlap 的 WARNING', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  const parsed = JSON.parse(r.stdout) as {
    items: { issues: { level: string; message: string }[] }[];
  };
  const hit = parsed.items
    .flatMap((i) => i.issues)
    .find((x) => x.level === 'WARNING' && x.message.includes('concurrent spec overlap'));
  if (hit === undefined) {
    throw new Error(`expected concurrent spec overlap WARNING in:\n${r.stdout}`);
  }
});

bdd.when(
  '在其中一个 change 的 depends_on 声明依赖另一 change 后再次运行 validate --changes --json',
  (ctx) => {
    const { repo } = requireValidateRepo(ctx);
    repo.run('git', ['switch', 'sdd/sib-b']);
    const pPath = join(repo.root, 'llmanspec', 'changes', 'sib-b', 'proposal.md');
    const updated = readFileSync(pPath, 'utf8').replace('depends_on: []', 'depends_on: [sib-a]');
    writeFileSync(pPath, updated);
    repo.run('git', ['add', '-A']);
    repo.run('git', [...gitCommit, 'docs: declare depends_on']);
    repo.run('git', ['switch', 'main']);
    ctx.fixtures['命令结果'] = runCliCombined(repo, ['validate', '--changes', '--json']);
  },
);

bdd.thenStep('不再报 concurrent spec overlap 告警', (ctx) => {
  const r = ctx.fixtures['命令结果'] as { code: number; stdout: string };
  const parsed = JSON.parse(r.stdout) as {
    items: { issues: { level: string; message: string }[] }[];
  };
  const hit = parsed.items
    .flatMap((i) => i.issues)
    .find((x) => x.message.includes('concurrent spec overlap'));
  if (hit !== undefined) {
    throw new Error(`unexpected concurrent spec overlap issue:\n${r.stdout}`);
  }
});

bdd.when('以 json 模式运行 theorem list', (ctx) => {
  const r = runCli(['theorem', 'list', '--json']);
  ctx.fixtures['r218Res'] = r;
});

bdd.thenStep('notice 为中文项目定理只读声明且 stateCode 与 items 键名保持英文', (ctx) => {
  const r = ctx.fixtures['r218Res'] as { status: number | null; stdout: string; stderr: string };
  if (r.status !== 0) {
    throw new Error(`theorem list --json failed: ${r.stderr}`);
  }
  const parsed = JSON.parse(r.stdout) as {
    notice?: string;
    stateCode?: string;
    items?: unknown[];
  };
  if (
    typeof parsed.notice !== 'string' ||
    !parsed.notice.includes('项目定理（人类维护，只读）') ||
    parsed.notice.includes('Human Theorems')
  ) {
    throw new Error(`unexpected theorem list notice: ${String(parsed.notice)}`);
  }
  if (typeof parsed.stateCode !== 'string' || !Array.isArray(parsed.items)) {
    throw new Error(`missing English machine keys in: ${r.stdout}`);
  }
});
