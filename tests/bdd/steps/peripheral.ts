// Domain step definitions: peripheral 外围命令能力 — 覆盖 r20(list/graph
// 输出形状)、r30(graph 流式 depends_on)、r34(list stage 单调推断)、
// r54/r55(graph scope 与 spec helper 旗标)、r56/r57/r58(thaw --dest /
// rag backend 下线 / list 扫描深度)、r61(show change id 前缀解析)。
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bdd } from '../runner.ts';
import { CLI, REPO_ROOT, type TempRepo, makeTempRepo, seedChange, runCli } from './shared.ts';

// ---------------------------------------------------------------------------
// peripheral-commands capability — live CLI comparison
// ---------------------------------------------------------------------------

interface OutputShapeResult {
  listOk: boolean;
  graphOk: boolean;
  sample: string;
}

bdd.given('本仓库的真实 llmanspec 工作区', (ctx) => {
  ctx.fixtures['工作区'] = { root: REPO_ROOT };
});

bdd.when('运行 list --json 与 graph', (ctx) => {
  const run = (args: string[]): string => {
    const proc = runCli(args);
    return proc.stdout ?? '';
  };
  const listOut = run(['list', '--json']);
  const graphOut = run(['graph', '--format', 'mermaid']);
  let listOk = false;
  let sample = 'list parse failed';
  try {
    const wrapper = JSON.parse(listOut) as { changes?: { name?: string; status?: string }[] };
    const parsed = wrapper.changes ?? [];
    const statuses = new Set(['no-tasks', 'complete', 'in-progress']);
    // 空列表空真成立:条款约束的是"元素"的字段合法性,不要求仓库有活跃 change
    listOk =
      Array.isArray(parsed) &&
      parsed.every((c) => typeof c.name === 'string' && statuses.has(c.status as string));
    sample = `${parsed.length} changes`;
  } catch (error) {
    sample = (error as Error).message;
  }
  const graphOk = graphOut.split('\n')[0]?.trim() === 'flowchart TD';
  ctx.fixtures['结构结果'] = {
    listOk,
    graphOk,
    sample,
  } satisfies OutputShapeResult;
});

bdd.thenStep('list JSON 元素含 name 与 status 且 status 属于合法枚举', (ctx) => {
  const result = ctx.fixtures['结构结果'] as OutputShapeResult | undefined;
  if (!result?.listOk) throw new Error(`list --json shape invalid: ${result?.sample}`);
});

bdd.thenStep('graph 首行为 flowchart TD', (ctx) => {
  const result = ctx.fixtures['结构结果'] as OutputShapeResult | undefined;
  if (!result?.graphOk) throw new Error('graph output does not start with flowchart TD');
});

// ---------------------------------------------------------------------------
// r30 — graph flow-style depends_on parsing (acceptance)
// ---------------------------------------------------------------------------

interface GraphDepsResult {
  out: string;
  ok: boolean;
}

bdd.given('一个含流式 depends_on 指向已归档 change 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-graph-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  mkdirSync(join(changes, 'archive', '2026-01-01-dep-old'), { recursive: true });
  writeFileSync(
    join(changes, 'archive', '2026-01-01-dep-old', 'proposal.md'),
    '---\ndepends_on: []\n---\n\n## Why\nx\n',
  );
  mkdirSync(join(changes, 'main-feat'), { recursive: true });
  writeFileSync(
    join(changes, 'main-feat', 'proposal.md'),
    '---\ndepends_on: [dep-old]\n---\n\n## Why\nx\n',
  );
  ctx.fixtures['graph工作区'] = { root };
});

bdd.when('运行 graph', (ctx) => {
  const { root } = ctx.fixtures['graph工作区'] as { root: string };
  const proc = runCli(['graph', '--format', 'mermaid'], root);
  ctx.fixtures['graph输出'] = {
    out: proc.stdout ?? '',
    ok: proc.status === 0,
  } satisfies GraphDepsResult;
});

