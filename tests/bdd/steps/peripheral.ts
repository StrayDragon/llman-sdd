import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bdd } from '../runner.ts';
import { CLI, REPO_ROOT, type TempRepo, makeTempRepo, seedChange, runCli } from './shared.ts';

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

interface GraphDepsResult {
  out: string;
  ok: boolean;
}

bdd.given('一个含流式 depends_on 指向活跃 change 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-graph-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  mkdirSync(join(changes, 'dep-base'), { recursive: true });
  writeFileSync(
    join(changes, 'dep-base', 'proposal.md'),
    '---\ndepends_on: []\ntitle: 基础\n---\n\n## Why\nx\n',
  );
  mkdirSync(join(changes, 'main-feat'), { recursive: true });
  writeFileSync(
    join(changes, 'main-feat', 'proposal.md'),
    '---\ndepends_on: [dep-base]\ntitle: 主特性\n---\n\n## Why\nx\n',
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

bdd.thenStep('活跃依赖边被解析且两节点均出现', (ctx) => {
  const { out } = ctx.fixtures['graph输出'] as GraphDepsResult;
  if (!out.includes('dep_base["dep-base"]')) {
    throw new Error(`active dep node missing from graph output:\n${out}`);
  }
  if (!out.includes('main_feat -->|依赖| dep_base')) {
    throw new Error(`depends-on edge missing from graph output:\n${out}`);
  }
});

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
  mkChange('block-feat', '---\ndepends_on:\n  - block-old\n---\n\n## Why\nx\n');
  mkChange('malformed', '---\ndepends_on: [block-feat\n\n## Why\nx\n');
  ctx.fixtures['graph工作区'] = { root };
});

bdd.thenStep('块式依赖边被解析且畸形条目不中断输出', (ctx) => {
  const { out } = ctx.fixtures['graph输出'] as GraphDepsResult;
  if (!out.includes('block_feat -->|依赖| block_old')) {
    throw new Error(`block-style depends-on edge missing:\n${out}`);
  }
  if (!out.startsWith('flowchart TD')) {
    throw new Error(`graph output broken by malformed frontmatter:\n${out}`);
  }
});

interface StageResult {
  stages: Record<string, string>;
}

bdd.given('一个只有 proposal 与 tasks 的 change 工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-stage-'));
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
  } catch {}
  ctx.fixtures['stage结果'] = { stages } satisfies StageResult;
});

bdd.thenStep('该 change 的 stage 为 draft', (ctx) => {
  const { stages } = ctx.fixtures['stage结果'] as StageResult;
  if (stages['tasks-only'] !== 'draft') {
    throw new Error(`expected tasks-only stage draft, got: ${JSON.stringify(stages)}`);
  }
});

bdd.given('一个含活跃依赖链的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-scope-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const mk = (id: string, deps: string) => {
    const dir = join(root, 'llmanspec', 'changes', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'proposal.md'),
      `---\ndepends_on: ${deps}\ntitle: ${id}\n---\n\n## Why\nx\n`,
    );
  };
  mk('live-one', '[mid-one]');
  mk('mid-one', '[]');
  mk('unrelated-one', '[]');
  ctx.fixtures['graph工作区'] = { root };
});

bdd.when('运行 graph 指定种子节点', (ctx) => {
  const { root } = ctx.fixtures['graph工作区'] as { root: string };
  const proc = runCli(['graph', 'live-one', '--depth', '1'], root);
  ctx.fixtures['scope结果'] = { out: proc.stdout ?? '' };
});

bdd.thenStep('仅种子邻域节点出现', (ctx) => {
  const { out } = ctx.fixtures['scope结果'] as { out: string };
  if (!out.includes('live_one') || !out.includes('mid_one')) {
    throw new Error(`seed neighborhood missing: ${out}`);
  }
  if (out.includes('unrelated_one')) {
    throw new Error(`unrelated node leaked into seed graph: ${out}`);
  }
});

bdd.given('一个含活跃 change A 依赖 change B、B 依赖 change C 的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-depth-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const changes = join(root, 'llmanspec', 'changes');
  const mk = (id: string, deps: string) => {
    const dir = join(changes, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'proposal.md'),
      `---\ndepends_on: ${deps}\ntitle: ${id}\n---\n\n## Why\nx\n`,
    );
  };
  mk('a-change', '[b-change]');
  mk('b-change', '[c-change]');
  mk('c-change', '[]');
  ctx.fixtures['depth工作区'] = { root };
});

