import { expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ETHICS_KEYS, runInit, updateFileWithMarkers } from '@llman-sdd/core';

import {
  BASELINE_DIR,
  REPO_SKILLS_DIR,
  type TreeDiff,
  assertRepoConfigMatchesGolden,
  diffRepoSkills,
  diffTrees,
  formatTreeDiffs,
  normalizeTree,
} from '../../golden/lib.ts';
import { makeNodeIo } from '../../helpers/nodeIo.ts';
import { bdd } from '../runner.ts';
import { REPO_ROOT, runCli } from './shared.ts';

bdd.given('本仓库的等价 config(zh-Hans 与 bdd 配置)', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-sdd-init-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(
    join(root, 'llmanspec', 'config.yaml'),
    'schema: spec-driven\nlocale: zh-Hans\n\nspecs:\n  check_command: "bun test tests/bdd"\n',
  );
  ctx.fixtures['init'] = { root };
});

bdd.when('渲染 specs skill 与核心模板', (ctx) => {
  const zhRoot = (ctx.fixtures['init'] as { root: string }).root;
  runInit(
    makeNodeIo(zhRoot),
    { exists: (p) => existsSync(p), readText: (p) => readFileSync(p, 'utf8') },
    { update: true, skills: true, version: '0.1.0' },
  );
  ctx.fixtures['配对判据产物'] = {
    zh: readFileSync(join(zhRoot, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'), 'utf8'),
  };
});

bdd.thenStep('产物含「可执行场景优先」判据与分层图对齐指引', (ctx) => {
  const r = ctx.fixtures['配对判据产物'] as { zh: string };
  for (const marker of ['可执行场景优先判据', '@state', '@flow', '@nodes', '引用']) {
    if (!r.zh.includes(marker)) {
      throw new Error(`zh-Hans specs render lacks required marker: ${marker}`);
    }
  }
});

bdd.thenStep('zh-Hans 产物含该判据', (ctx) => {
  const r = ctx.fixtures['配对判据产物'] as { zh: string };
  if (!r.zh.includes('嵌套 `场景:`')) {
    throw new Error('zh-Hans render lacks the triage rule body');
  }
});

bdd.thenStep('zh-Hans 产物含 authoring helpers 引导标识', (ctx) => {
  const r = ctx.fixtures['配对判据产物'] as { zh: string };
  if (!r.zh.includes('结构化助手优先') || !r.zh.includes('spec next-req-id')) {
    throw new Error('zh-Hans specs render lacks the authoring-helpers guidance');
  }
});

bdd.when('渲染全部 skills', (ctx) => {
  const root = (ctx.fixtures['init'] as { root: string }).root;
  runInit(
    makeNodeIo(root),
    { exists: (p) => existsSync(p), readText: (p) => readFileSync(p, 'utf8') },
    { update: true, skills: true, version: '0.1.0' },
  );
});

const assertMatchesGoldenBaseline = (producedSkillsDir: string): void => {
  const diffs = diffTrees(
    normalizeTree(join(BASELINE_DIR, 'skills')),
    normalizeTree(producedSkillsDir),
  );
  if (diffs.length > 0) {
    throw new Error(`golden baseline (skills) mismatch:\n${formatTreeDiffs(diffs)}`);
  }
};

bdd.thenStep('与 golden 基线归一化版本号后 diff 为空', (ctx) => {
  const root = (ctx.fixtures['init'] as { root: string }).root;
  assertMatchesGoldenBaseline(join(root, '.agents', 'skills'));
});

bdd.thenStep('每个 SKILL.md 通过 ethics 治理门', (ctx) => {
  const root = (ctx.fixtures['init'] as { root: string }).root;
  const skillsDir = join(root, '.agents', 'skills');
  for (const dir of readdirSync(skillsDir)) {
    const content = readFileSync(join(skillsDir, dir, 'SKILL.md'), 'utf8');
    for (const key of ETHICS_KEYS) {
      if (!content.includes(key)) throw new Error(`${dir}/SKILL.md missing ethics key ${key}`);
    }
  }
});

bdd.thenStep('studio 技能含 Studio CLI 协商指引且符合命令面门禁', (ctx) => {
  const root = (ctx.fixtures['init'] as { root: string }).root;
  const collab = readFileSync(
    join(root, '.agents', 'skills', 'llman-sdd-studio', 'playbooks', 'collab.md'),
    'utf8',
  );
  for (const marker of [
    'llman-sdd studio diff',
    'llman-sdd studio validate',
    'llman-sdd studio comment reply',
    'llman-sdd studio revise',
  ]) {
    if (!collab.includes(marker)) {
      throw new Error(`llman-sdd-studio/playbooks/collab.md missing Studio CLI marker: ${marker}`);
    }
  }
});

bdd.thenStep(
  'studio drift 子手册包含四类直改代码分流法则与 studio drift 命令指引且顶层通过 ethics 门禁',
  (ctx) => {
    const root = (ctx.fixtures['init'] as { root: string }).root;
    const top = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-studio', 'SKILL.md'),
      'utf8',
    );
    const drift = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-studio', 'playbooks', 'drift.md'),
      'utf8',
    );
    for (const marker of ['llman-sdd studio drift', '四类直改代码分流法则', '--write-state']) {
      if (!drift.includes(marker)) {
        throw new Error(`llman-sdd-studio/playbooks/drift.md missing required marker: ${marker}`);
      }
    }
    for (const key of ETHICS_KEYS) {
      if (!top.includes(key)) {
        throw new Error(`llman-sdd-studio/SKILL.md missing ethics key: ${key}`);
      }
    }
  },
);