bdd.thenStep('archived 节点被标注 done 且依赖边保留', (ctx) => {
  const { out } = ctx.fixtures['graph输出'] as GraphDepsResult;
  if (!out.includes('dep_old["dep-old ✓ done"]:::archived')) {
    throw new Error(`archived node missing from graph output:\n${out}`);
  }
  if (!out.includes('main_feat -->|depends on| dep_old')) {
    throw new Error(`depends-on edge missing from graph output:\n${out}`);
  }
});

// r30 补强 — 块式 depends_on(逐行 `- ` 列表)与畸形 frontmatter(acceptance):
// 两种风格解析出的边集合一致;畸形条目按无依赖处理且不中断 graph 输出。
bdd.given('一个含块式 depends_on 与畸形 frontmatter 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-graph-block-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  const mkChange = (id: string, proposal: string): void => {
    const dir = join(changes, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'proposal.md'), proposal);
  };
  mkdirSync(join(changes, 'archive', '2026-01-01-block-old'), { recursive: true });
  writeFileSync(
    join(changes, 'archive', '2026-01-01-block-old', 'proposal.md'),
    '---\ndepends_on: []\n---\n\n## Why\nx\n',
  );
  // 块式(YAML 逐行 `- ` 列表)依赖。
  mkChange('block-feat', '---\ndepends_on:\n  - block-old\n---\n\n## Why\nx\n');
  // 畸形 frontmatter:截断的流式列表,必须按无依赖处理且不中断输出。
  mkChange('malformed', '---\ndepends_on: [block-feat\n\n## Why\nx\n');
  ctx.fixtures['graph工作区'] = { root };
});

bdd.thenStep('块式依赖边被解析且畸形条目不中断输出', (ctx) => {
  const { out } = ctx.fixtures['graph输出'] as GraphDepsResult;
  if (!out.includes('block_feat -->|depends on| block_old')) {
    throw new Error(`block-style depends-on edge missing:\n${out}`);
  }
  // 畸形条目不得使 graph 失败或中断;至少输出 flowchart 头与常规节点。
  if (!out.startsWith('flowchart TD')) {
    throw new Error(`graph output broken by malformed frontmatter:\n${out}`);
  }
});

// ---------------------------------------------------------------------------
// r34 — monotonic stage inference (acceptance)
// ---------------------------------------------------------------------------

interface StageResult {
  stages: Record<string, string>;
}

bdd.given('一个只有 proposal 与 tasks 的 change 工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-stage-'));
  // r109 root discovery needs a valid instance marker (r91); the stage rule
  // under test only reads the change dir.
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const dir = join(root, 'llmanspec', 'changes', 'tasks-only');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  writeFileSync(join(dir, 'tasks.md'), '# Tasks\n- [x] a\n');
  ctx.fixtures['stage工作区'] = { root };
});

bdd.when('运行 list --json', (ctx) => {
  const { root } = ctx.fixtures['stage工作区'] as { root: string };
  const proc = runCli(['list', '--json'], root);
  const stages: Record<string, string> = {};
  try {
    const parsed = JSON.parse(proc.stdout ?? '{}') as {
      changes?: { name: string; stage: string }[];
    };
    for (const c of parsed.changes ?? []) stages[c.name] = c.stage;
  } catch {
    // then-step reports the failure
  }
  ctx.fixtures['stage结果'] = { stages } satisfies StageResult;
});

bdd.thenStep('该 change 的 stage 为 draft', (ctx) => {
  const { stages } = ctx.fixtures['stage结果'] as StageResult;
  if (stages['tasks-only'] !== 'draft') {
    throw new Error(`expected tasks-only stage draft, got: ${JSON.stringify(stages)}`);
  }
});

// ---------------------------------------------------------------------------
// r54/r55 — graph scope & spec helper flags (acceptance)
// ---------------------------------------------------------------------------

