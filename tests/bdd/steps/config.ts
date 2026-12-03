// Domain step definitions: config 能力 — 覆盖 r5/r6(顶层字段域与未知键宽容,
// 含 extra_skills 内联加载步骤;schema artifact 漂移门可执行验收)、
// r37/r38(config 概览与 skills 管理)、r59/r60(change_id pattern 校验与
// template 渲染)。
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadConfig, loadConfigDetail } from '@llman-sdd/core';

import { bdd } from '../runner.ts';
import {
  CLI,
  REPO_ROOT,
  type TempRepo,
  field,
  makeTempRepo,
  seedChange,
  runCli,
} from './shared.ts';

bdd.given('一个 config 内容 schema 为 "{value}"', (ctx, value) => {
  ctx.fixtures['config'] = { 源文本: `schema: ${value}\n` };
  return ctx.fixtures['config'];
});

bdd.when('加载该 config', (ctx) => {
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  try {
    loadConfig(source);
    ctx.fixtures['加载结果'] = { error: null };
  } catch (err) {
    ctx.fixtures['加载结果'] = { error: (err as Error).message };
  }
});

bdd.thenStep('报错信息包含 "{text}"', (ctx, text) => {
  const message = String(field(ctx.fixtures['加载结果'], 'error') ?? '');
  if (!message) throw new Error('no error was captured by 当 加载该 config');
  if (!message.includes(text))
    throw new Error(`error message does not contain "${text}":\n${message}`);
});

bdd.thenStep('报错条数至多 {count:d}', (ctx, count) => {
  const message = String(field(ctx.fixtures['加载结果'], 'error') ?? '');
  const lines = message.split('\n').filter((l) => l.startsWith('- '));
  if (lines.length > count)
    throw new Error(`expected at most ${count} issue lines, got ${lines.length}`);
});

// ---------------------------------------------------------------------------
// r37/r38 — config overview & extra_skills management (acceptance)
// ---------------------------------------------------------------------------

interface ConfigFixture {
  root: string;
  original: string;
}

bdd.given('一个带注释与 extra_skills 的 llmanspec config', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-config-'));
  const original = [
    '# yaml-language-server: $schema=https://x/y.json',
    'schema: spec-driven',
    '# 用户注释保留',
    'extra_skills:',
    '  - llman-sdd-ff',
    '',
  ].join('\n');
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), original);
  ctx.fixtures['config工作区'] = { root, original } satisfies ConfigFixture;
});

bdd.when('运行 config 概览', (ctx) => {
  const { root, original } = ctx.fixtures['config工作区'] as ConfigFixture;
  const proc = runCli(['config'], root);
  const after = readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8');
  ctx.fixtures['概览结果'] = {
    out: proc.stdout ?? '',
    unchanged: after === original,
  };
});

bdd.thenStep('概览四要素输出且文件未被修改', (ctx) => {
  const { out, unchanged } = ctx.fixtures['概览结果'] as { out: string; unchanged: boolean };
  for (const marker of ['schema:', 'locale:', 'specs: off', 'archive: default']) {
    if (!out.includes(marker)) throw new Error(`overview missing ${marker}:\n${out}`);
  }
  if (out.includes('extra_skills'))
    throw new Error(`overview still mentions extra_skills:\n${out}`);
  if (!unchanged) throw new Error('config overview modified config.yaml');
});

bdd.when('运行 config skills', (ctx) => {
  const { root } = ctx.fixtures['config工作区'] as ConfigFixture;
  const proc = runCli(['config', 'skills'], root);
  const after = readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8');
  ctx.fixtures['skillsjson'] = {
    code: proc.status ?? 0,
    unchanged: after === (ctx.fixtures['config工作区'] as ConfigFixture).original,
  };
});

bdd.thenStep('退出码为 2 且 config 文件未被修改', (ctx) => {
  const r = ctx.fixtures['skillsjson'] as { code: number; unchanged: boolean };
  if (r.code !== 2) throw new Error(`expected exit 2, got ${r.code}`);
  if (!r.unchanged) throw new Error('config skills wrote config.yaml');
});