bdd.thenStep(
  'specs doctor 子手册含 Features/Gherkin 章节与人裁决步骤且 specs 技能含就地改绑定与 check_dangling_bdd_command 指引',
  (ctx) => {
    const root = (ctx.fixtures['init'] as { root: string }).root;
    const top = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'),
      'utf8',
    );
    const doctor = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-specs', 'playbooks', 'doctor.md'),
      'utf8',
    );
    for (const marker of [
      'Features/Gherkin',
      'llman-sdd validate --specs --check --strict',
      'llman-sdd spec unbound',
      'check_dangling_bdd_command',
      '人类裁决',
    ]) {
      if (!doctor.includes(marker)) {
        throw new Error(`llman-sdd-specs/playbooks/doctor.md missing required marker: ${marker}`);
      }
    }
    for (const marker of [
      '就地改绑定',
      'check_dangling_bdd_command',
      'specs.check_command',
      'validate --all --strict',
      'validate --anchors --strict',
      'specs.anchors.enabled',
      ...ETHICS_KEYS,
    ]) {
      if (!top.includes(marker)) {
        throw new Error(`llman-sdd-specs/SKILL.md missing required marker: ${marker}`);
      }
    }
  },
);

bdd.thenStep(
  'specs 技能与图方言参考包含选型矩阵与 studio validate --specs 指引且顶层通过 ethics 门禁',
  (ctx) => {
    const root = (ctx.fixtures['init'] as { root: string }).root;
    const top = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-specs', 'SKILL.md'),
      'utf8',
    );
    const dsl = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-specs', 'references', 'graph-dsl.md'),
      'utf8',
    );
    for (const marker of [
      'llman-sdd studio validate --specs',
      'llman-sdd spec transitions',
      'llman-sdd validate --specs --strict',
      'llman-sdd studio serve',
      '@state',
      '@flow',
      '@nodes',
      '@decision_table',
      '引用',
      '验证',
      '当前',
      '触发',
      '目标',
      '表格结构合法',
      '项目测试',
    ]) {
      if (!dsl.includes(marker)) {
        throw new Error(
          `llman-sdd-specs/references/graph-dsl.md missing required marker: ${marker}`,
        );
      }
    }
    for (const key of ETHICS_KEYS) {
      if (!top.includes(key)) {
        throw new Error(`llman-sdd-specs/SKILL.md missing ethics key: ${key}`);
      }
    }
  },
);