bdd.when('运行 graph --depth 0', (ctx) => {
  const { root } = ctx.fixtures['depth工作区'] as { root: string };
  const proc = runCli(['graph', 'a-change', '--depth', '0'], root);
  ctx.fixtures['depth0结果'] = { out: proc.stdout ?? '', code: proc.status ?? 1 };
});

bdd.when('运行 graph --depth 1 与 graph 缺省', (ctx) => {
  const { root } = ctx.fixtures['depth工作区'] as { root: string };
  const d1 = runCli(['graph', 'a-change', '--depth', '1'], root);
  const def = runCli(['graph', 'a-change'], root);
  ctx.fixtures['depth1结果'] = {
    d1: d1.stdout ?? '',
    def: def.stdout ?? '',
    code1: d1.status ?? 1,
    codeDef: def.status ?? 1,
  };
});

bdd.when('运行 graph --depth 2', (ctx) => {
  const { root } = ctx.fixtures['depth工作区'] as { root: string };
  const proc = runCli(['graph', 'a-change', '--depth', '2'], root);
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
  if (!r.stdout.includes('路径：c2805-update-todo')) {
    throw new Error(`resolved id not used in output: ${r.stdout}`);
  }
});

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

bdd.when('依次运行 graph --output code、graph --output human 与 graph --output json', (ctx) => {
  const root = (ctx.fixtures['工作区'] as { root: string }).root;
  ctx.fixtures['graph输出模式结果'] = {
    def: runCliAt(root, ['graph']),
    code: runCliAt(root, ['graph', '--output', 'code']),
    human: runCliAt(root, ['graph', '--output', 'human']),
    invalid: runCliAt(root, ['graph', '--output', 'json']),
  };
});

bdd.thenStep('code 模式输出 Mermaid 源码、human 模式输出终端框线图且非法值退出码为 2', (ctx) => {
  const res = ctx.fixtures['graph输出模式结果'] as {
    def: RemovedSurfaceResult;
    code: RemovedSurfaceResult;
    human: RemovedSurfaceResult;
    invalid: RemovedSurfaceResult;
  };
  if (
    res.code.code !== 0 ||
    !res.code.stdout.includes('flowchart TD') ||
    res.code.stdout !== res.def.stdout
  ) {
    throw new Error(`unexpected code mode: ${JSON.stringify(res.code)}`);
  }
  if (
    res.human.code !== 0 ||
    res.human.stdout.includes('flowchart TD') ||
    !/[┌┐└┘─│]/u.test(res.human.stdout) ||
    !res.human.stdout.includes('live-change')
  ) {
    throw new Error(`unexpected human mode: ${JSON.stringify(res.human)}`);
  }
  if (res.invalid.code !== 2 || !res.invalid.stderr.includes('unsupported --output')) {
    throw new Error(`expected exit 2 unsupported --output, got ${JSON.stringify(res.invalid)}`);
  }
});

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

bdd.given('一个已初始化且含 r1 与 r5 规则的临时仓库', (ctx) => {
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
  } catch {}
  ctx.fixtures['空缺结果'] = { code: next.code, reqId, out: `${next.stdout}${next.stderr}` };
});

bdd.thenStep('输出 r6 而非复用空缺号 r2', (ctx) => {
  const r = ctx.fixtures['空缺结果'] as { code: number; reqId: string; out: string };
  if (r.code !== 0) throw new Error(`next-req-id failed: ${r.out}`);
  if (r.reqId !== 'r6') throw new Error(`expected max+1 r6, got "${r.reqId}"\n${r.out}`);
});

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
      '验证',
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

bdd.thenStep('输出说明本命令不导出边且结构合法不等于代码按表执行', (ctx) => {
  const r = ctx.fixtures['specTransitions输出'] as { code: number; stdout: string };
  const need = ['不导出边', '表格结构合法', '代码按表执行'];
  for (const frag of need) {
    if (!r.stdout.includes(frag)) throw new Error(`output must contain "${frag}":\n${r.stdout}`);
  }
});