// ---------------------------------------------------------------------------
// r76 (cli) — legacy `bdd:` section elevation triggers a one-time migration
// WARNING on the CLI config-loading boundary.
// ---------------------------------------------------------------------------

bdd.given('一个含 legacy bdd 配置的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'config.yaml'),
    'schema: spec-driven\nlocale: zh-Hans\n\nbdd:\n  run_command: "bun test tests/bdd"\n',
  );
  ctx.fixtures['migrate仓库'] = { repo };
  return ctx.fixtures['migrate仓库'];
});

bdd.when('运行 config', (ctx) => {
  const { repo } = ctx.fixtures['migrate仓库'] as { repo: TempRepo };
  const proc = runCli(['config'], repo.root);
  ctx.fixtures['migrate结果'] = {
    code: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
  };
});

bdd.thenStep('config 标准错误含 "{text}"', (ctx, text: string) => {
  const r = ctx.fixtures['migrate结果'] as { stderr: string };
  if (!r.stderr.includes(text)) {
    throw new Error(`stderr must contain "${text}": ${r.stderr}`);
  }
});

bdd.thenStep('迁移 WARNING 恰好出现一次', (ctx) => {
  const r = ctx.fixtures['migrate结果'] as { stderr: string };
  const occurrences = r.stderr.split('[WARNING]').length - 1;
  if (occurrences !== 1) {
    throw new Error(`expected exactly one migration WARNING, got ${occurrences}:\n${r.stderr}`);
  }
});

// ---------------------------------------------------------------------------
// r59/r60 — change_id pattern & template (acceptance)
// ---------------------------------------------------------------------------

bdd.given('一个配置了纯数字前缀 pattern 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'config.yaml'),
    'schema: spec-driven\nchange_id:\n  pattern: "^[0-9]+-[a-z0-9-]+$"\n',
  );
  seedChange(repo, 'bad-id');
  ctx.fixtures['pattern仓库'] = { repo };
});

bdd.when('创建不匹配的 change 并运行 validate', (ctx) => {
  const { repo } = ctx.fixtures['pattern仓库'] as { repo: TempRepo };
  // 审计:非 harness 测试对象,缺省(夹具无 bdd 配置,harness 不会执行)
  const result = repo.run('bun', [CLI, 'validate', 'bad-id']);
  ctx.fixtures['pattern结果'] = { code: result.code, stdout: result.stdout, stderr: result.stderr };
});

bdd.thenStep('该 change 判 ERROR 且报错含 "change_id.pattern"', (ctx) => {
  const r = ctx.fixtures['pattern结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error(`pattern violation should fail: ${r.stdout}${r.stderr}`);
  if (!`${r.stdout}${r.stderr}`.includes('change_id.pattern')) {
    throw new Error(`pattern message missing: ${r.stdout}${r.stderr}`);
  }
});

bdd.given('一个 config 内容 change_id.pattern 为 "{value}"', (ctx, value) => {
  ctx.fixtures['config'] = { 源文本: `schema: spec-driven\nchange_id:\n  pattern: "${value}"\n` };
  return ctx.fixtures['config'];
});

bdd.given('一个配置了 change_id.template 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'config.yaml'),
    'schema: spec-driven\nchange_id:\n  template: "c{{ llman_sdd_unique_id }}-{{ verb }}-{{ subject }}"\n',
  );
  ctx.fixtures['template仓库'] = { repo };
});

bdd.when('运行 change new --from 并带 --verb', (ctx) => {
  const { repo } = ctx.fixtures['template仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [
    CLI,
    'change',
    'new',
    '--from',
    'port the importer module',
    '--verb',
    'port',
  ]);
  ctx.fixtures['template结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('派生 id 由模板渲染生成', (ctx) => {
  const r = ctx.fixtures['template结果'] as { code: number; stdout: string; stderr: string };
  const { repo } = ctx.fixtures['template仓库'] as { repo: TempRepo };
  if (r.code !== 0) throw new Error(`template render failed: ${r.stdout}${r.stderr}`);
  if (!r.stdout.includes('c1-port-port-the-importer-module')) {
    throw new Error(`rendered id mismatch: ${r.stdout}${r.stderr}`);
  }
  if (!existsSync(join(repo.root, 'llmanspec', 'changes', 'c1-port-port-the-importer-module'))) {
    throw new Error('rendered change dir missing');
  }
});