bdd.thenStep(
  'studio onboard 与 collab 子手册含反向提炼与协商回执指引且顶层通过 ethics 门禁',
  (ctx) => {
    const root = (ctx.fixtures['init'] as { root: string }).root;
    const top = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-studio', 'SKILL.md'),
      'utf8',
    );
    const onboard = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-studio', 'playbooks', 'onboard.md'),
      'utf8',
    );
    const collab = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-studio', 'playbooks', 'collab.md'),
      'utf8',
    );
    for (const marker of ['llman-sdd studio serve', 'llman-sdd studio validate']) {
      if (!onboard.includes(marker)) {
        throw new Error(`llman-sdd-studio/playbooks/onboard.md missing marker: ${marker}`);
      }
    }
    for (const marker of [
      'llman-sdd studio diff',
      'llman-sdd studio comment reply',
      'llman-sdd studio revise',
    ]) {
      if (!collab.includes(marker)) {
        throw new Error(`llman-sdd-studio/playbooks/collab.md missing marker: ${marker}`);
      }
    }
    for (const key of ETHICS_KEYS) {
      if (!top.includes(key)) {
        throw new Error(`llman-sdd-studio/SKILL.md missing ethics key: ${key}`);
      }
    }
  },
);

bdd.when('比对仓库自带 skills 与 golden 基线', (ctx) => {
  assertRepoConfigMatchesGolden();
  ctx.fixtures['自带skills差异'] = diffRepoSkills();
});

bdd.thenStep('自带 skills 比对无差异', (ctx) => {
  const diffs = ctx.fixtures['自带skills差异'] as TreeDiff[];
  if (diffs.length > 0) {
    throw new Error(`.agents/skills is stale (run init --update):\n${formatTreeDiffs(diffs)}`);
  }
});

bdd.given('仓库自带 skills 的临时副本中 "{file}" 被改动', (ctx, file) => {
  const copy = mkdtempSync(join(tmpdir(), 'llman-sdd-skills-copy-'));
  cpSync(REPO_SKILLS_DIR, copy, { recursive: true });
  writeFileSync(join(copy, file), `${readFileSync(join(copy, file), 'utf8')}\nstale line\n`);
  ctx.fixtures['自带skills副本'] = { dir: copy, statusBefore: gitStatus() };
});

bdd.when('比对该副本与 golden 基线', (ctx) => {
  const { dir } = ctx.fixtures['自带skills副本'] as { dir: string };
  ctx.fixtures['自带skills差异'] = diffRepoSkills(dir);
});

bdd.thenStep('比对报出 "{file}" 为内容不同', (ctx, file) => {
  const diffs = ctx.fixtures['自带skills差异'] as TreeDiff[];
  if (!diffs.some((d) => d.file === file && d.kind === 'changed')) {
    throw new Error(`expected ${file} reported as changed, got:\n${formatTreeDiffs(diffs)}`);
  }
});

bdd.thenStep('仓库工作区未被改动', (ctx) => {
  const { statusBefore } = ctx.fixtures['自带skills副本'] as { statusBefore: string };
  if (gitStatus() !== statusBefore) throw new Error('repo working tree changed during the check');
});

function gitStatus(): string {
  return spawnSync('git', ['status', '--porcelain'], { cwd: REPO_ROOT, encoding: 'utf8' }).stdout;
}

bdd.given('一个空的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-initcli-'));
  ctx.fixtures['init工作区'] = { root };
});

bdd.when('运行 init 指向不存在的子目录', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const proc = runCli(['init', 'deep/nested/proj'], root);
  ctx.fixtures['init结果'] = { code: proc.status ?? 1, root };
});