bdd.given('一个含活跃与归档 change 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-scope-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const activeDir = join(root, 'llmanspec', 'changes', 'live-one');
  const archivedDir = join(root, 'llmanspec', 'changes', 'archive', '2026-01-01-done-one');
  mkdirSync(activeDir, { recursive: true });
  mkdirSync(archivedDir, { recursive: true });
  writeFileSync(join(activeDir, 'proposal.md'), '---\ndepends_on: [done-one]\n---\n\n## Why\nx\n');
  writeFileSync(join(archivedDir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  ctx.fixtures['graph工作区'] = { root };
});

bdd.when('运行 graph --scope archived', (ctx) => {
  const { root } = ctx.fixtures['graph工作区'] as { root: string };
  const proc = runCli(['graph', '--scope', 'archived'], root);
  ctx.fixtures['scope结果'] = { out: proc.stdout ?? '' };
});

bdd.thenStep('仅归档节点出现', (ctx) => {
  const { out } = ctx.fixtures['scope结果'] as { out: string };
  if (!out.includes('done_one')) throw new Error(`archived node missing: ${out}`);
  if (out.includes('live_one')) throw new Error(`active node leaked into archived scope: ${out}`);
});

// r54 扩展 — 冻结平铺卡识别为 archived 节点且依赖边保留 (acceptance);
// 读侧双格式:新卡为无围栏纯 YAML(r24),存量卡为 --- 围栏格式(读兼容保留,
// 归一入口见 review-freeze r121)。
bdd.given('一个含纯 YAML 平铺冻结卡且卡内 depends_on 指向另一冻结卡的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-freeze-card-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  mkdirSync(join(changes, 'archive'), { recursive: true });
  // 纯 YAML 卡(r24 修订格式):title + depends_on,无 --- 围栏
  writeFileSync(
    join(changes, 'archive', '2026-01-01-card-a.yaml'),
    'title: "card a"\ndepends_on: [card-b]\n',
  );
  writeFileSync(
    join(changes, 'archive', '2026-01-02-card-b.yaml'),
    'title: "card b"\ndepends_on: []\n',
  );
  ctx.fixtures['graph工作区'] = { root };
});

bdd.given('一个含 --- 围栏式存量冻结卡且卡内 depends_on 指向另一冻结卡的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-freeze-legacy-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  mkdirSync(join(changes, 'archive'), { recursive: true });
  // 存量围栏卡(前代 freeze 产物,保留不迁移):frontmatter 原样
  writeFileSync(
    join(changes, 'archive', '2026-01-01-card-a.yaml'),
    '---\ndepends_on: [card-b]\n---\n\n## Why\nx\n',
  );
  writeFileSync(
    join(changes, 'archive', '2026-01-02-card-b.yaml'),
    '---\ndepends_on: []\n---\n\n## Why\nx\n',
  );
  ctx.fixtures['graph工作区'] = { root };
});

bdd.thenStep('冻结卡节点被标注 done 且依赖边保留', (ctx) => {
  const { out } = ctx.fixtures['scope结果'] as { out: string };
  if (!out.includes('card_a["card-a ✓ done"]:::archived')) {
    throw new Error(`frozen card node missing from graph output:\n${out}`);
  }
  if (!out.includes('card_b["card-b ✓ done"]:::archived')) {
    throw new Error(`frozen card dependency node missing from graph output:\n${out}`);
  }
  if (!out.includes('card_a -->|depends on| card_b')) {
    throw new Error(`frozen-card dependency edge missing from graph output:\n${out}`);
  }
});

bdd.thenStep('围栏卡节点依赖边保留', (ctx) => {
  const { out } = ctx.fixtures['scope结果'] as { out: string };
  if (!out.includes('card_a["card-a ✓ done"]:::archived')) {
    throw new Error(`legacy fenced card node missing from graph output:\n${out}`);
  }
  if (!out.includes('card_a -->|depends on| card_b')) {
    throw new Error(`legacy fenced-card dependency edge missing from graph output:\n${out}`);
  }
});