bdd.given('一个含活跃与延后跨目录依赖的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-graph-deferred-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const activeDir = join(root, 'llmanspec', 'changes', 'act-main');
  const deferredDir = join(root, 'llmanspec', 'changes_deferred', 'def-later');
  mkdirSync(activeDir, { recursive: true });
  mkdirSync(deferredDir, { recursive: true });
  writeFileSync(
    join(activeDir, 'proposal.md'),
    '---\ndepends_on: [def-later]\ntitle: 活跃变更\n---\n\n## Why\nx\n',
  );
  writeFileSync(
    join(deferredDir, 'proposal.md'),
    '---\ndepends_on: []\ntitle: 延后变更\n---\n\n## Why\nx\n',
  );
  ctx.fixtures['deferred工作区'] = { root };
});

bdd.when(
  '依次运行 graph --scope deferred 与 graph --scope all 与 graph --scope all --output human',
  (ctx) => {
    const { root } = ctx.fixtures['deferred工作区'] as { root: string };
    ctx.fixtures['deferred结果'] = {
      deferred: runCliAt(root, ['graph', '--scope', 'deferred']),
      all: runCliAt(root, ['graph', '--scope', 'all']),
      human: runCliAt(root, ['graph', '--scope', 'all', '--output', 'human']),
    };
  },
);

bdd.thenStep('deferred 与 all 正确渲染延后节点样式且 human 模式保留延后标识', (ctx) => {
  const res = ctx.fixtures['deferred结果'] as {
    deferred: RemovedSurfaceResult;
    all: RemovedSurfaceResult;
    human: RemovedSurfaceResult;
  };
  if (
    res.deferred.code !== 0 ||
    !res.deferred.stdout.includes('def_later["def-later [延后]"]:::deferred') ||
    !res.deferred.stdout.includes('classDef deferred')
  ) {
    throw new Error(`unexpected deferred scope output: ${JSON.stringify(res.deferred)}`);
  }
  if (
    res.all.code !== 0 ||
    !res.all.stdout.includes('act_main["act-main"]') ||
    !res.all.stdout.includes('def_later["def-later [延后]"]:::deferred') ||
    !res.all.stdout.includes('act_main -->|依赖| def_later')
  ) {
    throw new Error(`unexpected all scope output: ${JSON.stringify(res.all)}`);
  }
  if (
    res.human.code !== 0 ||
    !res.human.stdout.includes('[延后]') ||
    !/[┌┐└┘─│]/u.test(res.human.stdout)
  ) {
    throw new Error(`unexpected human deferred output: ${JSON.stringify(res.human)}`);
  }
});

bdd.given('一个含 depends_on 依赖环的临时工作区', (ctx) => {
  const root = mkdtempSync(join(tmpdir(), 'llman-graph-cycle-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const dirA = join(root, 'llmanspec', 'changes', 'cyc-a');
  const dirB = join(root, 'llmanspec', 'changes', 'cyc-b');
  mkdirSync(dirA, { recursive: true });
  mkdirSync(dirB, { recursive: true });
  writeFileSync(
    join(dirA, 'proposal.md'),
    '---\ndepends_on: [cyc-b]\ntitle: 环A\n---\n\n## Why\nx\n',
  );
  writeFileSync(
    join(dirB, 'proposal.md'),
    '---\ndepends_on: [cyc-a]\ntitle: 环B\n---\n\n## Why\nx\n',
  );
  ctx.fixtures['cycle工作区'] = { root };
});

bdd.when('依次运行 graph 与 graph --check', (ctx) => {
  const { root } = ctx.fixtures['cycle工作区'] as { root: string };
  ctx.fixtures['cycle结果'] = {
    normal: runCliAt(root, ['graph']),
    checked: runCliAt(root, ['graph', '--check']),
  };
});

bdd.thenStep('默认模式正常出图并在 stderr 告警且 --check 输出环路径并以非零退出', (ctx) => {
  const res = ctx.fixtures['cycle结果'] as {
    normal: RemovedSurfaceResult;
    checked: RemovedSurfaceResult;
  };
  if (
    res.normal.code !== 0 ||
    !res.normal.stdout.includes('flowchart TD') ||
    !res.normal.stderr.includes('[WARNING]') ||
    !res.normal.stderr.includes('cyc-a -> cyc-b -> cyc-a')
  ) {
    throw new Error(`unexpected normal cycle output: ${JSON.stringify(res.normal)}`);
  }
  if (res.checked.code === 0 || !res.checked.stderr.includes('cyc-a -> cyc-b -> cyc-a')) {
    throw new Error(`unexpected --check cycle output: ${JSON.stringify(res.checked)}`);
  }
});