bdd.thenStep('产物面完整落在该子目录下', (ctx) => {
  const { code, root } = ctx.fixtures['init结果'] as { code: number; root: string };
  if (code !== 0) throw new Error('init to subdirectory failed');
  for (const rel of [
    'deep/nested/proj/llmanspec/config.yaml',
    'deep/nested/proj/llmanspec/AGENTS.md',
    'deep/nested/proj/.agents/skills',
  ]) {
    if (!existsSync(join(root, rel))) throw new Error(`missing: ${rel}`);
  }
});

bdd.when('运行 init --lang zh-Hans', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const alias = runCli(['init', '--lang', 'zh-Hans'], root);
  const both = runCli(['init', '--lang', 'en', '--locale', 'zh-Hans'], root);
  ctx.fixtures['lang结果'] = {
    aliasCode: alias.status ?? 1,
    bothCode: both.status ?? 0,
    root,
  };
});

bdd.thenStep('config locale 为 zh-Hans 且同给两个别名报错', (ctx) => {
  const { aliasCode, bothCode, root } = ctx.fixtures['lang结果'] as {
    aliasCode: number;
    bothCode: number;
    root: string;
  };
  if (aliasCode !== 0) throw new Error('--lang alias failed');
  if (bothCode === 0) throw new Error('giving both aliases should fail');
  const config = readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8');
  if (!config.includes('zh-Hans')) throw new Error(`locale not zh-Hans:\n${config}`);
});

bdd.given('一个 locale 为 zh-Hans 的已初始化工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-loc-zh-'));
  const seed = runCli(['init', '--locale', 'zh-Hans'], root);
  if ((seed.status ?? 1) !== 0) throw new Error(`seed init failed: ${seed.stderr ?? ''}`);
  ctx.fixtures['init工作区'] = { root };
});

bdd.given('一个 config.yaml 无 locale 键的已初始化工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-loc-nokey-'));
  const seed = runCli(['init', '--locale', 'zh-Hans'], root);
  if ((seed.status ?? 1) !== 0) throw new Error(`seed init failed: ${seed.stderr ?? ''}`);
  const cfg = join(root, 'llmanspec', 'config.yaml');
  writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/^locale:.*\n/mu, ''));
  ctx.fixtures['init工作区'] = { root };
});

bdd.when('运行 init --update --locale en', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const proc = runCli(['init', '--update', '--locale', 'en'], root);
  ctx.fixtures['locale结果'] = {
    code: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    root,
  };
});

bdd.when('运行 init --update --locale zh-Hans', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const proc = runCli(['init', '--update', '--locale', 'zh-Hans'], root);
  ctx.fixtures['locale结果'] = {
    code: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    root,
  };
});

bdd.when('运行 init --update', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const proc = runCli(['init', '--update'], root);
  ctx.fixtures['locale结果'] = {
    code: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    root,
  };
});

bdd.thenStep('llmanspec/AGENTS.md 托管块仍为 zh-Hans 渲染且 config locale 保持 zh-Hans', (ctx) => {
  const { code, stderr, root } = ctx.fixtures['locale结果'] as {
    code: number;
    stderr: string;
    root: string;
  };
  if (code !== 0) throw new Error(`update failed:\n${stderr}`);
  if (stderr.includes('WARNING')) throw new Error(`unexpected warning:\n${stderr}`);
  if (
    !readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8').includes(
      '最高优先级：项目定理（人类维护，只读）',
    )
  ) {
    throw new Error('llmanspec managed block is not zh-Hans rendered');
  }
  if (!/^locale: zh-Hans$/mu.test(readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8'))) {
    throw new Error('config locale was overwritten by the option');
  }
});

bdd.thenStep('llmanspec/AGENTS.md 托管块为 zh-Hans 渲染且 stderr 含缺键 WARNING', (ctx) => {
  const { code, stderr, root } = ctx.fixtures['locale结果'] as {
    code: number;
    stderr: string;
    root: string;
  };
  if (code !== 0) throw new Error(`update failed:\n${stderr}`);
  if (!stderr.includes('WARNING') || !stderr.includes("'zh-Hans'")) {
    throw new Error(`missing fallback WARNING:\n${stderr}`);
  }
  if (
    !readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8').includes(
      '最高优先级：项目定理（人类维护，只读）',
    )
  ) {
    throw new Error('llmanspec managed block is not zh-Hans rendered');
  }
});