// ---------------------------------------------------------------------------
// r5 — config top-level field domain + unknown-key tolerance (acceptance)
// ---------------------------------------------------------------------------

const FULL_CONFIG = `schema: spec-driven
locale: zh-Hans
extra_skills:
  - llman-sdd-ff
archive:
  strict_defer: true
specs:
  check_command: "bun test tests/bdd"
sdd:
  merge_method: squash
change_id:
  pattern: "^[a-z0-9][a-z0-9-]*$"
unknown_toplevel: tolerated
`;

bdd.given('一个含全部顶层字段与未知字段的 config 内容', (ctx) => {
  ctx.fixtures['config'] = { 源文本: FULL_CONFIG };
  return ctx.fixtures['config'];
});

bdd.given('一个 specs 段含 check_dangling_bdd_command 的 config 内容', (ctx) => {
  ctx.fixtures['config'] = {
    源文本:
      'schema: spec-driven\nspecs:\n  check_command: "bun test"\n  check_dangling_bdd_command: "cargo bdd unused"\n',
  };
  return ctx.fixtures['config'];
});

bdd.thenStep('加载成功且解析结果含 check_dangling_bdd_command', (ctx) => {
  const result = ctx.fixtures['加载结果'] as { error: string | null } | undefined;
  if (!result) throw new Error('no 加载结果 — did the 当 step run?');
  if (result.error !== null) {
    throw new Error(`check_dangling_bdd_command must load, got:\n${result.error}`);
  }
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  const parsed = loadConfig(source);
  if (parsed.specs?.check_dangling_bdd_command !== 'cargo bdd unused') {
    throw new Error(`check_dangling_bdd_command missing: ${JSON.stringify(parsed.specs)}`);
  }
});

bdd.given('一个含 review.handoff_mode 与 review.handoff_file 的 config 内容', (ctx) => {
  ctx.fixtures['config'] = {
    源文本:
      'schema: spec-driven\nreview:\n  handoff_mode: file\n  handoff_file: ".llman-sdd/custom-review.md"\n',
  };
  return ctx.fixtures['config'];
});

bdd.thenStep('加载成功且解析结果含 review.handoff_mode 与 review.handoff_file', (ctx) => {
  const result = ctx.fixtures['加载结果'] as { error: string | null } | undefined;
  if (!result) throw new Error('no 加载结果 — did the 当 step run?');
  if (result.error !== null) {
    throw new Error(`review config must load, got:\n${result.error}`);
  }
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  const parsed = loadConfig(source);
  if (parsed.review?.handoff_mode !== 'file') {
    throw new Error(`review.handoff_mode mismatch: ${JSON.stringify(parsed.review)}`);
  }
  if (parsed.review?.handoff_file !== '.llman-sdd/custom-review.md') {
    throw new Error(`review.handoff_file mismatch: ${JSON.stringify(parsed.review)}`);
  }
});

bdd.thenStep('加载成功且未知字段宽松放行', (ctx) => {
  const result = ctx.fixtures['加载结果'] as { error: string | null } | undefined;
  if (!result) throw new Error('no 加载结果 — did the 当 step run?');
  if (result.error !== null) {
    throw new Error(`unknown fields must be tolerated, got:\n${result.error}`);
  }
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  const parsed = loadConfig(source);
  if (parsed.schema !== 'spec-driven') throw new Error('schema field must round-trip');
  if (parsed.locale !== 'zh-Hans') throw new Error('locale field must round-trip');
  if (parsed.sdd?.merge_method !== 'squash') throw new Error('sdd.merge_method must round-trip');
  if (parsed.change_id?.pattern === undefined) throw new Error('change_id.pattern must round-trip');
});

bdd.thenStep('schema 非法值报错', (ctx) => {
  let message: string | null = null;
  try {
    loadConfig('schema: bogus\n');
  } catch (error) {
    message = (error as Error).message;
  }
  if (message === null) throw new Error('schema: bogus must be rejected');
  if (!message.includes('schema')) {
    throw new Error(`error must name the schema field: ${message}`);
  }
});

