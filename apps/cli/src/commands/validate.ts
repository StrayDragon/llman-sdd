import { relative, resolve } from 'node:path';

import {
  buildDuplicatesFor,
  checkGlobalChangeIdUniqueness,
  collectChangeIdValues,
  collectChanges,
  computeCrossRootCollisions,
  currentBranch,
  defaultBranch,
  detectSiblingSpecOverlaps,
  discoverFeatureFiles,
  discoverGlossaryFiles,
  discoverRoots,
  discoverTheoremFiles,
  disabledModuleIds,
  extractFrontmatter,
  formatTotals,
  hintForGlossaryCheckFailure,
  hintForTheoremCheckFailure,
  hintForTheoremDoctor,
  hintForValidateCheckPass,
  hintForValidationIssue,
  readNeedsSpecsChange,
  renderMachine,
  renderTheoremViolationBlock,
  runHarnessForSpecs,
  shouldEmitCliHint,
  specIdOf,
  STAGE_ORDER,
  validateCapability,
  validateChange,
  validateFlowAndNesting,
  validateSpecCheckFlags,
  type ChangeIssue,
  type CrossRootCollision,
  type HarnessGate,
  type RootNamespaceValues,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  addReportOutputOptions,
  assertCompactJsonPairing,
  CliError,
  cliMaxScanDepth,
  emitCliHint,
  emitCliNote,
  exitWith,
  loadCliConfig,
  loadCliModules,
  loadRootSpecEntries,
  reRootContext,
  addSpecDirOption,
  specsPrefixFor,
  resolveChangeIdOrExit,
  resolveOutMode,
  type CliContext,
} from '../cli-shared.ts';
import { makeCliHarnessRunner } from '../harness.ts';
import { makeIo } from '../io.ts';
import { detectCiContext, makeAttestedHarnessRunner, type CiContext } from '../specAttestation.ts';
import { runWorkspaceAnchorValidation } from '../workspaceAnchors.ts';
import { runGlossaryCheck } from './glossary.ts';
import { capabilityForAnchor } from './specAnchors.ts';
import { runTheoremCheckDetailed } from './theorem.ts';

interface VItem {
  id: string;
  type: string;
  valid: boolean;
  issues: ChangeIssue[];
  durationMs: number;
  matchedViaPrefix: boolean;
}

/** predecessor validate ordering: id asc, tie-broken by type asc. */
function compareItems(a: VItem, b: VItem): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : a.type.localeCompare(b.type);
}

/**
 * r115: `entries` is required — spec validation MUST run on the resolved
 * instance's own registry, never on a silently ambient-cwd default.
 */
function specV1Items(
  opts: {
    harness?: HarnessGate;
    harnessOnlyIds?: string[];
  },
  entries: ReturnType<typeof loadRootSpecEntries>,
): VItem[] {
  const duplicatesFor = buildDuplicatesFor(entries);

  const items: VItem[] = [];
  for (const entry of entries) {
    const cap = specIdOf(entry);
    const verdict = validateCapability(entry as never, duplicatesFor);
    const issues: ChangeIssue[] = verdict.items.map((i) => ({
      level: i.level,
      path: i.id,
      message: i.message,
    }));
    items.push({
      id: cap,
      type: 'spec',
      valid: issues.every((i) => i.level !== 'ERROR'),
      issues,
      durationMs: 0,
      matchedViaPrefix: false,
    });
  }
  const caps = entries.map((entry) => specIdOf(entry));
  for (const extra of validateFlowAndNesting(entries)) {
    const cap = capabilityForAnchor(extra.id, caps);
    if (cap === null) continue;
    const target = items.find((i) => i.id === cap);
    if (!target) continue;
    target.issues = [
      ...target.issues,
      { level: extra.level, path: extra.id, message: extra.message },
    ];
    target.valid = target.issues.every((i) => i.level !== 'ERROR');
  }
  if (opts.harness !== undefined) {
    const scoped =
      opts.harnessOnlyIds === undefined
        ? entries
        : entries.filter((entry) => opts.harnessOnlyIds?.includes(specIdOf(entry)));
    const outcome = runHarnessForSpecs(
      scoped.map((entry) => ({ capability: specIdOf(entry), featurePath: entry.fileName })),
      opts.harness,
    );
    for (const item of items) {
      const extra = outcome.issuesByCapability.get(item.id);
      if (extra === undefined || extra.length === 0) continue;
      item.issues = [
        ...item.issues,
        ...extra.map((i) => ({ level: i.level, path: i.id, message: i.message })),
      ];
      item.valid = item.issues.every((i) => i.level !== 'ERROR');
    }
  }
  items.sort(compareItems);
  return items;
}