bdd.given('含双标记的 AGENTS.md 内容样例集(块体可替换、END 先于 START、标记缺失)', (ctx) => {
  ctx.fixtures['marker样例'] = {
    ordered: '<!-- LLMANSPEC:START -->\nold body\n<!-- LLMANSPEC:END -->\n\n# Project\n',
    reversed: '<!-- LLMANSPEC:END -->\nold body\n<!-- LLMANSPEC:START -->\n',
    missing: '# Project\n',
  };
});

bdd.when('逐样例执行块体更新', (ctx) => {
  const samples = ctx.fixtures['marker样例'] as {
    ordered: string;
    reversed: string;
    missing: string;
  };
  const results: Record<string, string> = {
    ordered: updateFileWithMarkers(samples.ordered, 'NEW BODY'),
  };
  try {
    updateFileWithMarkers(samples.reversed, 'NEW BODY');
    results['reversed'] = 'no-error';
  } catch {
    results['reversed'] = 'error';
  }
  results['missing'] = updateFileWithMarkers(samples.missing, 'NEW BODY');
  ctx.fixtures['marker结果'] = results;
});

bdd.thenStep(
  '双标记有序样例块体被替换且标记外内容保留、逆序样例报错、缺失样例整块前置插入',
  (ctx) => {
    const r = ctx.fixtures['marker结果'] as Record<string, string>;
    if (!r['ordered']?.includes('NEW BODY') || r['ordered'].includes('old body')) {
      throw new Error(`ordered body not replaced:\n${r['ordered']}`);
    }
    if (!r['ordered'].endsWith('\n\n# Project\n')) {
      throw new Error(`ordered content below END not preserved:\n${r['ordered']}`);
    }
    if (r['reversed'] !== 'error')
      throw new Error(`reversed markers did not error: ${r['reversed']}`);
    const missing = r['missing'] ?? '';
    if (
      !missing.startsWith('<!-- LLMANSPEC:START -->') ||
      !missing.includes('NEW BODY') ||
      !missing.includes('# Project')
    ) {
      throw new Error(`missing-marker sample not prepended:\n${missing}`);
    }
  },
);

bdd.when('检查 qa 门禁聚合配置', (ctx) => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  const qaRunner = readFileSync(join(REPO_ROOT, 'scripts', 'qa.ts'), 'utf8');
  ctx.fixtures['qa配置'] = {
    pkgScripts: pkg.scripts ?? {},
    qaRunner,
    hasStcScript: existsSync(join(REPO_ROOT, 'scripts', 'check-stc.ts')),
  };
});

bdd.thenStep(
  'scripts/qa.ts 与 package.json 不含 check:stc 且 scripts/check-stc.ts 不存在',
  (ctx) => {
    const cfg = ctx.fixtures['qa配置'] as {
      pkgScripts: Record<string, string>;
      qaRunner: string;
      hasStcScript: boolean;
    };
    const problems: string[] = [];
    if (cfg.qaRunner.includes('check:stc')) problems.push('scripts/qa.ts 仍含 check:stc');
    if ('check:stc' in cfg.pkgScripts) problems.push('package.json 仍含 check:stc');
    if (cfg.hasStcScript) problems.push('scripts/check-stc.ts 仍存在');
    if (problems.length > 0) throw new Error(problems.join('; '));
  },
);

bdd.thenStep('gitignore 含 eval-local-results 与 groups-yaml 两行', (ctx) => {
  const gi = readFileSync(join(REPO_ROOT, '.gitignore'), 'utf8');
  const problems: string[] = [];
  if (!/^\.local\/eval\/$/mu.test(gi)) problems.push('.gitignore 缺 .local/eval/(pi-config 所在)');
  if (!/^eval\/groups\.yaml$/mu.test(gi))
    problems.push('.gitignore 缺 eval/groups.yaml(明文密钥合法落点)');
  if (problems.length > 0) throw new Error(problems.join('; '));
});