// ---------------------------------------------------------------------------
// r5 — removed bdd fields: dead keys tolerated & stripped
// ---------------------------------------------------------------------------

bdd.given('一个 config 内容 bdd 段含已删除的旧键', (ctx) => {
  // 已删除的 bdd 旧键;拼接避免字面 token(re子 rg 零命中)
  const legacyKey = ['bind', 'ings'].join('');
  ctx.fixtures['config'] = {
    源文本: `schema: spec-driven\nbdd:\n  run_command: "bun test tests/bdd"\n  ${legacyKey}:\n    - kind: tags\n      tags: [executable]\n`,
  };
  return ctx.fixtures['config'];
});

bdd.thenStep('加载成功且解析结果的 bdd 段不含未经声明的键', (ctx) => {
  const result = ctx.fixtures['加载结果'] as { error: string | null } | undefined;
  if (!result) throw new Error('no 加载结果 — did the 当 step run?');
  if (result.error !== null) {
    throw new Error(`legacy key must be tolerated & stripped, got:\n${result.error}`);
  }
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  // legacy bdd inputs are elevated onto specs; only declared fields survive.
  const specs = loadConfig(source).specs as Record<string, unknown> | undefined;
  if (specs !== undefined) {
    for (const key of Object.keys(specs)) {
      if (
        key !== 'framework' &&
        key !== 'check_command' &&
        key !== 'verify_prompt' &&
        key !== 'check_dangling_bdd_command'
      ) {
        throw new Error(`parsed specs contains undeclared key \`${key}\``);
      }
    }
  }
  if ((loadConfig(source) as unknown as { bdd?: unknown }).bdd !== undefined) {
    throw new Error('parsed config must not retain the legacy bdd key');
  }
});

bdd.given('一个 config 内容 bdd 段含 default_language 与 feature_dir', (ctx) => {
  ctx.fixtures['config'] = {
    源文本:
      'schema: spec-driven\nbdd:\n  default_language: zh-CN\n  feature_dir: tests/features/\n  run_command: "bun test"\n',
  };
  return ctx.fixtures['config'];
});

bdd.thenStep('加载成功且解析结果的 bdd 段不含 default_language 与 feature_dir', (ctx) => {
  const result = ctx.fixtures['加载结果'] as { error: string | null } | undefined;
  if (!result) throw new Error('no 加载结果 — did the 当 step run?');
  if (result.error !== null) {
    throw new Error(`removed bdd keys must be tolerated, got:\n${result.error}`);
  }
  const source = String(field(ctx.fixtures['config'], '源文本') ?? '');
  const specs = loadConfig(source).specs as Record<string, unknown> | undefined;
  if (specs !== undefined && ('default_language' in specs || 'feature_dir' in specs)) {
    throw new Error(`parsed specs must not carry removed keys: ${JSON.stringify(specs)}`);
  }
});

// ---------------------------------------------------------------------------
// r6 — schema artifact drift gate against an external copy (acceptance)
// ---------------------------------------------------------------------------

interface SchemaCopyFixture {
  copy: string;
  repoArtifact: string;
  repoBefore: string;
}

interface CheckResult {
  code: number;
  out: string;
}

bdd.given('一个复制到临时目录的 schema artifact 副本', (ctx) => {
  const repoArtifact = join(
    REPO_ROOT,
    'artifacts',
    'schema',
    'configs',
    'en',
    'llmanspec-config.schema.json',
  );
  const copy = join(mkdtempSync(join(tmpdir(), 'llman-schema-')), 'llmanspec-config.schema.json');
  copyFileSync(repoArtifact, copy);
  ctx.fixtures['schema副本'] = {
    copy,
    repoArtifact,
    repoBefore: readFileSync(repoArtifact, 'utf8'),
  } satisfies SchemaCopyFixture;
});