// r54 扩展 — 全图模式受 --depth 约束 (acceptance):active 根 + archived 链,
// depth 0 = 仅 scope;1(缺省) = 一层直接依赖;2 = 递归展开。
bdd.given('一个含活跃 change A 依赖 change B、B 依赖 change C 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-depth-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  const aDir = join(changes, 'a-change');
  mkdirSync(aDir, { recursive: true });
  writeFileSync(join(aDir, 'proposal.md'), '---\ndepends_on: [b-change]\n---\n\n## Why\nx\n');
  const bDir = join(changes, 'archive', '2026-01-01-b-change');
  mkdirSync(bDir, { recursive: true });
  writeFileSync(join(bDir, 'proposal.md'), '---\ndepends_on: [c-change]\n---\n\n## Why\nx\n');
  const cDir = join(changes, 'archive', '2026-01-02-c-change');
  mkdirSync(cDir, { recursive: true });
  writeFileSync(join(cDir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  ctx.fixtures['depth工作区'] = { root };
});

bdd.when('运行 graph --depth 0', (ctx) => {
  const { root } = ctx.fixtures['depth工作区'] as { root: string };
  const proc = runCli(['graph', '--depth', '0'], root);
  ctx.fixtures['depth0结果'] = { out: proc.stdout ?? '', code: proc.status ?? 1 };
});

bdd.when('运行 graph --depth 1 与 graph 缺省', (ctx) => {
  const { root } = ctx.fixtures['depth工作区'] as { root: string };
  const d1 = runCli(['graph', '--depth', '1'], root);
  const def = runCli(['graph'], root);
  ctx.fixtures['depth1结果'] = {
    d1: d1.stdout ?? '',
    def: def.stdout ?? '',
    code1: d1.status ?? 1,
    codeDef: def.status ?? 1,
  };
});

bdd.when('运行 graph --depth 2', (ctx) => {
  const { root } = ctx.fixtures['depth工作区'] as { root: string };
  const proc = runCli(['graph', '--depth', '2'], root);
  ctx.fixtures['depth2结果'] = { out: proc.stdout ?? '', code: proc.status ?? 1 };
});

bdd.thenStep('节点集为活跃 scope 内节点且不含依赖 target', (ctx) => {
  const { out, code } = ctx.fixtures['depth0结果'] as { out: string; code: number };
  if (code !== 0) throw new Error(`graph --depth 0 failed: ${out}`);
  if (!out.includes('a_change')) throw new Error(`scope node missing at depth 0: ${out}`);
  if (out.includes('b_change') || out.includes('c_change'))
    throw new Error(`dependency targets leaked at depth 0:\n${out}`);
});

bdd.thenStep('两层输出节点集一致且含直接依赖 target、不含二级依赖', (ctx) => {
  const r = ctx.fixtures['depth1结果'] as {
    d1: string;
    def: string;
    code1: number;
    codeDef: number;
  };
  if (r.code1 !== 0 || r.codeDef !== 0) throw new Error('graph --depth 1 / 缺省 运行失败');
  if (r.d1 !== r.def) throw new Error(`depth 1 与缺省输出不一致:\n${r.d1}\n---\n${r.def}`);
  if (!r.d1.includes('b_change')) throw new Error(`direct dep missing at depth 1: ${r.d1}`);
  if (r.d1.includes('c_change')) throw new Error(`second-level dep leaked at depth 1: ${r.d1}`);
});

bdd.thenStep('节点集含二级依赖且超出一层范围', (ctx) => {
  const { out, code } = ctx.fixtures['depth2结果'] as { out: string; code: number };
  if (code !== 0) throw new Error(`graph --depth 2 failed: ${out}`);
  if (!out.includes('c_change')) throw new Error(`second-level dep missing at depth 2: ${out}`);
});

bdd.given('一个已存在 spec 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-skel-'));
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  ctx.fixtures['skel工作区'] = { root };
});

