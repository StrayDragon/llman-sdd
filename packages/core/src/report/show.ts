import { changeTitle, countTasks, stageFor, type ChangeFsIo } from '../change/collect.ts';
import {
  extractFrontmatter,
  readBinding,
  readNeedsSpecsChange,
  DEFAULT_SPECS_PREFIX,
  specsLanded as specsLandedOf,
} from '../change/frontmatter.ts';
import { CHANGES_DIR } from '../change/lifecycle.ts';
import { currentBranch, isCleanTree, type GitLike } from '../git/spawnGit.ts';
import { discoverSpecs } from '../validation/discover.ts';
/**
 * show change JSON (peripheral-commands capability, r21): predecessor field set and
 * gate structure (clean-tree / on-bound-branch / stage-complete /
 * specs-landed / tasks-done / validate). Object keys are inserted in predecessor's
 * order; consumers compare structurally. Effects flow through the injected
 * FsIo and GitLike ports — this module stays pure.
 */
import { validateAllSpecs } from '../validation/validate.ts';

export type ShowFsIo = ChangeFsIo;

export interface ShowDeps {
  /** Single IO for change docs, tasks, and spec scope checks. */
  io: ShowFsIo;
  git: GitLike;
  root: string;
  specsDir: string;
  /** r119: instance-relative specs prefix of this root (specs-landed gate). */
  specsPrefix?: string;
}

export function showChangeJson(
  deps: ShowDeps,
  id: string,
  opts: { matchedViaPrefix?: boolean } = {},
): Record<string, unknown> {
  const { io, git, root } = deps;
  const dir = `${root}/${CHANGES_DIR}/${id}`;
  const proposalPath = `${dir}/proposal.md`;
  if (!io.exists(proposalPath)) throw new Error(`change not found: ${id}`);

  const proposal = io.readText(proposalPath);
  const hasDesign = io.exists(`${dir}/design.md`);
  const hasTasks = io.exists(`${dir}/tasks.md`);
  const binding = readBinding(proposal);
  const stage = stageFor(hasDesign, hasTasks, binding !== null);

  const artifacts = ['proposal.md', 'design.md', 'tasks.md'].filter((f) =>
    io.exists(`${dir}/${f}`),
  );
  const { completed, total } = hasTasks
    ? countTasks(io.readText(`${dir}/tasks.md`))
    : { completed: 0, total: 0 };

  let cleanTree = false;
  let current = null;
  try {
    cleanTree = isCleanTree(git);
    current = currentBranch(git);
  } catch {
    current = null;
  }
  const onBoundBranch = binding !== null && current === binding.branch;

  const specsPrefix = deps.specsPrefix ?? DEFAULT_SPECS_PREFIX;
  let landedOnBranch = false;
  if (binding !== null) {
    landedOnBranch = specsLandedOf(git, binding, specsPrefix);
  }
  const needsSpecsChange = readNeedsSpecsChange(extractFrontmatter(proposal));

  const tasksDone = !hasTasks || total === 0 || completed >= total;
  const specReport = validateAllSpecs(discoverSpecs(deps.specsDir, io));
  const validateOk = !specReport.failed && tasksDone;

  const tasksHint = tasksDone ? '' : `${total - completed} 个未勾选任务`;

  const gateChecks = [
    {
      name: 'clean-tree',
      pass: cleanTree,
      hint: cleanTree ? '' : '执行 change start 前请先提交或暂存工作区改动',
    },
    {
      name: 'on-bound-branch',
      pass: onBoundBranch,
      hint: onBoundBranch ? '' : '变更 (change) 尚未绑定分支；运行 `llman-sdd change start <id>`',
    },
    {
      name: 'stage-complete',
      pass: true,
      hint: '',
    },
    {
      name: 'specs-landed',
      pass: landedOnBranch || !needsSpecsChange,
      hint:
        landedOnBranch || !needsSpecsChange
          ? ''
          : `请在绑定分支编辑 ${specsPrefix} 下的现行规格并提交（如无规格改动请将 needs_specs_change 设为 false）`,
    },
    {
      name: 'tasks-done',
      pass: tasksDone,
      hint: tasksHint,
    },
    {
      name: 'validate',
      pass: validateOk,
      hint: validateOk ? '' : '请修复 `llman-sdd validate <id> --strict` 报告的问题',
    },
  ];

  return {
    id,
    path: id,
    title: changeTitle(proposal),
    stage,
    artifacts,
    readyToImplement: gateChecks.every((g) => g.pass),
    specsLanded: landedOnBranch,
    needsSpecsChange,
    attached: binding !== null,
    gateChecks,
    matchedViaPrefix: opts.matchedViaPrefix === true,
  };
}