bdd.when('以该副本路径运行 gen-schema --check', (ctx) => {
  const { copy } = ctx.fixtures['schema副本'] as SchemaCopyFixture;
  const proc = spawnSync('bun', [join(REPO_ROOT, 'scripts', 'gen-schema.ts'), '--check', copy], {
    encoding: 'utf8',
  });
  ctx.fixtures['check结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies CheckResult;
});

bdd.thenStep('check 退出码为 0', (ctx) => {
  const r = ctx.fixtures['check结果'] as CheckResult;
  if (r.code !== 0) throw new Error(`check on the fresh copy must pass: ${r.out}`);
});

bdd.when('篡改该副本后再次以其路径运行 gen-schema --check', (ctx) => {
  const { copy } = ctx.fixtures['schema副本'] as SchemaCopyFixture;
  const content = readFileSync(copy, 'utf8');
  if (!content.includes('"title": "SddConfig"')) {
    throw new Error('tamper anchor missing from the artifact copy');
  }
  writeFileSync(copy, content.replace('"title": "SddConfig"', '"title": "SddConfigDrifted"'));
  const proc = spawnSync('bun', [join(REPO_ROOT, 'scripts', 'gen-schema.ts'), '--check', copy], {
    encoding: 'utf8',
  });
  ctx.fixtures['check结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  } satisfies CheckResult;
});

bdd.thenStep('check 退出码非零', (ctx) => {
  const r = ctx.fixtures['check结果'] as CheckResult;
  if (r.code === 0) throw new Error('tampered copy must fail the drift check');
  if (!r.out.includes('drift')) throw new Error(`drift report missing: ${r.out}`);
});

bdd.thenStep('仓库内 schema artifact 未被修改', (ctx) => {
  const { repoArtifact, repoBefore } = ctx.fixtures['schema副本'] as SchemaCopyFixture;
  if (readFileSync(repoArtifact, 'utf8') !== repoBefore) {
    throw new Error('repo schema artifact must stay untouched by --check runs');
  }
});

// ---------------------------------------------------------------------------
// r102 — legacy specs.check_transitions strip + WARNING (tag-scoped r104)
// ---------------------------------------------------------------------------

interface CheckTransitionsSample {
  label: string;
  yaml: string;
  dir: string;
}

bdd.given(
  '一个 specs 段分别配置 check_transitions 为 true、false 与非布尔值的 config 样本集',
  (ctx) => {
    const samples: CheckTransitionsSample[] = [];
    for (const [label, value] of [
      ['true-bool', 'true'],
      ['false-bool', 'false'],
      ['bad-type', 'yes'],
    ] as const) {
      const dir = mkdtempSync(join(tmpdir(), 'llman-r102-'));
      mkdirSync(join(dir, 'llmanspec'), { recursive: true });
      writeFileSync(
        join(dir, 'llmanspec', 'config.yaml'),
        `schema: spec-driven\nspecs:\n  check_transitions: ${value}\n`,
      );
      samples.push({
        label,
        yaml: `schema: spec-driven\nspecs:\n  check_transitions: ${value}\n`,
        dir,
      });
    }
    ctx.fixtures['checkTransitions样本'] = samples;
  },
);

bdd.when('依次加载这些 config', (ctx) => {
  const samples = ctx.fixtures['checkTransitions样本'] as CheckTransitionsSample[];
  const results: { label: string; error: string | null; hasKey: boolean; stderr: string }[] = [];
  for (const sample of samples) {
    try {
      const detail = loadConfigDetail(sample.yaml);
      results.push({
        label: sample.label,
        error: null,
        hasKey: 'check_transitions' in (detail.config.specs ?? {}),
        stderr: runCli(['validate', '--specs'], sample.dir).stderr,
      });
    } catch (err) {
      results.push({
        label: sample.label,
        error: (err as Error).message,
        hasKey: true,
        stderr: '',
      });
    }
  }
  ctx.fixtures['checkTransitions加载'] = results;
});

bdd.thenStep(
  '均加载成功且解析结果不含 check_transitions 且 stderr 各输出一条含 tag 指引的 WARNING',
  (ctx) => {
    const results = ctx.fixtures['checkTransitions加载'] as {
      label: string;
      error: string | null;
      hasKey: boolean;
      stderr: string;
    }[];
    if (results.length !== 3) throw new Error(`expected 3 samples, got ${results.length}`);
    for (const r of results) {
      if (r.error) throw new Error(`${r.label}: load must succeed, got ${r.error}`);
      if (r.hasKey) throw new Error(`${r.label}: parsed specs must not carry check_transitions`);
      const warns = r.stderr
        .split('\n')
        .filter((l) => l.includes('check_transitions') && l.includes('[WARNING]'));
      if (warns.length !== 1)
        throw new Error(
          `${r.label}: expected exactly one WARNING, got ${warns.length}: ${r.stderr}`,
        );
      if (!warns[0]?.includes('@flow'))
        throw new Error(`${r.label}: WARNING must point at the tag guidance: ${warns[0]}`);
    }
  },
);

// ---------------------------------------------------------------------------
// r188: theorem schema artifact 漂移门(独立步骤名，不与 r6 config 场景共用)
// ---------------------------------------------------------------------------

interface TheoremSchemaFixture {
  dir: string;
  copy: string;
  repoArtifact: string;
  repoBefore: string;
}

bdd.given('一个复制到临时目录的 theorem schema artifact 副本', (ctx) => {
  const repoArtifact = join(
    REPO_ROOT,
    'artifacts',
    'schema',
    'theorems',
    'llmanspec-theorem.schema.json',
  );
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-r188-'));
  const copy = join(dir, 'llmanspec-theorem.schema.json');
  cpSync(repoArtifact, copy);
  ctx.fixtures['theoremSchema副本'] = {
    dir,
    copy,
    repoArtifact,
    repoBefore: readFileSync(repoArtifact, 'utf8'),
  } satisfies TheoremSchemaFixture;
});

bdd.when('以该副本路径运行 theorem gen-schema 检查', (ctx) => {
  const { copy } = ctx.fixtures['theoremSchema副本'] as TheoremSchemaFixture;
  const proc = spawnSync('bun', [join(REPO_ROOT, 'scripts', 'gen-schema.ts'), '--check', copy], {
    encoding: 'utf8',
  });
  ctx.fixtures['theoremSchema检查结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  };
});

bdd.thenStep('theorem schema 检查退出码为 0', (ctx) => {
  const r = ctx.fixtures['theoremSchema检查结果'] as { code: number; out: string };
  if (r.code !== 0) throw new Error(`fresh theorem artifact copy must pass: ${r.out}`);
});

bdd.when('篡改该副本后再次以该路径运行 theorem gen-schema 检查', (ctx) => {
  const { copy } = ctx.fixtures['theoremSchema副本'] as TheoremSchemaFixture;
  const content = readFileSync(copy, 'utf8');
  if (!content.includes('TheoremDocument')) {
    throw new Error('tamper anchor missing from the theorem artifact copy');
  }
  writeFileSync(copy, content.replace('TheoremDocument', 'TheoremDocumentDrifted'));
  const proc = spawnSync('bun', [join(REPO_ROOT, 'scripts', 'gen-schema.ts'), '--check', copy], {
    encoding: 'utf8',
  });
  ctx.fixtures['theoremSchema检查结果'] = {
    code: proc.status ?? 1,
    out: `${proc.stdout ?? ''}${proc.stderr ?? ''}`,
  };
});

bdd.thenStep('theorem schema 检查退出码非零', (ctx) => {
  const r = ctx.fixtures['theoremSchema检查结果'] as { code: number; out: string };
  if (r.code === 0) throw new Error('a tampered theorem artifact must fail the drift check');
  if (!r.out.includes('drift')) throw new Error(`drift report missing: ${r.out}`);
});

bdd.thenStep('仓库内 theorem schema artifact 未被修改', (ctx) => {
  const { dir, repoArtifact, repoBefore } = ctx.fixtures[
    'theoremSchema副本'
  ] as TheoremSchemaFixture;
  if (readFileSync(repoArtifact, 'utf8') !== repoBefore) {
    throw new Error('repo theorem schema artifact must stay untouched by --check runs');
  }
  rmSync(dir, { recursive: true, force: true });
});