function changeV1Items(
  ctx: CliContext,
  names: string[],
  opts: { stage?: string; strict?: boolean },
): VItem[] {
  const { io, root, git } = ctx;
  const config = loadCliConfig(root);
  const specsPrefix = specsPrefixFor(ctx);
  const siblingOverlaps = detectSiblingSpecOverlaps(git, io, { specsPrefix });
  const items: VItem[] = [];
  for (const name of names) {
    const res = validateChange(
      io,
      root,
      name,
      {
        strict_defer: config?.archive?.strict_defer ?? null,
        change_id_pattern: config?.change_id?.pattern ?? null,
      },
      {
        stage: opts.stage as never,
        strict: opts.strict === true,
        git,
        specsPrefix,
        siblingOverlaps,
        specsEnabled: loadCliModules(root).specs,
      },
    );
    items.push({
      id: name,
      type: 'change',
      valid: res.valid,
      issues: res.issues,
      durationMs: 0,
      matchedViaPrefix: false,
    });
  }
  const duplicates = checkGlobalChangeIdUniqueness(io, `${root}/llmanspec/changes`);
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const dup of duplicates) {
    const issue: ChangeIssue = {
      level: 'ERROR',
      path: 'change-id',
      message: `duplicate change id: ${dup}`,
    };
    const target = byId.get(dup);
    if (target !== undefined) {
      target.issues = [...target.issues, issue];
      target.valid = false;
    } else {
      items.push({
        id: dup,
        type: 'change',
        valid: false,
        issues: [issue],
        durationMs: 0,
        matchedViaPrefix: false,
      });
    }
  }
  items.sort(compareItems);
  return items;
}

function renderValidateText(items: VItem[]): void {
  const passed = items.filter((i) => i.valid).length;
  const failed = items.length - passed;
  for (const item of items) {
    if (item.valid) {
      console.log(`通过 ${item.type}/${item.id}`);
    } else {
      console.error(`失败 ${item.type}/${item.id}`);
      for (const issue of item.issues) {
        console.error(`  [${issue.level}] ${issue.path}: ${issue.message}`);
      }
    }
  }
  console.log(formatTotals(passed, failed, items.length));
}

/**
 * r91/r114 human form: the cross-root observation section, closing with the
 * `--directory` remediation hint. Machine formats carry the data only (no
 * hint line) — the hint is a human-presentation artifact.
 */
function renderCrossRootCollisions(collisions: readonly CrossRootCollision[]): void {
  if (collisions.length === 0) {
    console.log('跨实例根 id 冲突：无');
  } else {
    console.log('跨实例根 id 冲突（同一 id 出现在多个根下属合法）：');
    for (const collision of collisions) {
      console.log(`  ${collision.namespace}/${collision.value}: ${collision.roots.join(', ')}`);
    }
  }
  console.log('用 --directory <path> 指定单个实例根；冲突不影响退出码。');
}

function gitToplevelOrCwd(ctx: CliContext): string {
  const toplevel = ctx.git.runOpt(['rev-parse', '--show-toplevel']);
  return toplevel ?? ctx.root;
}

interface RootReport {
  root: string;
  items: VItem[];
  summary: ReturnType<typeof summarizeItems>;
  modules: ReturnType<typeof loadCliModules>;
  skipped: string[];
}

function summarizeItems(items: VItem[]) {
  const types = [...new Set(items.map((i) => i.type))] as string[];
  return {
    totals: {
      items: items.length,
      passed: items.filter((i) => i.valid).length,
      failed: items.filter((i) => !i.valid).length,
    },
    byType: types.reduce<Record<string, { items: number; passed: number; failed: number }>>(
      (acc, t) => {
        const of = items.filter((i) => i.type === t);
        acc[t] = {
          items: of.length,
          passed: of.filter((i) => i.valid).length,
          failed: of.filter((i) => !i.valid).length,
        };
        return acc;
      },
      {},
    ),
  };
}

function renderValidateReport(
  items: VItem[],
  mode: 'json' | 'compact-json' | 'toon',
  extra?: Record<string, unknown>,
): void {
  console.log(
    renderMachine({ items, summary: summarizeItems(items), ...extra, version: '1.0' }, mode),
  );
}

/** Machine payload for anchor validation: `rawLine` stays out of structured output. */
function anchorsMachinePayload(
  result: ReturnType<typeof runWorkspaceAnchorValidation>,
): Record<string, unknown> {
  return {
    ok: result.ok,
    strict: result.strict,
    scannedFiles: result.scannedFiles,
    totalAnchors: result.totalAnchors,
    issues: result.issues.map((issue) => ({
      file: issue.file,
      line: issue.line,
      req: issue.req,
      scene: issue.scene,
      reason: issue.reason,
      level: issue.level,
      message: issue.message,
    })),
    version: '1.0',
  };
}

const SPEC_NEXT_STEPS = [
  '- 确保每个 .feature 有非空 "# purpose:" 头，且 Feature 标题与分配的规格 id 一致',
  '- 检查 @req:rN 唯一性与图谱标签表（@state/@flow/@decision_table/@nodes），可运行 `llman-sdd studio validate --specs`',
  '- 加 --json 重跑以查看结构化报告',
];
const CHANGE_NEXT_STEPS = [
  '- 在绑定特性分支编辑现行规格（`llmanspec/specs/<capability>.feature`）；无规格改动时在 proposal frontmatter 设 `needs_specs_change: false`；用 `llman-sdd change start <id>` 建分支',
  '- 保持 `proposal.md` frontmatter 合法（`design.md` 与 `tasks.md` 可选；`tasks.md` 存在时归档前须勾完）',
  '- 调试变更状态：`llman-sdd show <id> --json --type change`',
];