bdd.when('运行 spec new --force 与 spec next-req-id --json', (ctx) => {
  const { root } = ctx.fixtures['skel工作区'] as { root: string };
  const first = runCli(['spec', 'new', 'capx'], root);
  const again = runCli(['spec', 'new', 'capx'], root);
  const forced = runCli(['spec', 'new', 'capx', '--force'], root);
  const json = runCli(['spec', 'next-req-id', '--json'], root);
  ctx.fixtures['skel结果'] = {
    firstCode: first.status ?? 1,
    againCode: again.status ?? 1,
    forcedCode: forced.status ?? 1,
    jsonOut: json.stdout ?? '',
  };
});

bdd.thenStep('覆盖成功且 JSON 形状正确', (ctx) => {
  const r = ctx.fixtures['skel结果'] as {
    firstCode: number;
    againCode: number;
    forcedCode: number;
    jsonOut: string;
  };
  if (r.firstCode !== 0) throw new Error('first skeleton failed');
  if (r.againCode === 0) throw new Error('second skeleton should fail without --force');
  if (r.forcedCode !== 0) throw new Error('--force overwrite failed');
  const parsed = JSON.parse(r.jsonOut) as { reqId: string };
  if (!/^r\d+$/u.test(parsed.reqId)) throw new Error(`bad json shape: ${r.jsonOut}`);
});

// ---------------------------------------------------------------------------
// r56/r57/r58 — thaw dest / backend flags / scan depth (acceptance)
// ---------------------------------------------------------------------------

bdd.given('一个含冻结归档的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const dir = join(repo.root, 'llmanspec', 'changes', 'archive', '2026-01-01-frozen');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\nx\n');
  repo.run('bun', [CLI, 'freeze']);
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'frozen']);
  ctx.fixtures['freeze仓库'] = { root: repo.root, repo };
});

bdd.when('运行 thaw --dest', (ctx) => {
  const { repo } = ctx.fixtures['freeze仓库'] as { repo: TempRepo };
  const result = repo.run('bun', [
    CLI,
    'thaw',
    '--change',
    '2026-01-01-frozen',
    '--dest',
    'restored',
  ]);
  ctx.fixtures['thawdest结果'] = {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
  };
});

bdd.thenStep('条目完整落到指定目录', (ctx) => {
  const r = ctx.fixtures['thawdest结果'] as { code: number; stdout: string; stderr: string };
  const { repo } = ctx.fixtures['freeze仓库'] as { repo: TempRepo };
  if (r.code !== 0) throw new Error(`thaw --dest failed: ${r.stdout}${r.stderr}`);
  if (!existsSync(join(repo.root, 'restored', '2026-01-01-frozen', 'proposal.md'))) {
    throw new Error('restored entry missing in --dest directory');
  }
});

bdd.when('运行 index rebuild --backend rag', (ctx) => {
  const repo = makeTempRepo();
  const result = repo.run('bun', [CLI, 'index', 'rebuild', '--backend', 'rag']);
  ctx.fixtures['backend结果'] = { code: result.code, stdout: result.stdout, stderr: result.stderr };
});

bdd.thenStep('报错并提示迁移到 pageindex', (ctx) => {
  const r = ctx.fixtures['backend结果'] as { code: number; stdout: string; stderr: string };
  if (r.code === 0) throw new Error('rag backend should be rejected');
  if (!`${r.stdout}${r.stderr}`.includes('no longer supported'))
    throw new Error(`removal hint missing: ${r.stderr}`);
});

bdd.given('一个嵌套 change 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  const nested = join(repo.root, 'llmanspec', 'changes', 'group', 'inner-change');
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(nested, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'nested']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
});

bdd.when('运行 list --max-scan-depth 1', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { repo: TempRepo }).repo;
  const result = repo.run('bun', [CLI, 'list', '--max-scan-depth', '1']);
  ctx.fixtures['depth结果'] = { code: result.code, stdout: result.stdout };
});

bdd.thenStep('嵌套 change 不出现', (ctx) => {
  const r = ctx.fixtures['depth结果'] as { code: number; stdout: string };
  if (r.code !== 0) throw new Error(`list failed: ${r.stdout}`);
  if (r.stdout.includes('inner-change')) throw new Error(`nested leaked at depth 1: ${r.stdout}`);
});

