// r2 质量门禁合约对账(只读断言,退出码即判定)。
// scripts/qa.ts 聚合门 + package.json 脚本接线 + CI 直接调用聚合门 + lefthook hook 面在此锁定;
// 默认静默与 QA_VERBOSE 两档契约亦在此锁定。
import { existsSync, readFileSync } from 'node:fs';

const fail = (message: string): never => {
  console.error(`quality-gates: ${message}`);
  process.exit(1);
};

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const scripts = pkg.scripts ?? {};
const devDependencies = pkg.devDependencies ?? {};

for (const name of ['typecheck', 'lint', 'format:check']) {
  if (typeof scripts[name] !== 'string') fail(`package.json 缺 ${name} 脚本`);
}
if (scripts['check'] !== 'bun scripts/qa.ts --check') {
  fail(`check script 漂移: ${String(scripts['check'])}`);
}
if (scripts['qa'] !== 'bun scripts/qa.ts') {
  fail(`qa script 漂移: ${String(scripts['qa'])}`);
}

// 聚合器步骤表必须覆盖 check 三项与 qa 全部门
const qaRunner = readFileSync('scripts/qa.ts', 'utf8');
for (const gate of ['typecheck', 'lint', 'format:check']) {
  if (!qaRunner.includes(gate)) fail(`scripts/qa.ts check 门缺 ${gate}`);
}
for (const gate of [
  'test',
  'check:stc',
  'check:skills-template-render',
  'pending-gate',
  'check:dangling-bdd',
  'check:hygiene',
  'check:schema',
  'check:theorems',
  'qa-studio-e2e',
]) {
  if (!qaRunner.includes(gate)) fail(`scripts/qa.ts qa 门缺 ${gate}`);
}

// 默认静默两档契约
const verbose = readFileSync('scripts/qa-verbose.ts', 'utf8');
if (!verbose.includes('QA_VERBOSE')) fail('scripts/qa-verbose.ts 缺 QA_VERBOSE 判定');
if (!qaRunner.includes('isVerbose')) fail('scripts/qa.ts 未接 QA_VERBOSE 两档');
if (!readFileSync('bunfig.toml', 'utf8').includes('onlyFailures = true')) {
  fail('bunfig.toml 缺 onlyFailures = true');
}
if (scripts['lint'] !== 'oxlint --quiet') fail(`lint script 漂移: ${String(scripts['lint'])}`);
if (scripts['test'] !== 'bun test tests/ --only-failures') {
  fail(`test script 漂移: ${String(scripts['test'])}`);
}
if (
  typeof scripts['qa-studio-e2e'] !== 'string' ||
  !scripts['qa-studio-e2e'].includes('tests/e2e/studio/run.ts')
) {
  fail(`qa-studio-e2e script 漂移: ${String(scripts['qa-studio-e2e'])}`);
}
if (!scripts['qa-studio-e2e']?.includes('--log-level silent')) {
  fail(`qa-studio-e2e 未安静: ${String(scripts['qa-studio-e2e'])}`);
}
if (scripts['check:stc'] !== 'bun scripts/check-stc.ts') {
  fail(`check:stc script 漂移: ${String(scripts['check:stc'])}`);
}
if (scripts['pending-gate'] !== 'bun scripts/pending-gate.ts') {
  fail(`pending-gate script 漂移: ${String(scripts['pending-gate'])}`);
}
if (scripts['check:schema'] !== 'bun scripts/gen-schema.ts --check') {
  fail(`check:schema script 漂移: ${String(scripts['check:schema'])}`);
}
if (scripts['check:hygiene'] !== 'bun scripts/check-file-hygiene.ts --all --check') {
  fail(`check:hygiene script 漂移: ${String(scripts['check:hygiene'])}`);
}
if (scripts['check:dangling-bdd'] !== 'bun scripts/check-dangling-bdd.ts') {
  fail(`check:dangling-bdd script 漂移: ${String(scripts['check:dangling-bdd'])}`);
}
if (scripts['check:theorems'] !== 'bun apps/cli/src/main.ts theorem check --strict --quiet') {
  fail(`check:theorems script 漂移: ${String(scripts['check:theorems'])}`);
}
if (scripts['check:skills-template-render'] !== 'bun tests/golden/check.ts') {
  fail(
    `check:skills-template-render script 漂移: ${String(scripts['check:skills-template-render'])}`,
  );
}

// CI 直接调用聚合门,并禁止重列 qa 内部步骤(漂移源)
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const runSteps = new Set(
  [...ci.matchAll(/^[ \t]*- run:[ \t]*(.+)$/gmu)].map((m) => m[1]?.trim() ?? ''),
);
for (const step of ['bun tests/bdd/assert/quality-gates.ts', 'bun run qa']) {
  if (!runSteps.has(step)) fail(`ci.yml 缺 run 步 ${step}`);
}
for (const step of [
  'bun test tests/',
  'bun run check:stc',
  'bun run check:skills-template-render',
  'bun run pending-gate',
  'bun run check:hygiene',
  'bun run check:dangling-bdd',
  'bun run check:schema',
  'bun run check:theorems',
  'bun run qa-studio-e2e',
]) {
  if (runSteps.has(step)) fail(`ci.yml 不得重列 ${step}; 改由 bun run qa 聚合`);
}

// lefthook hook 面
if (existsSync('.pre-commit-config.yaml')) fail('.pre-commit-config.yaml 不得回流');
if (devDependencies.lefthook === undefined) fail('package.json 缺 lefthook devDependency');
if (scripts['prepare'] !== 'bun scripts/setup-hooks.ts') {
  fail(`prepare script 漂移: ${String(scripts['prepare'])}`);
}
for (const name of ['hygiene', 'theorem-guard']) {
  if (typeof scripts[name] !== 'string') fail(`package.json 缺 ${name} 脚本`);
}
const lefthook = readFileSync('lefthook.yml', 'utf8');
for (const hook of ['lint', 'check-schema', 'theorem-guard', 'format', 'file-hygiene']) {
  if (!lefthook.includes('name: ' + hook)) fail(`lefthook.yml 缺 ${hook} job`);
}
if (!lefthook.includes('files: git diff --cached --name-only -- llmanspec/theorems/')) {
  fail('lefthook.yml 的 theorem-guard 缺暂存区定理文件过滤');
}
if (!lefthook.includes('stage_fixed: true')) fail('lefthook.yml 缺 stage_fixed');
const hygiene = readFileSync('scripts/check-file-hygiene.ts', 'utf8');
if (hygiene.includes('allow-multiple-documents') || hygiene.includes('llmanspec/changes/archive')) {
  fail('文件卫生脚本不得放宽多文档 YAML 或豁免归档路径');
}
console.log('quality-gates: r2 contract ok');