/** r63: default-branch dirty live specs — workspace-level guard, once per run. */
function warnDirtySpecsOnDefaultBranch(ctx: CliContext): void {
  const modules = loadCliModules(ctx.root);
  if (!modules.specs) return;
  const { git } = ctx;
  const current = currentBranch(git);
  if (current === null || current !== defaultBranch(git)) return;
  const out = git.runOpt(['status', '--porcelain', '--', 'llmanspec/specs']) ?? '';
  if (out.trim() === '') return;
  const branchAction = modules.changes
    ? '切至变更绑定分支（或运行 `llman-sdd change start <id>`）'
    : '切至非默认特性分支（`git switch -c <branch>`）';
  console.error(
    `[WARNING] llmanspec/specs：默认分支 \`${current}\` 存在未提交的现行规格改动，请勿将未实现的合约直接提交到默认分支；请先${branchAction}后再编辑 \`llmanspec/specs/\``,
  );
}

const MODULE_LABELS: Record<string, string> = {
  specs: '规格 (specs)',
  changes: '变更 (changes)',
  glossary: '术语表 (glossary)',
  theorems: '项目定理 (theorems)',
};

function countModuleSurfaceFiles(ctx: CliContext, id: string): number {
  switch (id) {
    case 'specs':
      return discoverFeatureFiles('llmanspec/specs', ctx.io).length;
    case 'changes':
      return collectChanges(ctx.io, ctx.root, new Date(), { maxScanDepth: 8 }).length;
    case 'glossary':
      return discoverGlossaryFiles('llmanspec/glossary', ctx.io).length;
    case 'theorems':
      return discoverTheoremFiles('llmanspec/theorems', ctx.io).length;
    default:
      return 0;
  }
}

/** Config-modules r231: one WARNING line per disabled surface that still holds files. */
function warnDisabledSurfaceOrphans(
  ctx: CliContext,
  modules: ReturnType<typeof loadCliModules>,
  outMode: string,
  onlyIds?: readonly string[],
): void {
  if (!shouldEmitCliHint(outMode as never)) return;
  for (const id of disabledModuleIds(modules)) {
    if (onlyIds !== undefined && !onlyIds.includes(id)) continue;
    const count = countModuleSurfaceFiles(ctx, id);
    if (count === 0) continue;
    console.error(
      `[WARNING] ${MODULE_LABELS[id]} 对应的可选模块配置已关闭，但 llmanspec/${id}/ 仍有 ${count} 个存量文件；本次聚合校验已跳过该配置项，存量保持不变`,
    );
  }
}

function noteSkippedModules(ids: readonly string[], outMode: string): void {
  if (ids.length === 0 || !shouldEmitCliHint(outMode as never)) return;
  emitCliNote(
    `以下可选模块配置已关闭，本次聚合校验已跳过：${ids.join('、')}（显式作用域命令不受影响）`,
    outMode as never,
  );
}

function noteExplicitDisabledModule(id: string, outMode: string): void {
  if (!shouldEmitCliHint(outMode as never)) return;
  emitCliNote(
    `${MODULE_LABELS[id]} 对应的可选模块配置已关闭，本次按显式作用域执行磁盘存量校验`,
    outMode as never,
  );
}

/** r13: stderr banner before the first harness execution — once per process. */
let harnessBannerShown = false;

function specsHarnessConfigured(root: string): boolean {
  const specs = loadCliConfig(root)?.specs;
  return [specs?.check_command, specs?.check_dangling_bdd_command].some(
    (command) => typeof command === 'string' && command.trim() !== '',
  );
}

/**
 * r13/r48 trigger state: the nested guard env and the check flag are read
 * here (CLI boundary) and injected into core as parameters — core harness
 * logic never touches process.env. Commander binary state:
 * --check → check=true, absent → undefined.
 */
function makeHarnessGate(
  ctx: CliContext,
  options: {
    check?: boolean;
    forceCheck?: boolean;
    deferSpecCheck?: boolean;
    specsExplicit?: boolean;
  },
  ci: CiContext,
): HarnessGate & { flush: () => void } {
  const specs = loadCliConfig(ctx.root)?.specs;
  const checkCommand = specs?.check_command?.trim() ?? '';
  const danglingCommand = specs?.check_dangling_bdd_command?.trim() ?? '';
  const specsModuleActive = loadCliModules(ctx.root).specs || options.specsExplicit === true;
  const commands = specsModuleActive
    ? [
        ...(checkCommand !== ''
          ? ([{ kind: 'check' as const, command: checkCommand }] as const)
          : []),
        ...(danglingCommand !== ''
          ? ([{ kind: 'dangling' as const, command: danglingCommand }] as const)
          : []),
      ]
    : [];
  const configured = commands.length > 0;
  const checkEnabled =
    (options.check === true || options.forceCheck === true) && options.deferSpecCheck !== true;
  const runner = configured
    ? makeAttestedHarnessRunner({
        inner: makeCliHarnessRunner(),
        instanceRoot: ctx.root,
        source: 'validate --check',
        forceCheck: options.forceCheck === true,
        userIgnore: specs?.attestation_ignore,
        ci,
      })
    : undefined;
  return {
    nested: process.env.LLMAN_SDD_HARNESS_ACTIVE === '1',
    check: checkEnabled ? 'on' : 'off',
    runner,
    commands,
    cwd: ctx.root,
    onBeforeFirstRun: (expanded: string): void => {
      if (harnessBannerShown) return;
      harnessBannerShown = true;
      console.error(`正在执行规格 (spec) 检查：${expanded}（显式 --check）`);
    },
    flush: () => runner?.flush(),
  };
}