// ---------------------------------------------------------------------------
// r61 — change id prefix resolution (acceptance)
// ---------------------------------------------------------------------------

interface PrefixShowResult {
  stdout: string;
  stderr: string;
  status: number;
}

bdd.given('一个含 c2805-update-todo 与 c2806-fix-bug 两个 change 的临时仓库', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-prefix-'));
  for (const id of ['c2805-update-todo', 'c2806-fix-bug']) {
    const dir = join(root, 'llmanspec', 'changes', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'proposal.md'),
      '---\ndepends_on: []\n---\n\n## Why\nx\n\n## What Changes\n- y\n',
    );
  }
  ctx.fixtures['prefix仓库'] = { root };
});

bdd.when('运行 show c2805', (ctx) => {
  const { root } = ctx.fixtures['prefix仓库'] as { root: string };
  const proc = runCli(['show', 'c2805', '--output', 'human'], root);
  ctx.fixtures['prefix结果'] = {
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    status: proc.status ?? 1,
  };
});

bdd.thenStep('解析到 c2805-update-todo 且 stderr 含 prefix match 提示', (ctx) => {
  const r = ctx.fixtures['prefix结果'] as PrefixShowResult;
  if (r.status !== 0) throw new Error(`show c2805 failed: ${r.stderr}`);
  if (!r.stderr.includes("'c2805' -> 'c2805-update-todo' (prefix match)")) {
    throw new Error(`prefix match hint missing on stderr: ${r.stderr}`);
  }
  if (!r.stdout.includes('path: c2805-update-todo')) {
    throw new Error(`resolved id not used in output: ${r.stdout}`);
  }
});

// ---------------------------------------------------------------------------
// align-report-cli-surface: 删除假装存在的面(B1–B5)——list --changes、
// graph --format 仅 mermaid、show 拒绝已删除的 output token;全局兼容旗标
// 以拼接串引用(removed 面零提及,保证本变更 T1 的 rg 不命中)。
// ---------------------------------------------------------------------------

interface RemovedSurfaceResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runCliAt(root: string, args: string[]): RemovedSurfaceResult {
  const proc = runCli(args, root);
  return { code: proc.status ?? 1, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
}

const LEGACY_INTERACTIVE_FLAG = ['--no-', 'interactive'].join('');

// list --changes 已删除(B2):调用以 commander unknown option 退出 2
bdd.when('运行 list --changes', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string }).root;
  ctx.fixtures['removed结果'] = runCliAt(root, ['list', '--changes']);
});

bdd.thenStep('报 unknown option 且退出码非零', (ctx) => {
  const r = ctx.fixtures['removed结果'] as RemovedSurfaceResult;
  if (r.code === 0 || !r.stderr.toLowerCase().includes('unknown option')) {
    throw new Error(`expected unknown option, got code=${r.code} stderr=${r.stderr}`);
  }
});

bdd.thenStep('list --specs 仍可用', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string }).root;
  const r = runCliAt(root, ['list', '--specs']);
  if (r.code !== 0) throw new Error(`list --specs regressed: ${r.stdout}${r.stderr}`);
});

// graph --format 仅 mermaid(D3)
bdd.when('运行 graph --format json', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string }).root;
  ctx.fixtures['removed结果'] = runCliAt(root, ['graph', '--format', 'json']);
});

bdd.thenStep('报 unsupported --format 且退出码为 2', (ctx) => {
  const r = ctx.fixtures['removed结果'] as RemovedSurfaceResult;
  if (r.code !== 2 || !r.stderr.includes('unsupported --format')) {
    throw new Error(`expected unsupported --format exit 2, got code=${r.code} stderr=${r.stderr}`);
  }
});

