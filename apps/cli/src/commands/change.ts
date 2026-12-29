import { lstatSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

import {
  ArchiveConflictError,
  CLOSE_OUT_TASK_HINT,
  StackDiamondError,
  THEOREMS_DIR_REL,
  closeOutTaskLines,
  archiveChange,
  archiveTaskGate,
  changeDiff,
  changeDiffInfo,
  defaultBranch,
  deriveChangeId,
  discoverActiveChangeBranches,
  executeManualRestack,
  harvestAcrossWorktrees,
  hintForArchiveMergeConflict,
  hintForChangeNew,
  hintForChangeStart,
  hintForChangeStartStacked,
  hintForRestackConflict,
  hintForStackDiamondConflict,
  isCleanTree,
  newChange,
  planArchiveCloseOut,
  planManualRestack,
  planStartChange,
  renderChangeIdTemplate,
  splitVerb,
  startChange,
  validateAllSpecs,
  validateSpecCheckFlags,
  decideCloseOutHarness,
  decideCloseOutDangling,
  extractFrontmatter,
  readNeedsSpecsChange,
  type GitLike,
  type RestackSummary,
  type SiblingSpecTouch,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  CliError,
  addSpecDirOption,
  assertModuleEnabledForWrite,
  loadCliConfig,
  loadCliModules,
  loadRootSpecEntries,
  reRootContext,
  instanceDirRelFor,
  specsPrefixFor,
  resolveChangeIdOrExit,
  type CliContext,
  addReportOutputOptions,
  emitCliHint,
  emitReport,
  resolveOutMode,
} from '../cli-shared.ts';
import { makeCliHarnessRunner } from '../harness.ts';
import { detectCiContext, makeAttestedHarnessRunner, type CiContext } from '../specAttestation.ts';
import { isPromptAborted, makeInquirerPromptPort } from '../theorems/prompts.ts';
import { changedTheoremFiles } from './theorem.ts';

function runValidateSweep(ctx: CliContext): boolean {
  const report = validateAllSpecs(loadRootSpecEntries(ctx.root, ctx.io));
  return report.verdicts.some((v) => !v.ok);
}

/** r95: human-readable provenance of a recorded base_branch. */
const BASE_SOURCE_HUMAN: Record<string, string> = {
  flag: '--base',
  config: 'branch.<name>.base',
  upstream: '本地 upstream',
  worktree: '当前分支（worktree 模式）',
  stack: '堆叠前置依赖 depends_on',
  default: '默认分支推断',
};

function warnSiblingSpecTouches(touches: readonly SiblingSpecTouch[] | undefined): void {
  if (touches === undefined || touches.length === 0) return;
  for (const [idx, touch] of touches.entries()) {
    const changeLabel = idx === 0 ? '变更 (change)' : '变更';
    const specsLabel = idx === 0 ? '规格 (specs)' : '规格';
    console.error(
      `[WARNING] 并发活跃${changeLabel} \`${touch.id}\`（\`${touch.branch}\`）已修改${specsLabel}：${touch.touchedSpecs.join(', ')} — 请避免同时编辑重叠的 .feature 文件`,
    );
  }
}

function reportRestackSummary(summary: RestackSummary): void {
  if (summary.outcomes.length === 0) return;
  const failedForHint: {
    id: string;
    branch: string;
    targetBase: string;
    kind: 'conflict' | 'skipped_dirty';
  }[] = [];
  for (const item of summary.outcomes) {
    if (item.status === 'succeeded') {
      const mode = item.amendedCommit
        ? '已修订 restack 提交'
        : item.committed
          ? '已记录绑定'
          : '已变基';
      console.log(
        `已重排 \`${item.id}\`（\`${item.branch}\`）-> 基准 \`${item.newBaseBranch}\`（${mode}）`,
      );
    } else if (item.status === 'up_to_date') {
      console.log(`重排 \`${item.id}\`（\`${item.branch}\`）：已与 \`${item.newBaseBranch}\` 同步`);
    } else if (item.status === 'conflict') {
      console.error(
        `[CONFLICT] 重排 \`${item.id}\`（\`${item.branch}\` 到 \`${item.newBaseBranch}\`）：${item.reason ?? '存在冲突'}`,
      );
      for (const file of item.conflictFiles) console.error(`    - ${file}`);
      failedForHint.push({
        id: item.id,
        branch: item.branch,
        targetBase: item.newBaseBranch,
        kind: 'conflict',
      });
    } else if (item.status === 'skipped_dirty') {
      console.error(
        `[WARNING] 跳过重排 \`${item.id}\`（\`${item.branch}\`）：${item.reason ?? '工作区有未提交变更'}`,
      );
      failedForHint.push({
        id: item.id,
        branch: item.branch,
        targetBase: item.newBaseBranch,
        kind: 'skipped_dirty',
      });
    } else {
      console.error(
        `[WARNING] 跳过重排 \`${item.id}\`（\`${item.branch}\`）：${item.reason ?? '上游未完成重排'}`,
      );
    }
  }
  if (failedForHint.length > 0) {
    emitCliHint(hintForRestackConflict({ failedBranches: failedForHint }), 'human');
  }
}

/** r95: deviation warning when the recorded base_branch is not the default
 * branch — surfaced on attach and on start's --base/--worktree paths. Runs
 * after start/attach already wrote their effects, so an unresolvable default
 * branch skips the warning instead of failing the command. */
function warnBaseBranchDeviation(
  git: GitLike,
  result: { baseBranch: string; baseSource: string },
): void {
  let def: string;
  try {
    def = defaultBranch(git);
  } catch {
    return;
  }
  if (result.baseBranch === def) return;
  const human = BASE_SOURCE_HUMAN[result.baseSource] ?? result.baseSource;
  console.error(
    `[WARNING] base_branch \`${result.baseBranch}\` 偏离默认分支 \`${def}\`（来源：${human}）；合并目标默认指向 \`${result.baseBranch}\` — 可传 --base <branch> 覆盖`,
  );
}

/** r81/r223: run, reuse attestation for, or defer the spec verification command before close-out. */
function enforceCloseOutHarness(
  ctx: CliContext,
  id: string,
  opts: {
    noCheck: boolean;
    forceCheck: boolean;
    deferSpecCheck: boolean;
    ci: CiContext;
  },
): void {
  if (opts.deferSpecCheck) {
    console.error(
      '[INFO] 规格 (spec) 检查已延后至 CI（--defer-spec-check，本地不签发验收凭证，待 CI 终审）',
    );
    return;
  }
  const proposalPath = `llmanspec/changes/${id}/proposal.md`;
  const proposal = ctx.io.exists(proposalPath) ? ctx.io.readText(proposalPath) : '';
  const needsSpecsChange = readNeedsSpecsChange(extractFrontmatter(proposal));
  const specs = loadCliConfig(ctx.root)?.specs;
  const runCommand = specs?.check_command ?? null;
  const nested = process.env.LLMAN_SDD_HARNESS_ACTIVE === '1';
  const runner = makeAttestedHarnessRunner({
    inner: makeCliHarnessRunner(),
    instanceRoot: ctx.root,
    source: 'change archive',
    forceCheck: opts.forceCheck,
    userIgnore: specs?.attestation_ignore,
    ci: opts.ci,
  });
  try {
    const decision = decideCloseOutHarness({
      noCheck: opts.noCheck,
      needsSpecsChange: needsSpecsChange && loadCliModules(ctx.root).specs,
      runCommand,
      nested,
    });
    if (decision.kind === 'abort') {
      throw new CliError(`close-out aborted: ${decision.message}`);
    }
    if (decision.kind === 'skip') {
      if (decision.announce) console.error('已跳过规格 (specs) 检查：--no-check');
      if (decision.warning !== undefined) console.error(`[WARNING] ${decision.warning}`);
    } else {
      const result = runner.run(decision.command, ctx.root, 'check');
      if (result.spawnError !== undefined || result.exitCode !== 0) {
        const why = result.spawnError ?? `exit ${result.exitCode}`;
        throw new CliError(`close-out aborted: spec check failed (${why})`);
      }
    }
    const dangling = decideCloseOutDangling({
      noCheck: opts.noCheck,
      needsSpecsChange,
      danglingCommand: specs?.check_dangling_bdd_command ?? null,
      nested,
    });
    if (dangling.kind === 'abort') {
      throw new CliError(`close-out aborted: ${dangling.message}`);
    }
    if (dangling.kind === 'skip') return;
    const danglingResult = runner.run(dangling.command, ctx.root, 'dangling');
    if (danglingResult.spawnError !== undefined || danglingResult.exitCode !== 0) {
      const why = danglingResult.spawnError ?? `exit ${danglingResult.exitCode}`;
      throw new CliError(`close-out aborted: dangling bdd check failed (${why})`);
    }
  } finally {
    runner.flush();
  }
}

/** `--method squash|ff` guard shared by `change archive` / `change finalize`. */
function assertMergeMethod(method: string | undefined): void {
  if (method !== undefined && method !== 'squash' && method !== 'ff') {
    throw new CliError(`invalid --method: ${method}`, 2);
  }
}

/**
 * r35: the change-id harvest scan must skip symlinks and dot directories.
 * `lstat` (never `stat`) reports the link itself, so a symlink — even one
 * pointing at a directory — is not a directory here and is neither counted nor
 * recursed into. r118: paths are anchored at the git toplevel so the same
 * relative instance directory addresses every linked worktree's own instance.
 */
function harvestIo(top: string): {
  listDir: (p: string) => string[];
  isDirectory: (p: string) => boolean;
} {
  const at = (p: string): string => (isAbsolute(p) ? p : join(top, p));
  const isAbsent = (error: unknown): boolean => {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR';
  };
  return {
    listDir: (p) => {
      try {
        return readdirSync(at(p));
      } catch (error) {
        if (isAbsent(error)) return [];
        throw error;
      }
    },
    isDirectory: (p) => {
      try {
        return lstatSync(at(p)).isDirectory();
      } catch (error) {
        if (isAbsent(error)) return false;
        throw error;
      }
    },
  };
}

/** r113/r118: number harvest for `ctx`'s instance root across linked worktrees. */
function harvestForRoot(ctx: CliContext): ReturnType<typeof harvestAcrossWorktrees> {
  const top = ctx.git.runOpt(['rev-parse', '--show-toplevel']) ?? ctx.root;
  const rel = relative(top, resolve(ctx.root));
  return harvestAcrossWorktrees(
    ctx.git,
    harvestIo(top),
    rel === '' ? 'llmanspec' : join(rel, 'llmanspec'),
  );
}

/**
 * Unified `change new --from` id derivation (r44/r60). With a configured
 * `change_id.template` the id is rendered through it (Strict: referencing an
 * unprovided variable throws, surfacing in both dry-run and real paths); the
 * heuristic slug is otherwise returned unchanged unless an explicit `--verb`
 * is given, in which case the override is applied as `{verb}-{subject}` (r44).
 */
function deriveNewId(ctx: CliContext, description: string, verb: string | undefined): string {
  const slug = deriveChangeId(description);
  const cliConfig = loadCliConfig(ctx.root);
  const template = cliConfig?.change_id?.template;
  if (template) {
    const { verb: v, subject } = splitVerb(slug, verb);
    return renderChangeIdTemplate(template, {
      llman_sdd_unique_id: harvestForRoot(ctx).nextNumber,
      verb: v,
      subject,
      date: new Date().toISOString().slice(0, 10),
    });
  }
  if (verb !== undefined) {
    const { verb: v, subject } = splitVerb(slug, verb);
    return `${v}-${subject}`;
  }
  return slug;
}

export async function enforceArchiveTheoremGate(
  changed: readonly string[],
  options: {
    interactive?: boolean;
    confirm?: (message: string) => Promise<boolean>;
    /** Warning printer (tests inject a no-op); defaults to console.error. */
    warn?: (line: string) => void;
  } = {},
): Promise<void> {
  if (changed.length === 0) return;
  const list = changed.join(', ');
  const interactive =
    options.interactive ?? (process.stdin.isTTY === true && process.stdout.isTTY === true);
  if (!interactive) {
    throw new CliError(
      `检测到相对 merge-base 存在 \`${THEOREMS_DIR_REL}/\` 定理变更：${list}。项目定理（人类维护，只读）严禁由 Agent 流程修改，请交由人类单独审阅并提交定理变更，或先解决冲突后再归档。`,
    );
  }
  const warn = options.warn ?? console.error;
  warn(`[WARNING] 本次归档相对 merge-base 携带了 \`${THEOREMS_DIR_REL}/\` 定理变更：${list}`);
  warn('项目定理（人类维护，只读）由人类独占维护，仅在您亲自审阅这些改动后再确认继续。');
  let confirmed: boolean;
  try {
    const confirm =
      options.confirm ??
      (async (message: string) => (await makeInquirerPromptPort()).confirm(message));
    confirmed = await confirm('Archive anyway with these theorem changes?');
  } catch (error) {
    if (isPromptAborted(error)) confirmed = false;
    else throw error;
  }
  if (!confirmed) throw new CliError('archive cancelled: theorem changes were not confirmed');
}
export function registerChange(program: Command, ctx: CliContext): void {
  const change = program
    .command('change')
    .description('Change lifecycle: new / start / restack / next-id / diff / archive');

  const newCmd = change
    .command('new')
    .description('Create a change draft (exactly one of <id> or --from)')
    .argument('[id]')
    .option('--from <description>', 'description the id is derived from')
    .option('--verb <verb>', 'explicit verb for change_id.template rendering')
    .option('--force', 'overwrite an existing proposal.md')
    .option('--dry-run', 'print the resulting id without creating anything');
  addSpecDirOption(newCmd);
  newCmd.action(
    (
      id: string | undefined,
      options: {
        from?: string;
        verb?: string;
        force?: boolean;
        dryRun?: boolean;
        directory?: string;
      },
    ) => {
      if ((id === undefined) === (options.from === undefined)) {
        throw new CliError('<CHANGE> and --from are mutually exclusive; pass one or the other');
      }
      const rctx = reRootContext(ctx, options.directory);
      if (options.dryRun) {
        console.log(id ?? deriveNewId(rctx, options.from as string, options.verb));
        return;
      }
      assertModuleEnabledForWrite(rctx.root, 'changes');
      const theoremsEnabled = loadCliModules(rctx.root).theorems;
      if (options.from !== undefined) {
        const derived = deriveNewId(rctx, options.from, options.verb);
        console.log(`已生成变更 (change) id：${derived}`);
        const result = newChange(rctx.io, { id: derived, force: options.force });
        console.log(`./${result.path}`);
        emitCliHint(hintForChangeNew(derived, { theoremsEnabled }), 'human');
        return;
      }
      const result = newChange(rctx.io, { id, force: options.force });
      console.log(`./${result.path}`);
      emitCliHint(hintForChangeNew(id as string, { theoremsEnabled }), 'human');
    },
  );

  const startCmd = change
    .command('start')
    .description(
      'Create sdd/<id> (auto-stacking on a single bound predecessor), or bind the current feature branch',
    )
    .argument('<id>')
    .option(
      '--branch-prefix <prefix>',
      'feature branch prefix (default: sdd.branch_prefix config, then sdd/)',
    )
    .option(
      '--base <branch>',
      'explicit fork-source branch to record (must be an existing local branch)',
    )
    .option('--no-stack', 'skip automatic stacking on bound active depends_on predecessors')
    .option('--dry-run', 'preview resolved branch, base, and stack plan without writing')
    .option('--force', 'rebind an already attached change to the current branch')
    .option(
      '--worktree',
      'create the branch in a dedicated worktree (sdd.worktree_root / sdd.worktree_naming config) instead of switching this checkout',
    );
  addSpecDirOption(startCmd);
  startCmd.action(
    (
      id: string,
      options: {
        branchPrefix?: string;
        base?: string;
        stack?: boolean;
        dryRun?: boolean;
        force?: boolean;
        worktree?: boolean;
        directory?: string;
      },
    ) => {
      const rctx = reRootContext(ctx, options.directory);
      if (options.dryRun !== true) assertModuleEnabledForWrite(rctx.root, 'changes');
      const resolved = resolveChangeIdOrExit(rctx, program, id);
      const git = rctx.git;
      const config = loadCliConfig(rctx.root);
      const harnessConfigured = [
        config?.specs?.check_command,
        config?.specs?.check_dangling_bdd_command,
      ].some((command) => typeof command === 'string' && command.trim() !== '');
      const startOpts = {
        branchPrefix: options.branchPrefix ?? config?.sdd?.branch_prefix ?? 'sdd/',
        base: options.base,
        noStack: options.stack === false,
        force: options.force,
        worktree: options.worktree,
        worktreeRoot: config?.sdd?.worktree_root ?? undefined,
        worktreeNaming: config?.sdd?.worktree_naming ?? undefined,
        instanceDirRel: instanceDirRelFor(rctx),
        specsPrefix: specsPrefixFor(rctx),
      };
      try {
        if (options.dryRun) {
          const plan = planStartChange(git, rctx.io, resolved.id, startOpts);
          const sourceLabel = BASE_SOURCE_HUMAN[plan.baseSource] ?? plan.baseSource;
          console.log(
            `将 ${plan.mode} 变更 (change) \`${plan.id}\` -> 分支 \`${plan.branch}\`，base-branch \`${plan.baseBranch}\`（来源：${sourceLabel}）`,
          );
          if (plan.stackedOnChangeId !== undefined) {
            console.log(
              `将堆叠于 \`${plan.stackedOnChangeId}\`（\`${plan.baseBranch}\`）${plan.willCarryDraft ? '，并携带 HEAD 中的草案文档' : ''}`,
            );
          }
          if (plan.worktreePath !== undefined) console.log(`将创建 worktree ${plan.worktreePath}`);
          if (plan.unboundPredecessors.length > 0) {
            console.error(
              `[WARNING] depends_on 前置变更尚未绑定分支：${plan.unboundPredecessors.join(', ')}`,
            );
          }
          warnSiblingSpecTouches(plan.siblingSpecTouches);
          return;
        }
        const result = startChange(git, rctx.io, resolved.id, startOpts);
        if (result.unboundPredecessors !== undefined && result.unboundPredecessors.length > 0) {
          console.error(
            `[WARNING] depends_on 前置变更仍为未绑定草案：${result.unboundPredecessors.join(', ')} — 如需堆叠分支，请先对前置变更执行 \`change start\``,
          );
        }
        warnSiblingSpecTouches(result.siblingSpecTouches);
        warnBaseBranchDeviation(git, result);
        console.log(
          `已启动变更 (change) \`${resolved.id}\` → 分支 \`${result.branch}\` base \`${result.baseSha}\` base-branch \`${result.baseBranch}\``,
        );
        if (result.stackedOnChangeId !== undefined) {
          console.log(
            `已堆叠于 \`${result.stackedOnChangeId}\`（\`${result.baseBranch}\`）${result.carriedDraft ? '（已携带 HEAD 中的草案文档）' : ''}`,
          );
        }
        if (result.worktreePath !== undefined) console.log(`worktree ${result.worktreePath}`);
        const specsEnabled = loadCliModules(rctx.root).specs;
        if (result.stackedOnChangeId !== undefined) {
          emitCliHint(
            hintForChangeStartStacked({
              id: resolved.id,
              parentId: result.stackedOnChangeId,
              parentBranch: result.baseBranch,
              harnessConfigured,
              specsEnabled,
            }),
            'human',
          );
        } else {
          emitCliHint(
            hintForChangeStart(resolved.id, { harnessConfigured, specsEnabled }),
            'human',
          );
        }
      } catch (error) {
        if (error instanceof StackDiamondError) {
          emitCliHint(
            hintForStackDiamondConflict({
              id: error.context.id,
              parents: error.context.boundDeps.map((d) => ({ id: d.id, branch: d.branch })),
            }),
            'human',
          );
          throw new CliError(error.message);
        }
        throw error;
      }
    },
  );

  const restackCmd = change
    .command('restack')
    .description('Rebase a bound change branch and its stacked descendants onto updated bases')
    .argument('[id]')
    .option('--onto <branch>', 'explicit local base branch to re-anchor onto')
    .option('--dry-run', 'preview the restack plan without modifying git or disk');
  addSpecDirOption(restackCmd);
  restackCmd.action(
    (
      id: string | undefined,
      options: {
        onto?: string;
        dryRun?: boolean;
        directory?: string;
      },
    ) => {
      const rctx = reRootContext(ctx, options.directory);
      const instanceDirRel = instanceDirRelFor(rctx);
      let resolvedId: string | null = null;
      if (id !== undefined) {
        const activeBranches = discoverActiveChangeBranches(rctx.git, rctx.io, { instanceDirRel });
        const exact = activeBranches.find((entry) => entry.id === id);
        if (exact !== undefined) {
          resolvedId = exact.id;
        } else {
          const prefixed = activeBranches.filter((entry) => entry.id.startsWith(id));
          if (prefixed.length === 1) {
            resolvedId = prefixed[0]!.id;
          } else if (prefixed.length > 1) {
            throw new CliError(
              `ambiguous change id prefix \`${id}\`; matches: ${prefixed.map((e) => e.id).join(', ')}`,
            );
          } else {
            resolvedId = resolveChangeIdOrExit(rctx, program, id).id;
          }
        }
      }
      let plan;
      try {
        plan = planManualRestack(rctx.git, rctx.io, resolvedId, {
          onto: options.onto,
          instanceDirRel,
        });
      } catch (error) {
        throw new CliError((error as Error).message);
      }
      if (options.dryRun) {
        const nodes = [plan.root, ...plan.downstream];
        for (const node of nodes) {
          console.log(
            `将重排 \`${node.id}\`（\`${node.branch}\`）：${node.oldBaseBranch} -> ${node.newBaseBranch}`,
          );
        }
        return;
      }
      assertModuleEnabledForWrite(rctx.root, 'changes');
      const summary = executeManualRestack(rctx.git, rctx.io, plan, { instanceDirRel });
      reportRestackSummary(summary);
      if (summary.hasConflictOrSkip) {
        throw new CliError('restack completed with conflict or skipped branch(es)');
      }
    },
  );

  const nextId = change
    .command('next-id')
    .description('Preview the next free change id number (read-only)');
  addReportOutputOptions(nextId, { outputHint: 'json (r35 harvest payload); toon default' });
  addSpecDirOption(nextId);
  nextId.action(
    (options: { json?: boolean; output?: string; compactJson?: boolean; directory?: string }) => {
      const rctx = reRootContext(ctx, options.directory);
      const harvest = harvestForRoot(rctx);
      const human = (): string => {
        const lines: string[] = [];
        if (harvest.maxNumber === null) lines.push('目录树中未找到带编号的变更 (change) 目录');
        else lines.push(`当前最大编号：${harvest.maxNumber}`);
        lines.push(`下一个可用编号：${harvest.nextNumber}`);
        return lines.join('\n');
      };
      const bare =
        options.output === undefined && options.json !== true && options.compactJson !== true;
      if (bare) console.log(human());
      else emitReport(harvest, options, human);
      for (const w of harvest.warnings) console.error(`[WARNING] ${w}`);
    },
  );

  const archiveCmd = change
    .command('archive')
    .description('Validate, merge the feature branch, remove the change dir, and close out')
    .argument('<id>')
    .option('--into <branch>', 'merge target override (defaults to base_branch)')
    .option(
      '--method <method>',
      'merge method: squash | ff (default: sdd.merge_method config, then squash)',
    )
    .option('--no-check', 'skip the pre-merge validation sweep')
    .option('--force-check', 'force full spec check execution and refresh local attestation')
    .option('--defer-spec-check', 'defer spec check commands to CI (local only; rejected in CI)')
    .option('--no-commit', 'skip the close-out commit (manual/CI history)')
    .option('--no-restack', 'skip automatic restack of downstream stacked branches')
    .option('--keep-branch', 'keep the merged feature branch (default for squash)')
    .option('--delete-branch', 'delete the merged feature branch (default for ff)')
    .option('--dry-run', 'print the close-out plan without modifying disk or git');
  addSpecDirOption(archiveCmd);
  archiveCmd.action(
    async (
      id: string,
      options: {
        into?: string;
        method?: string;
        check?: boolean;
        forceCheck?: boolean;
        deferSpecCheck?: boolean;
        commit?: boolean;
        restack?: boolean;
        keepBranch?: boolean;
        deleteBranch?: boolean;
        dryRun?: boolean;
        directory?: string;
      },
    ) => {
      assertMergeMethod(options.method);
      if (options.keepBranch === true && options.deleteBranch === true) {
        throw new CliError('--delete-branch 与 --keep-branch 不能同时使用', 2);
      }
      const ci = detectCiContext();
      const flagCheck = validateSpecCheckFlags({
        isCi: ci.isCi,
        forceCheck: options.forceCheck === true,
        deferSpecCheck: options.deferSpecCheck === true,
        noCheck: options.check === false,
      });
      if (!flagCheck.ok) {
        throw new CliError(flagCheck.message ?? '规格 (spec) 检查旗标组合无效', 2);
      }
      const rctx = reRootContext(ctx, options.directory);
      const resolved = resolveChangeIdOrExit(rctx, program, id);
      id = resolved.id;
      const config = loadCliConfig(rctx.root);
      const method = (options.method ?? config?.sdd?.merge_method ?? 'squash') as 'squash' | 'ff';
      if (options.dryRun) {
        const plan = planArchiveCloseOut(rctx.git, rctx.io, id, {
          into: options.into,
          method,
          specsPrefix: specsPrefixFor(rctx),
          noCommit: options.commit === false,
          keepBranch: options.keepBranch === true,
          deleteBranch: options.deleteBranch === true,
          noRestack: options.restack === false,
        });
        console.log(
          `将合并 ${plan.branch} -> ${plan.target}（${plan.method}）并移除 ${plan.removeDir}`,
        );
        if (plan.unblocked.length > 0) {
          console.log(`将从下游 depends_on 移除 \`${id}\`：${plan.unblocked.join(', ')}`);
        }
        if (plan.restackPlan.length > 0) {
          const desc = plan.restackPlan
            .map((node) => `${node.id} (${node.branch} -> ${node.newBaseBranch})`)
            .join(', ');
          console.log(`将重排下游分支：${desc}`);
        }
        console.log(
          plan.willDeleteBranch
            ? `将删除已合并分支 \`${plan.branch}\``
            : `将保留已合并分支 \`${plan.branch}\` 供审查`,
        );
        console.log(`提交标题：${plan.commitSubject}`);
        return;
      }
      assertModuleEnabledForWrite(rctx.root, 'changes');
      const tasksPath = `llmanspec/changes/${id}/tasks.md`;
      const gate = archiveTaskGate(rctx.io.exists(tasksPath) ? rctx.io.readText(tasksPath) : null);
      if (gate.blocked) {
        console.error(`归档受阻：尚有 ${gate.pendingLines.length} 项未勾选任务。`);
        for (const line of gate.pendingLines) {
          console.error(`  - [ ] ${line.replace(/^-\s+\[ \]\s*/u, '').trim()}`);
        }
        const closeOut = closeOutTaskLines(gate.pendingLines);
        if (closeOut.length > 0) {
          console.error(
            `  任务 "${closeOut[0]?.replace(/^-\s+\[ \]\s*/u, '').trim() ?? ''}" 像是收尾归档步骤；${CLOSE_OUT_TASK_HINT}`,
          );
        }
        throw new CliError('archive blocked by unchecked tasks');
      }
      if (options.check !== false) {
        const failed = runValidateSweep(rctx);
        if (failed) {
          throw new CliError('archive aborted: validation sweep failed (use --no-check to skip)');
        }
        await enforceArchiveTheoremGate(changedTheoremFiles(rctx, undefined));
      }
      if (!isCleanTree(rctx.git)) {
        throw new CliError('`change archive` requires a clean working tree');
      }
      enforceCloseOutHarness(rctx, id, {
        noCheck: options.check === false,
        forceCheck: options.forceCheck === true,
        deferSpecCheck: options.deferSpecCheck === true,
        ci,
      });
      let result;
      try {
        result = archiveChange(rctx.git, rctx.io, id, {
          into: options.into,
          method,
          skipCleanTree: true,
          noCommit: options.commit === false,
          keepBranch: options.keepBranch === true,
          deleteBranch: options.deleteBranch === true,
          noRestack: options.restack === false,
          specsPrefix: specsPrefixFor(rctx),
          specsEnabled: loadCliModules(rctx.root).specs,
        });
      } catch (error) {
        if (error instanceof ArchiveConflictError) {
          const c = error.context;
          console.error(
            `[CONFLICT] 归档 \`${c.id}\`：${c.featureBranch} -> ${c.targetBranch}（${c.method}）`,
          );
          console.error(`  worktree：${c.worktreePath}（已干净回滚）`);
          if (c.conflictFiles.length > 0) {
            console.error(`  冲突文件（${c.conflictFiles.length} 个）：`);
            for (const file of c.conflictFiles) console.error(`    - ${file}`);
          } else {
            console.error('  原因：目标分支已分叉，无法 fast-forward 合并');
          }
          emitCliHint(
            hintForArchiveMergeConflict({
              id: c.id,
              featureBranch: c.featureBranch,
              targetBranch: c.targetBranch,
              touchesSpecs: c.touchesSpecs,
            }),
            'human',
          );
          throw new CliError(error.message);
        }
        throw error;
      }
      for (const w of result.warnings) console.error(`[WARNING] ${w}`);
      if (options.commit === false) {
        console.log(
          `已归档 \`${id}\`（已在 ${result.target} 移除 ${result.removedDir}；已跳过收尾提交 — 请运行：git add -A && git commit -m "${result.commitSubject}"）`,
        );
      } else {
        console.log(
          `已归档 \`${id}\`（已移除 ${result.removedDir}；已在 ${result.target} 提交 "${result.commitSubject}"）`,
        );
      }
      if (result.unblocked.length > 0) {
        console.log(`已从下游移除 \`${id}\`：${result.unblocked.join(', ')}`);
      }
      reportRestackSummary(result.restack);
      if (result.branchDeleted) {
        console.log('已删除已合并分支');
      }
      if (result.executedIn !== null) {
        console.log(`已在目标 worktree 执行：${result.executedIn}`);
      }
    },
  );

  const diffCmd = change
    .command('diff')
    .description('Print the bound branch diff vs base')
    .argument('<id>')
    .option('--export-patch <path>', 'write the diff to a file instead of stdout');
  addReportOutputOptions(diffCmd, {
    outputHint: 'json {change,branch,base,commitCount}; toon default',
  });
  addSpecDirOption(diffCmd);
  diffCmd.action(
    (
      id: string,
      options: {
        json?: boolean;
        output?: string;
        compactJson?: boolean;
        exportPatch?: string;
        directory?: string;
      },
    ) => {
      const rctx = reRootContext(ctx, options.directory);
      const resolved = resolveChangeIdOrExit(rctx, program, id);
      id = resolved.id;
      const git = ctx.git;
      const diff = changeDiff(git, rctx.io, id);
      if (options.exportPatch !== undefined) {
        ctx.io.writeText(options.exportPatch, diff);
        console.log(`已写入 ${options.exportPatch}`);
        return;
      }
      if (resolveOutMode(options.output, options.json, options.compactJson) !== 'human') {
        emitReport(changeDiffInfo(git, rctx.io, id), options);
        return;
      }
      if (diff.trim() === '') console.log('相对基准无差异（空 diff）');
      else console.log(diff);
    },
  );
}