bdd.when('渲染全部 skills 与 llmanspec AGENTS 模板', (ctx) => {
  const cfg =
    (ctx.fixtures['init'] as { cfg?: string } | undefined)?.cfg ??
    'schema: spec-driven\nlocale: zh-Hans\n';
  const root = mkdtempSync(join(tmpdir(), 'llman-sdd-r163-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), cfg);
  runCli(['init', '--update', root], root);
  ctx.fixtures['r163Root'] = root;
});

bdd.thenStep(
  'llmanspec AGENTS 含人类定理只读冲突停机升级与 CLI 输出关注约束且全部顶层技能通过 ethics 门禁',
  (ctx) => {
    const root = ctx.fixtures['r163Root'] as string;
    try {
      const agents = readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8');
      for (const marker of ['llmanspec/theorems/', 'theorem list', '冲突停机协议', '[hint]']) {
        if (!agents.includes(marker)) {
          throw new Error(`llmanspec/AGENTS.md missing required governance marker: ${marker}`);
        }
      }
      const skillDir = join(root, '.agents', 'skills');
      const skillNames = readdirSync(skillDir);
      if (skillNames.length !== 5) {
        throw new Error(`expected 5 rendered domain skills, got ${String(skillNames.length)}`);
      }
      for (const skill of skillNames) {
        const content = readFileSync(join(root, '.agents', 'skills', skill, 'SKILL.md'), 'utf8');
        for (const key of ETHICS_KEYS) {
          if (!content.includes(key)) {
            throw new Error(`${skill}/SKILL.md missing ethics key ${key}`);
          }
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
const COMPLETE_UNCOMMENT_CONFIG = [
  '#:schema https://example.test/uncomment.schema.json',
  '',
  '[global]',
  'remove_todos = false',
  'preserve_patterns = [',
  '  "@llmanspec:",',
  '  "LLMANSPEC:",',
  ']',
  'exclude = [',
  '  "llmanspec/**",',
  '  ".llman-sdd/**",',
  '  ".agents/skills/llman-sdd-*/**",',
  ']',
  '',
].join('\n');

const UNCOMMENT_CONFIG_SEEDS: Record<string, Record<string, string>> = {
  无文件: {},
  三份文件: {
    '.uncomment.toml': '[global]\npreserve_patterns = ["@llmanspec:"]\n',
    '.uncommentrc.toml':
      '# rc marker\n[global]\npreserve_patterns = ["@llmanspec:", "LLMANSPEC:"]\n',
    'uncomment.toml':
      '# legacy marker\n[global]\npreserve_patterns = ["@llmanspec:", "LLMANSPEC:"]\n',
  },
  '缺 global 表': { '.uncomment.toml': '[lint]\nrequire_issue_key = true\n' },
  部分条目: {
    '.uncomment.toml': [
      '#:schema https://example.test/uncomment.schema.json',
      '# keep this comment',
      '',
      '[global]',
      'remove_todos = false',
      'preserve_patterns = ["@llmanspec:"]',
      '',
      '[lint]',
      'require_issue_key = true',
      '',
    ].join('\n'),
  },
  全部条目: { '.uncomment.toml': COMPLETE_UNCOMMENT_CONFIG },
  '损坏 TOML': { '.uncomment.toml': '[global\npreserve_patterns = [\n' },
  非法类型: { '.uncomment.toml': '[global]\npreserve_patterns = "@llmanspec:"\n' },
};

const UNCOMMENT_REQUIRED_ENTRIES = [
  '@llmanspec:',
  'LLMANSPEC:',
  'llmanspec/**',
  '.llman-sdd/**',
  '.agents/skills/llman-sdd-*/**',
];

function uncommentWorkspace(ctx: { fixtures: Record<string, unknown> }): {
  root: string;
  before: Record<string, string>;
} {
  const fixture = ctx.fixtures['uncomment配置'] as {
    root: string;
    before: Record<string, string>;
  };
  return { root: fixture.root, before: fixture.before };
}

function uncommentRun(ctx: { fixtures: Record<string, unknown> }): {
  code: number;
  stdout: string;
  stderr: string;
} {
  return ctx.fixtures['uncomment结果'] as { code: number; stdout: string; stderr: string };
}

bdd.given('一个 uncomment 配置为 {variant} 的临时工作区', (ctx, variant) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-uncomment-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\nlocale: zh-Hans\n');
  const files = UNCOMMENT_CONFIG_SEEDS[variant] ?? {};
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  ctx.fixtures['init工作区'] = { root };
  ctx.fixtures['uncomment配置'] = { root, variant, before: files };
});

bdd.when('在临时工作区运行 init 与 init --update', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const init = runCli(['init'], root);
  const update = runCli(['init', '--update'], root);
  ctx.fixtures['uncomment结果'] = {
    code: update.status ?? 1,
    stdout: `${init.stdout ?? ''}${update.stdout ?? ''}`,
    stderr: `${init.stderr ?? ''}${update.stderr ?? ''}`,
    root,
  };
});

bdd.when('在临时工作区运行 init --update', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const proc = runCli(['init', '--update'], root);
  ctx.fixtures['uncomment结果'] = {
    code: proc.status ?? 1,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    root,
  };
});

bdd.when('在临时工作区连续两次运行 init --update', (ctx) => {
  const { root } = ctx.fixtures['init工作区'] as { root: string };
  const first = runCli(['init', '--update'], root);
  const second = runCli(['init', '--update'], root);
  ctx.fixtures['uncomment结果'] = {
    code: second.status ?? 1,
    stdout: `${first.stdout ?? ''}${second.stdout ?? ''}`,
    stderr: `${first.stderr ?? ''}${second.stderr ?? ''}`,
    root,
  };
});

bdd.thenStep('不新建任何 uncomment 配置文件且无 uncomment 相关提示', (ctx) => {
  const { root } = uncommentWorkspace(ctx);
  const run = uncommentRun(ctx);
  if (run.code !== 0) throw new Error(`init failed:\n${run.stderr}`);
  for (const name of ['.uncomment.toml', '.uncommentrc.toml', 'uncomment.toml']) {
    if (existsSync(join(root, name))) throw new Error(`unexpected ${name} created`);
  }
  if (`${run.stdout}${run.stderr}`.toLowerCase().includes('uncomment')) {
    throw new Error(`unexpected uncomment notice:\n${run.stdout}${run.stderr}`);
  }
});

bdd.thenStep('仅最高优先级文件被补齐保护条目且低优先级文件逐字节不变', (ctx) => {
  const { root, before } = uncommentWorkspace(ctx);
  const run = uncommentRun(ctx);
  if (run.code !== 0) throw new Error(`init failed:\n${run.stderr}`);
  const top = readFileSync(join(root, '.uncomment.toml'), 'utf8');
  for (const entry of UNCOMMENT_REQUIRED_ENTRIES) {
    if (!top.includes(entry)) throw new Error(`top-priority config missing ${entry}`);
  }
  for (const name of ['.uncommentrc.toml', 'uncomment.toml']) {
    if (readFileSync(join(root, name), 'utf8') !== before[name]) {
      throw new Error(`lower-priority ${name} was modified`);
    }
  }
});

bdd.thenStep('追加 global 表且含全部必选保护条目', (ctx) => {
  const { root } = uncommentWorkspace(ctx);
  const run = uncommentRun(ctx);
  if (run.code !== 0) throw new Error(`init failed:\n${run.stderr}`);
  const content = readFileSync(join(root, '.uncomment.toml'), 'utf8');
  if (!content.includes('[global]')) throw new Error('missing [global] table');
  if (!content.includes('[lint]')) throw new Error('user table was dropped');
  for (const entry of UNCOMMENT_REQUIRED_ENTRIES) {
    if (!content.includes(entry)) throw new Error(`missing required entry ${entry}`);
  }
});

bdd.thenStep('补齐缺失保护条目且保留 schema 头与用户注释与其他表', (ctx) => {
  const { root } = uncommentWorkspace(ctx);
  const run = uncommentRun(ctx);
  if (run.code !== 0) throw new Error(`init failed:\n${run.stderr}`);
  const content = readFileSync(join(root, '.uncomment.toml'), 'utf8');
  for (const marker of [
    '#:schema https://example.test/uncomment.schema.json',
    '# keep this comment',
    '[lint]',
    '"LLMANSPEC:"',
    '".agents/skills/llman-sdd-*/**"',
  ]) {
    if (!content.includes(marker)) throw new Error(`missing preserved marker ${marker}`);
  }
});

bdd.thenStep('配置文件内容逐字节不变且无变更提示', (ctx) => {
  const { root, before } = uncommentWorkspace(ctx);
  const run = uncommentRun(ctx);
  if (run.code !== 0) throw new Error(`init failed:\n${run.stderr}`);
  if (readFileSync(join(root, '.uncomment.toml'), 'utf8') !== before['.uncomment.toml']) {
    throw new Error('config content changed on a satisfied file');
  }
  if (`${run.stdout}${run.stderr}`.includes('patched')) {
    throw new Error(`unexpected patch notice:\n${run.stdout}`);
  }
});

bdd.thenStep('配置文件逐字节保持原样且 stderr 含 WARNING', (ctx) => {
  const { root, before } = uncommentWorkspace(ctx);
  const run = uncommentRun(ctx);
  expect(run.code).toBe(0);
  if (readFileSync(join(root, '.uncomment.toml'), 'utf8') !== before['.uncomment.toml']) {
    throw new Error('unpatchable config was overwritten');
  }
  if (!run.stderr.includes('WARNING')) throw new Error(`missing WARNING:\n${run.stderr}`);
});

bdd.thenStep(
  'review 技能含注释卫生与根因审查侧面及 keep 标记与 uncomment 复跑与 CRITICAL 判据',
  (ctx) => {
    const root = (ctx.fixtures['init'] as { root: string }).root;
    const skill = readFileSync(
      join(root, '.agents', 'skills', 'llman-sdd-review', 'SKILL.md'),
      'utf8',
    );
    for (const marker of [
      '注释卫生与根因审查',
      '~keep',
      'uncomment --check',
      'lint/类型抑制',
      '@llmanspec:',
      'CRITICAL',
      'WARNING',
      'SUGGESTION',
    ]) {
      if (!skill.includes(marker)) {
        throw new Error(`llman-sdd-review/SKILL.md missing marker: ${marker}`);
      }
    }
  },
);

bdd.thenStep('llmanspec AGENTS 托管块含注释纪律提示且未新增独立大段', (ctx) => {
  const root = ctx.fixtures['r163Root'] as string;
  try {
    const agents = readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8');
    for (const marker of ['注释保持克制', '~keep', 'lint 抑制', '项目定理']) {
      if (!agents.includes(marker)) {
        throw new Error(`llmanspec/AGENTS.md missing comment-discipline marker: ${marker}`);
      }
    }
    const headings = [...agents.matchAll(/^## .+$/gmu)].map((match) => match[0]);
    const expectedHeadings = [
      '## 最高优先级：项目定理（人类维护，只读）',
      '## 任务分流与资产路由',
      '## 收尾门禁与输出铁律',
    ];
    if (headings.join('|') !== expectedHeadings.join('|')) {
      throw new Error(`unexpected sections: ${headings.join(' | ')}`);
    }
    for (const heading of headings) {
      if (heading.includes('注释')) {
        throw new Error(`comment discipline must not become its own section: ${heading}`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