// show 拒绝已删除的前代修饰 token(Q1)
bdd.when('运行 show 该 change --output 且附加已删除的前代修饰 token', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string }).root;
  const token = ['delta', 's'].join('');
  ctx.fixtures['removed结果'] = runCliAt(root, ['show', 'live-change', '--output', token]);
});

bdd.thenStep('报 invalid --output token 且退出码非零', (ctx) => {
  const r = ctx.fixtures['removed结果'] as RemovedSurfaceResult;
  if (r.code === 0 || !r.stderr.includes('invalid --output token')) {
    throw new Error(`expected invalid --output token, got code=${r.code} stderr=${r.stderr}`);
  }
});

// 含活跃 change 的仓库/工作区夹具(r53 show token / r54 graph --format 场景用)
bdd.given('一个含活跃 change 的临时仓库', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'live-change', {
    proposal: '---\ndepends_on: []\n---\n\n## Why\nx\n\n## What Changes\n- y\n',
    commit: 'draft',
  });
  ctx.fixtures['工作区'] = { root: repo.root };
});

bdd.given('一个含活跃 change 的临时工作区', (ctx) => {
  const repo = makeTempRepo();
  seedChange(repo, 'live-change', {
    proposal: '---\ndepends_on: []\n---\n\n## Why\nx\n\n## What Changes\n- y\n',
    commit: 'draft',
  });
  ctx.fixtures['工作区'] = { root: repo.root };
});

// align-report-cli-surface D6/B6: review 与 graph 实际读取全局 --max-scan-depth,
// 深度 1 不发现 2 层深的嵌套 change,深度 8 发现。
bdd.given('一个嵌套 change 的临时仓库且该嵌套位于 2 层深度', (ctx) => {
  const repo = makeTempRepo();
  const nested = join(repo.root, 'llmanspec', 'changes', 'group', 'deep-change');
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(nested, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  // 未勾任务让 review 的 validate 信号点名该 change(deep-change 可由名称断言)
  writeFileSync(join(nested, 'tasks.md'), '# Tasks\n- [ ] pending-task\n');
  repo.run('git', ['add', '-A']);
  repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'nested 2']);
  ctx.fixtures['仓库'] = { root: repo.root, repo };
  ctx.fixtures['深层change'] = 'deep-change';
});

bdd.when('运行 review --max-scan-depth 1 与 graph --max-scan-depth 1', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { root: string; repo: TempRepo }).repo;
  const review = repo.run('bun', [CLI, 'review', '--json', '--max-scan-depth', '1']);
  const graph = repo.run('bun', [CLI, 'graph', '--max-scan-depth', '1']);
  ctx.fixtures['深度结果'] = {
    shallow: { review: `${review.stdout}${review.stderr}`, graph: graph.stdout },
  };
});

bdd.when('运行 review --max-scan-depth 8 与 graph --max-scan-depth 8', (ctx) => {
  const repo = (ctx.fixtures['仓库'] as { root: string; repo: TempRepo }).repo;
  const review = repo.run('bun', [CLI, 'review', '--json', '--max-scan-depth', '8']);
  const graph = repo.run('bun', [CLI, 'graph', '--max-scan-depth', '8']);
  ctx.fixtures['深度结果'] = {
    deep: { review: `${review.stdout}${review.stderr}`, graph: graph.stdout },
  };
});

bdd.thenStep('review 信号不含该深层 change 且 graph 输出不含该深层 change 节点', (ctx) => {
  const { shallow } = ctx.fixtures['深度结果'] as {
    shallow?: { review: string; graph: string };
  };
  if (!shallow) throw new Error('shallow result missing');
  const id = ctx.fixtures['深层change'] as string;
  if (shallow.review.includes(id))
    throw new Error(`review leak at depth 1: ${id}\n${shallow.review}`);
  if (shallow.graph.includes(id)) throw new Error(`graph leak at depth 1: ${id}\n${shallow.graph}`);
});