export function registerValidate(program: Command, ctx: CliContext): void {
  const validate = program
    .command('validate')
    .description('Validate specs and changes (structural gates + stage/completion rules)')
    .argument('[item]', 'spec id or change id (auto-disambiguated)')
    .option('--all', 'validate all specs and all changes')
    .option('--changes', 'restrict scope to changes')
    .option('--specs', 'restrict scope to specs')
    .option('--type <type>', 'force disambiguation: change | spec')
    .option('--stage <stage>', 'change stage gate: draft | designed | planned | full')
    .option('--strict', 'warnings also make the exit code non-zero');
  addSpecDirOption(validate);
  validate
    .option(
      '--all-roots',
      'aggregate: validate every discovered llmanspec root (specs scope, any root red → non-zero exit)',
    )
    .option('--include-info', 'keep INFO-level issues (default: WARNING and above)')
    .option('--check', 'run the spec check (full harness) explicitly — opt-in, default skips')
    .option('--force-check', 'force full spec check execution and refresh local attestation')
    .option('--defer-spec-check', 'defer spec check commands to CI (local only; rejected in CI)')
    .option(
      '--anchors',
      'validate workspace-wide @llmanspec:req: comment anchors (exclusive with --check/--force-check/--all-roots)',
    );
  addReportOutputOptions(validate);
  validate.action(
    (
      item: string | undefined,
      options: {
        all?: boolean;
        changes?: boolean;
        specs?: boolean;
        type?: string;
        stage?: string;
        strict?: boolean;
        json?: boolean;
        compactJson?: boolean;
        includeInfo?: boolean;
        output?: string;
        check?: boolean;
        forceCheck?: boolean;
        deferSpecCheck?: boolean;
        directory?: string;
        allRoots?: boolean;
        anchors?: boolean;
      },
    ) => {
      assertCompactJsonPairing(options);
      if (options.anchors === true) {
        const conflicts: string[] = [];
        if (item !== undefined) conflicts.push('条目名');
        if (options.all === true) conflicts.push('--all');
        if (options.changes === true) conflicts.push('--changes');
        if (options.specs === true) conflicts.push('--specs');
        if (options.allRoots === true) conflicts.push('--all-roots');
        if (options.check === true) conflicts.push('--check');
        if (options.forceCheck === true) conflicts.push('--force-check');
        if (options.deferSpecCheck === true) conflicts.push('--defer-spec-check');
        if (options.stage !== undefined) conflicts.push('--stage');
        if (options.type !== undefined) conflicts.push('--type');
        if (conflicts.length > 0) {
          throw new CliError(
            `--anchors 仅支持全仓扫描，不能与 ${conflicts.join('、')} 组合使用`,
            2,
          );
        }
      }
      const ci = detectCiContext();
      const flagCheck = validateSpecCheckFlags({
        isCi: ci.isCi,
        forceCheck: options.forceCheck === true,
        deferSpecCheck: options.deferSpecCheck === true,
        noCheck: false,
      });
      if (!flagCheck.ok) {
        throw new CliError(flagCheck.message ?? '规格 (spec) 检查旗标组合无效', 2);
      }
      if (options.deferSpecCheck === true) {
        console.error(
          '[INFO] 规格 (spec) 检查已延后至 CI（--defer-spec-check，本地不签发验收凭证，待 CI 终审）',
        );
      }
      const effectiveCheck = options.check === true || options.forceCheck === true;
      const outMode = resolveOutMode(options.output, options.json, options.compactJson);
      const keepInfo = options.includeInfo === true;
      const stripInfo = <T extends { issues: { level: string }[] }>(it: T): T =>
        keepInfo ? it : { ...it, issues: it.issues.filter((x) => x.level !== 'INFO') };
      warnDirtySpecsOnDefaultBranch(ctx);
      if (options.type !== undefined && options.type !== 'change' && options.type !== 'spec') {
        throw new CliError(`invalid --type: ${options.type}`, 2);
      }
      if (
        options.stage !== undefined &&
        !(STAGE_ORDER as readonly string[]).includes(options.stage)
      ) {
        throw new CliError(`invalid --stage: ${options.stage}`, 2);
      }
      const maxDepth = cliMaxScanDepth(program);

      if (options.allRoots === true) {
        if (item !== undefined) {
          throw new CliError('--all-roots validates every root; drop the <item> argument');
        }
        const start = resolve(options.directory ?? gitToplevelOrCwd(ctx));
        const roots = discoverRoots(start, ctx.io, { maxDepth });
        if (roots.length === 0) {
          throw new CliError(`no llmanspec root at or under: ${start}`);
        }
        const reports: RootReport[] = [];
        const anchorReports: Record<string, Record<string, unknown>> = {};
        const namespaceValues: RootNamespaceValues[] = [];
        let anyFail = false;
        for (const root of roots) {
          const rootDir = resolve(root.rootDir);
          const label = relative(start, rootDir) || '.';
          const rootModules = loadCliModules(rootDir);
          if (
            effectiveCheck &&
            rootModules.specs &&
            shouldEmitCliHint(outMode) &&
            !specsHarnessConfigured(rootDir)
          ) {
            console.error(
              `[NOTE] 实例根 ${label} 未配置 specs.check_command（或 specs.check_dangling_bdd_command）：本次显式验收在该根不执行测试 harness，仅执行结构门及已启用时的全仓代码锚点校验`,
            );
          }
          const rootCtx: CliContext = {
            ...ctx,
            root: rootDir,
            io: makeIo(rootDir),
          };
          warnDisabledSurfaceOrphans(rootCtx, rootModules, outMode, disabledModuleIds(rootModules));
          noteSkippedModules(disabledModuleIds(rootModules), outMode);
          const entries = rootModules.specs ? loadRootSpecEntries(rootDir, rootCtx.io) : [];
          const rootHarness = makeHarnessGate(
            rootCtx,
            {
              check: options.check,
              forceCheck: options.forceCheck,
              deferSpecCheck: options.deferSpecCheck,
              specsExplicit: false,
            },
            ci,
          );
          const items = specV1Items(
            {
              harness: rootHarness,
            },
            entries,
          );
          rootHarness.flush();
          const visible = keepInfo ? items : items.map(stripInfo);
          if (visible.some((i) => !i.valid)) anyFail = true;
          if (
            effectiveCheck &&
            rootModules.specs &&
            loadCliConfig(rootDir)?.specs?.anchors?.enabled === true
          ) {
            const anchorResult = runWorkspaceAnchorValidation(rootCtx, {
              strict: options.strict === true,
            });
            if (!anchorResult.ok) anyFail = true;
            if (outMode === 'human') {
              for (const issue of anchorResult.issues) {
                console.error(
                  `[${issue.level}] ${issue.file}:${issue.line}（${issue.reason}）：${issue.message}`,
                );
              }
            }
            anchorReports[label] = anchorsMachinePayload(anchorResult);
          }
          reports.push({
            root: label,
            items: visible,
            summary: summarizeItems(visible),
            modules: rootModules,
            skipped: disabledModuleIds(rootModules),
          });
          namespaceValues.push({
            root: label,
            specIds: entries.map((entry) => specIdOf(entry)),
            reqIds: entries
              .flatMap((entry) => entry.doc.rules.map((rule) => rule.reqId))
              .filter((id) => id !== ''),
            changeIds: collectChangeIdValues(rootCtx.io, `${rootDir}/llmanspec/changes`, {
              maxScanDepth: maxDepth,
            }),
          });
        }
        const collisions = computeCrossRootCollisions(namespaceValues);
        if (outMode === 'human') {
          for (const report of reports) {
            console.log(`实例根 ${report.root}`);
            renderValidateText(report.items);
          }
          if (collisions !== undefined) renderCrossRootCollisions(collisions);
        } else {
          const totals = reports.reduce(
            (acc, r) => ({
              items: acc.items + r.summary.totals.items,
              passed: acc.passed + r.summary.totals.passed,
              failed: acc.failed + r.summary.totals.failed,
            }),
            { items: 0, passed: 0, failed: 0 },
          );
          const payload =
            collisions === undefined
              ? {
                  roots: reports,
                  ...(Object.keys(anchorReports).length > 0 ? { anchors: anchorReports } : {}),
                  summary: { totals },
                  version: '1.0',
                }
              : {
                  roots: reports,
                  crossRootCollisions: collisions,
                  ...(Object.keys(anchorReports).length > 0 ? { anchors: anchorReports } : {}),
                  summary: { totals, crossRootCollisions: collisions.length },
                  version: '1.0',
                };
          console.log(renderMachine(payload, outMode));
        }
        if (anyFail) console.error('Error: 校验失败');
        exitWith(anyFail ? 1 : 0);
        return;
      }

      const eff: CliContext = reRootContext(ctx, options.directory);
      const modules = loadCliModules(eff.root);
      const skippedSurfaces: string[] = [];

      if (options.anchors === true) {
        if (!modules.specs) noteExplicitDisabledModule('specs', outMode);
        const anchorResult = runWorkspaceAnchorValidation(eff, {
          strict: options.strict === true,
        });
        if (outMode !== 'human') {
          console.log(renderMachine(anchorsMachinePayload(anchorResult), outMode));
        } else {
          for (const issue of anchorResult.issues) {
            console.error(
              `[${issue.level}] ${issue.file}:${issue.line}（${issue.reason}）：${issue.message}`,
            );
          }
          if (anchorResult.issues.length === 0) {
            console.log(
              `全仓代码锚点校验通过（扫描 ${anchorResult.scannedFiles} 个文件，共 ${anchorResult.totalAnchors} 条代码锚点）`,
            );
          } else {
            console.log(
              `全仓代码锚点校验完成：扫描 ${anchorResult.scannedFiles} 个文件，发现 ${anchorResult.issues.length} 条问题${options.strict === true ? '（--strict 阻断）' : '（默认 WARNING 放行）'}`,
            );
          }
        }
        if (!anchorResult.ok) console.error('Error: 代码锚点校验失败');
        exitWith(anchorResult.ok ? 0 : 1);
        return;
      }

      if (item === undefined) {
        if ((options.all === true || (!options.changes && !options.specs)) && !modules.specs) {
          skippedSurfaces.push('specs');
        }
        if (options.all === true && !modules.changes) {
          skippedSurfaces.push('changes');
        }
        warnDisabledSurfaceOrphans(eff, modules, outMode, disabledModuleIds(modules));
        noteSkippedModules(skippedSurfaces, outMode);
      }
      const harness = makeHarnessGate(
        eff,
        {
          check: options.check,
          forceCheck: options.forceCheck,
          deferSpecCheck: options.deferSpecCheck,
          specsExplicit: item !== undefined || options.specs === true,
        },
        ci,
      );

      let anchorCheck: ReturnType<typeof runWorkspaceAnchorValidation> | null = null;

      if (effectiveCheck) {
        const checkMode = resolveOutMode(options.output, options.json, options.compactJson);
        const anchorsModuleActive =
          modules.specs && loadCliConfig(eff.root)?.specs?.anchors?.enabled === true;
        const executedGates = [
          '结构门',
          ...(modules.theorems ? ['项目定理'] : []),
          ...(modules.glossary ? ['术语表'] : []),
          ...(anchorsModuleActive ? ['全仓代码锚点'] : []),
        ];
        if (!modules.theorems && !skippedSurfaces.includes('theorems'))
          skippedSurfaces.push('theorems');
        if (!modules.glossary && !skippedSurfaces.includes('glossary'))
          skippedSurfaces.push('glossary');
        if (!specsHarnessConfigured(eff.root) && shouldEmitCliHint(checkMode)) {
          console.error(
            modules.specs
              ? `[NOTE] 未配置 specs.check_command（或 specs.check_dangling_bdd_command）：本次显式验收不执行测试 harness，仅执行${executedGates.join('、')}检查`
              : `[NOTE] specs 可选模块配置已关闭：本次显式验收不执行规格 harness，仅执行${executedGates.join('、')}检查`,
          );
        }
        const theoremOutcome = modules.theorems
          ? runTheoremCheckDetailed(eff, {
              directory: undefined,
              runVerify: process.env.LLMAN_SDD_HARNESS_ACTIVE !== '1',
            })
          : null;
        const theoremResult = theoremOutcome?.result;
        if (theoremOutcome !== null && theoremResult !== undefined && !theoremResult.ok) {
          for (const [idx, failure] of theoremResult.failures.entries()) {
            const label = idx === 0 ? '项目定理 (theorem)' : '项目定理';
            console.error(`[ERROR] ${label}：${failure}`);
          }
          if (shouldEmitCliHint(checkMode)) {
            if (theoremOutcome.violations.length > 0 || theoremOutcome.deniedChanges) {
              for (const violation of theoremOutcome.violations) {
                console.error(renderTheoremViolationBlock(violation.theorem, violation.detail));
              }
              emitCliHint(hintForTheoremCheckFailure(), checkMode);
            } else {
              emitCliHint(hintForTheoremDoctor(), checkMode);
            }
          }
          console.error('Error: 项目定理校验失败');
          exitWith(1);
          return;
        }
        const glossaryResult = modules.glossary
          ? runGlossaryCheck(eff)
          : { ok: true, entries: [], issues: [], dirExists: false, fileCount: 0 };
        const glossaryMode = checkMode;
        if (!glossaryResult.ok) {
          let annotatedGlossaryErr = false;
          for (const issue of glossaryResult.issues) {
            if (issue.level !== 'ERROR') continue;
            const scope =
              issue.termId !== undefined ? `${issue.filePath}#${issue.termId}` : issue.filePath;
            const label = annotatedGlossaryErr ? '术语表' : '术语表 (glossary)';
            annotatedGlossaryErr = true;
            console.error(`[ERROR] ${label}（${scope}）：${issue.message}`);
          }
          emitCliHint(hintForGlossaryCheckFailure(), glossaryMode);
          console.error('Error: 术语表校验失败');
          exitWith(1);
          return;
        }
        if (glossaryMode !== 'json' && glossaryMode !== 'compact-json') {
          let annotatedGlossaryWarn = false;
          for (const issue of glossaryResult.issues) {
            if (issue.level !== 'WARNING') continue;
            const scope =
              issue.termId !== undefined ? `${issue.filePath}#${issue.termId}` : issue.filePath;
            const label = annotatedGlossaryWarn ? '术语表' : '术语表 (glossary)';
            annotatedGlossaryWarn = true;
            console.error(`[WARNING] ${label}（${scope}）：${issue.message}`);
          }
        }
        if (anchorsModuleActive) {
          const anchorResult = runWorkspaceAnchorValidation(eff, {
            strict: options.strict === true,
          });
          anchorCheck = anchorResult;
          if (!anchorResult.ok) {
            for (const issue of anchorResult.issues) {
              console.error(
                `[ERROR] 代码锚点（${issue.file}:${issue.line}，${issue.reason}）：${issue.message}`,
              );
            }
            console.error('Error: 代码锚点校验失败');
            exitWith(1);
            return;
          }
          if (glossaryMode !== 'json' && glossaryMode !== 'compact-json') {
            for (const issue of anchorResult.issues) {
              console.error(
                `[WARNING] 代码锚点（${issue.file}:${issue.line}，${issue.reason}）：${issue.message}`,
              );
            }
          }
        }
      }

      const extra: Record<string, unknown> = {
        surfaces: modules,
        skipped: skippedSurfaces,
        ...(anchorCheck === null ? {} : { anchors: anchorsMachinePayload(anchorCheck) }),
      };

      if (item !== undefined) {
        const entries = loadRootSpecEntries(undefined, eff.io);
        const autoSpecEntry =
          options.type === 'change' ? undefined : entries.find((e) => specIdOf(e) === item);
        const skipSpecHit =
          autoSpecEntry !== undefined && !modules.specs && options.type === undefined;
        const specEntry = skipSpecHit ? undefined : autoSpecEntry;
        if (skipSpecHit) {
          emitCliNote(
            `规格 (specs) 可选模块配置已关闭：跳过规格命中 '${item}'，按变更 (change) 路径校验`,
            outMode,
          );
        }
        if (specEntry !== undefined) {
          if (!modules.specs) noteExplicitDisabledModule('specs', outMode);
          const items = specV1Items(
            {
              harness,
              harnessOnlyIds: [item],
            },
            entries,
          );
          harness.flush();
          const mine = items.find((i) => i.id === item);
          if (mine === undefined) {
            throw new CliError(`no spec or change matches: ${item}`);
          }
          const shown = stripInfo(mine);
          if (outMode !== 'human') {
            renderValidateReport([shown], outMode, extra);
            if (shown.valid && options.check === true) {
              emitCliHint(
                hintForValidateCheckPass(loadCliConfig(eff.root)?.review?.handoff_mode),
                outMode,
              );
            } else if (!shown.valid) {
              const firstFix = shown.issues
                .map((i) => hintForValidationIssue(i.message))
                .find((h) => h !== null);
              emitCliHint(firstFix, outMode);
            }
            exitWith(shown.valid ? 0 : 1);
            return;
          }
          if (shown.valid) {
            console.log(`规格 (spec) '${item}' 校验通过`);
            if (options.check === true) {
              emitCliHint(
                hintForValidateCheckPass(loadCliConfig(eff.root)?.review?.handoff_mode),
                outMode,
              );
            }
          } else {
            console.error(`规格 (spec) '${item}' 存在问题`);
            for (const issue of shown.issues)
              console.error(`  [${issue.level}] ${issue.path}: ${issue.message}`);
            console.error('下一步：');
            for (const s of SPEC_NEXT_STEPS) console.error(s);
            const firstFix = shown.issues
              .map((i) => hintForValidationIssue(i.message))
              .find((h) => h !== null);
            emitCliHint(firstFix, outMode);
          }
          if (!shown.valid) console.error('Error: 校验失败');
          exitWith(shown.valid ? 0 : 1);
          return;
        }
        const { io, root } = eff;
        const resolved = resolveChangeIdOrExit(eff, program, item, {
          suppressHint: options.json === true,
        });
        const changeId = resolved.id;
        const res = validateChange(
          io,
          root,
          changeId,
          {
            strict_defer: loadCliConfig(eff.root)?.archive?.strict_defer ?? null,
            change_id_pattern: loadCliConfig(eff.root)?.change_id?.pattern ?? null,
          },
          {
            stage: options.stage as never,
            strict: options.strict === true,
            git: eff.git,
            specsPrefix: specsPrefixFor(eff),
            specsEnabled: modules.specs,
          },
        );
        if (effectiveCheck && options.deferSpecCheck !== true && modules.specs) {
          const proposalPath = `${root}/llmanspec/changes/${changeId}/proposal.md`;
          const needsSpecsChange = io.exists(proposalPath)
            ? readNeedsSpecsChange(extractFrontmatter(io.readText(proposalPath)))
            : true;
          if (needsSpecsChange) {
            const targets =
              entries.length > 0
                ? entries.map((e) => ({ capability: specIdOf(e), featurePath: e.fileName }))
                : [{ capability: changeId, featurePath: 'llmanspec/specs' }];
            if (targets.length > 0) {
              const harnessOutcome = runHarnessForSpecs(targets, harness);
              harness.flush();
              const seen = new Set<string>();
              for (const items of harnessOutcome.issuesByCapability.values()) {
                for (const hi of items) {
                  const key = `${hi.level}|${hi.message}`;
                  if (seen.has(key)) continue;
                  seen.add(key);
                  res.issues.push({
                    level: hi.level,
                    path: hi.id,
                    message: hi.message,
                  });
                  if (hi.level === 'ERROR' || (options.strict === true && hi.level === 'WARNING')) {
                    res.valid = false;
                  }
                }
              }
            }
          }
        }
        const infos = res.issues.filter((i) => i.level === 'INFO');
        if (outMode !== 'human') {
          renderValidateReport(
            [
              stripInfo({
                id: changeId,
                type: 'change',
                valid: res.valid,
                issues: res.issues,
                durationMs: 0,
                matchedViaPrefix: resolved.viaPrefix,
              }),
            ],
            outMode,
            extra,
          );
          if (res.valid && options.check === true) {
            emitCliHint(
              hintForValidateCheckPass(loadCliConfig(eff.root)?.review?.handoff_mode),
              outMode,
            );
          } else if (!res.valid) {
            const firstFix = res.issues
              .map((i) => hintForValidationIssue(i.message))
              .find((h) => h !== null);
            emitCliHint(firstFix, outMode);
          }
          exitWith(res.valid ? 0 : 1);
          return;
        }
        if (res.valid) {
          console.log(`变更 (change) '${changeId}' 校验通过`);
          if (options.check === true) {
            emitCliHint(
              hintForValidateCheckPass(loadCliConfig(eff.root)?.review?.handoff_mode),
              outMode,
            );
          }
        } else {
          console.error(`变更 (change) '${changeId}' 存在问题`);
          for (const issue of res.issues.filter((i) => i.level !== 'INFO'))
            console.error(`  [${issue.level}] ${issue.path}: ${issue.message}`);
          console.error('下一步：');
          for (const s of CHANGE_NEXT_STEPS) console.error(s);
          const firstFix = res.issues
            .map((i) => hintForValidationIssue(i.message))
            .find((h) => h !== null);
          emitCliHint(firstFix, outMode);
        }
        if (keepInfo) {
          for (const info of infos) console.error(`[${info.level}] ${info.path}: ${info.message}`);
        }
        if (!res.valid) console.error('Error: 校验失败');
        exitWith(res.valid ? 0 : 1);
        return;
      }

      const specScope = options.all || !options.changes || options.specs === true;
      const changeScope = options.all || options.changes === true;
      const defaultSpecsOnly = !options.all && !options.changes;
      const explicitSpecsScope = options.specs === true && options.all !== true;
      const explicitChangesScope = options.changes === true && options.all !== true;
      const effectiveSpecs =
        (defaultSpecsOnly ? true : specScope) && (modules.specs || explicitSpecsScope);
      const effectiveChanges =
        (defaultSpecsOnly ? false : changeScope) && (modules.changes || explicitChangesScope);
      if (explicitSpecsScope && !modules.specs) noteExplicitDisabledModule('specs', outMode);
      if (explicitChangesScope && !modules.changes) noteExplicitDisabledModule('changes', outMode);

      let items: VItem[] = [];
      if (effectiveSpecs) {
        items = items.concat(
          specV1Items(
            {
              harness,
            },
            loadRootSpecEntries(undefined, eff.io),
          ),
        );
        harness.flush();
      }
      if (effectiveChanges) {
        const names = collectChanges(eff.io, eff.root, new Date(), {
          maxScanDepth: maxDepth,
        }).map((c) => c.name);
        items = items.concat(
          changeV1Items(eff, names, { stage: options.stage, strict: options.strict }),
        );
      }
      items.sort(compareItems);
      if (!keepInfo) items = items.map(stripInfo);

      if (outMode !== 'human') {
        renderValidateReport(items, outMode, extra);
        const anyFailed = items.some((i) => !i.valid);
        if (anyFailed) {
          console.error('Error: 校验失败');
          const firstFix = items
            .flatMap((it) => it.issues)
            .map((i) => hintForValidationIssue(i.message))
            .find((h) => h !== null);
          emitCliHint(firstFix, outMode);
        } else if (options.check === true) {
          emitCliHint(
            hintForValidateCheckPass(loadCliConfig(eff.root)?.review?.handoff_mode),
            outMode,
          );
        }
        exitWith(anyFailed ? 1 : 0);
        return;
      }
      renderValidateText(items);
      const anyFailed = items.some((i) => !i.valid);
      if (anyFailed) {
        const kinds = new Set(items.filter((i) => !i.valid).map((i) => i.type));
        console.error('下一步：');
        for (const kind of kinds) {
          for (const s of kind === 'spec' ? SPEC_NEXT_STEPS : CHANGE_NEXT_STEPS) console.error(s);
        }
        console.error('Error: 校验失败');
        const firstFix = items
          .flatMap((it) => it.issues)
          .map((i) => hintForValidationIssue(i.message))
          .find((h) => h !== null);
        emitCliHint(firstFix, outMode);
      } else if (options.check === true) {
        emitCliHint(
          hintForValidateCheckPass(loadCliConfig(eff.root)?.review?.handoff_mode),
          outMode,
        );
      }
      exitWith(anyFailed ? 1 : 0);
    },
  );
}