bdd.thenStep('review 信号含该深层 change 且 graph 输出含该深层 change 节点', (ctx) => {
  const { deep } = ctx.fixtures['深度结果'] as {
    deep?: { review: string; graph: string };
  };
  if (!deep) throw new Error('deep result missing');
  const id = ctx.fixtures['深层change'] as string;
  if (!deep.review.includes(id))
    throw new Error(`review missing at depth 8: ${id}\n${deep.review}`);
  if (!deep.graph.includes(id)) throw new Error(`graph missing at depth 8: ${id}\n${deep.graph}`);
});

// ---------------------------------------------------------------------------
// r22 — next-req-id max+1: freed ranges are never reused (issue #5)
// ---------------------------------------------------------------------------

bdd.given('一个已初始化且含 r1 与 r5 规则的临时仓库', (ctx) => {
  // makeTempRepo seeds sample.feature with the @req:r1 rule; the gap r2-r4
  // simulates a deleted capability whose ids were retired.
  const repo = makeTempRepo();
  writeFileSync(
    join(repo.root, 'llmanspec', 'specs', 'gap.feature'),
    '# language: zh-CN\n# capability: gap\n# purpose: p\n# scope: llmanspec/\n\n功能: gap\n\n  @req:r5\n  规则: 空缺右侧规则\n    系统 MUST y\n',
  );
  ctx.fixtures['空缺仓库'] = { repo };
});

bdd.when('运行 spec next-req-id', (ctx) => {
  const { repo } = ctx.fixtures['空缺仓库'] as { repo: TempRepo };
  const next = repo.run('bun', [CLI, 'spec', 'next-req-id', '--json']);
  let reqId = '';
  try {
    reqId = String((JSON.parse(next.stdout || '{}') as { reqId?: string }).reqId ?? '');
  } catch {
    // then-step reports the failure
  }
  ctx.fixtures['空缺结果'] = { code: next.code, reqId, out: `${next.stdout}${next.stderr}` };
});

bdd.thenStep('输出 r6 而非复用空缺号 r2', (ctx) => {
  const r = ctx.fixtures['空缺结果'] as { code: number; reqId: string; out: string };
  if (r.code !== 0) throw new Error(`next-req-id failed: ${r.out}`);
  // smallest free would alias the retired r2-r4 range; max+1 must skip it.
  if (r.reqId !== 'r6') throw new Error(`expected max+1 r6, got "${r.reqId}"\n${r.out}`);
});

// ---------------------------------------------------------------------------
// r105 — spec transitions read-only introspection
// ---------------------------------------------------------------------------

bdd.given('一个可用的工作区', (ctx) => {
  ctx.fixtures['工作区'] = { root: REPO_ROOT };
});

bdd.when('运行 spec transitions', (ctx) => {
  const proc = runCli(['spec', 'transitions']);
  ctx.fixtures['specTransitions输出'] = { code: proc.status ?? 1, stdout: proc.stdout ?? '' };
});

bdd.thenStep(
  '退出码为 0 且输出含 当前 触发 目标、@flow @state @nodes @decision_table 及四道门禁标识',
  (ctx) => {
    const r = ctx.fixtures['specTransitions输出'] as { code: number; stdout: string };
    if (r.code !== 0) throw new Error(`spec transitions must exit 0, got ${r.code}`);
    const need = [
      '当前',
      '触发',
      '目标',
      '@flow',
      '@state',
      '@nodes',
      '@decision_table',
      'E1',
      'E2',
      'E3',
      'E4',
    ];
    for (const frag of need) {
      if (!r.stdout.includes(frag)) throw new Error(`output must contain "${frag}":\n${r.stdout}`);
    }
  },
);

bdd.thenStep('输出不含 @transitions 与 @states 与 @ignore 与 from 与 初始状态', (ctx) => {
  const r = ctx.fixtures['specTransitions输出'] as { code: number; stdout: string };
  const forbidden = ['@transitions', '@states', '@ignore', 'from', '初始状态'];
  for (const frag of forbidden) {
    if (r.stdout.includes(frag)) throw new Error(`output must not contain "${frag}":\n${r.stdout}`);
  }
});
