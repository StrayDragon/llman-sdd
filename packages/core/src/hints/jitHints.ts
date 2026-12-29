/**
 * Pure event-driven contextual CLI hints (Just-in-Time hints, cli r203).
 * Zero IO: core computes single-line `[hint] next:` / `[hint] fix:` hints and
 * machine-mode gating; CLI renders them to stderr in non-JSON modes so stdout
 * remains pure.
 */

export type CliHintKind = 'next' | 'fix';

export interface CliHint {
  readonly kind: CliHintKind;
  readonly text: string;
}

export type HintOutputMode = 'toon' | 'json' | 'compact-json' | 'human';

/** JSON and compact-json modes must stay 100% pure machine payloads. */
export function shouldEmitCliHint(mode: HintOutputMode): boolean {
  return mode !== 'json' && mode !== 'compact-json';
}

export function formatCliHint(hint: CliHint): string {
  return `[hint] ${hint.kind}: ${hint.text}`;
}

export function hintForInitNext(opts: { specsEnabled?: boolean } = {}): CliHint {
  const specsSuffix =
    opts.specsEnabled === false
      ? ''
      : '；按需在 `llmanspec/config.yaml` 配置 `specs.check_command`';
  return {
    kind: 'next',
    text: `实例根 \`AGENTS.md\` 已写入瘦指针块指向 \`llmanspec/AGENTS.md\`（\`CLAUDE.md\` 宿主请手动引入该文件；Claude Code/Cursor 按需将 \`.agents/skills/\` 链接至宿主技能目录）${specsSuffix}`,
  };
}

export function hintForChangeNew(id: string, opts: { theoremsEnabled?: boolean } = {}): CliHint {
  const theoremPrefix =
    opts.theoremsEnabled === false
      ? ''
      : '先运行 `llman-sdd theorem list` 核对提案与项目定理是否存在冲突；';
  return {
    kind: 'next',
    text: `${theoremPrefix}可在 change 目录内自由草拟（笔记、图或 HTML），在默认分支草拟后请先 \`git commit\` 草案保持工作树干净，再运行 \`llman-sdd change start ${id}\``,
  };
}

function completionHint(id: string, harnessConfigured: boolean, specsEnabled: boolean): string {
  if (!specsEnabled) {
    return '完成后运行 `llman-sdd validate --all --strict`，并以项目自身测试输出为证据';
  }
  if (harnessConfigured) {
    return `完成后运行 \`llman-sdd validate ${id} --check --strict\``;
  }
  return '完成后运行 `llman-sdd validate --all --strict`（若 `specs.anchors.enabled` 为 true 再运行 `llman-sdd validate --anchors --strict`），并以项目自身测试输出为证据';
}

export function hintForChangeStart(
  id: string,
  opts: { harnessConfigured: boolean; specsEnabled?: boolean },
): CliHint {
  const specsEnabled = opts.specsEnabled !== false;
  const specClause = specsEnabled
    ? '（仅高层边界、状态或主流程变化时更新 llmanspec/specs/**，否则设 needs_specs_change: false）'
    : '';
  return {
    kind: 'next',
    text: `在当前分支编码并测试${specClause}；${completionHint(id, opts.harnessConfigured, specsEnabled)}`,
  };
}

export function hintForChangeStartStacked(opts: {
  id: string;
  parentId: string;
  parentBranch: string;
  harnessConfigured: boolean;
  specsEnabled?: boolean;
}): CliHint {
  const specsEnabled = opts.specsEnabled !== false;
  const specClause = specsEnabled
    ? '（仅高层边界、状态或主流程变化时更新 llmanspec/specs/**）'
    : '';
  return {
    kind: 'next',
    text: `已自动栈式分叉自前置 \`${opts.parentId}\`（\`${opts.parentBranch}\`）。在当前分支实现并测试${specClause}，${completionHint(opts.id, opts.harnessConfigured, specsEnabled)}`,
  };
}

export function hintForStackDiamondConflict(opts: {
  id: string;
  parents: readonly { id: string; branch: string }[];
}): CliHint {
  const first = opts.parents[0]?.branch ?? '<branch>';
  return {
    kind: 'fix',
    text: `存在多个未合并活跃前驱分支（菱形依赖），无法自动猜测栈基线：建议保持草案等待至少一个前驱 \`llman-sdd change archive\` 后重试，或显式指定 \`llman-sdd change start ${opts.id} --base ${first}\` / \`--no-stack\``,
  };
}

export function hintForRestackConflict(opts: {
  failedBranches: readonly {
    id: string;
    branch: string;
    targetBase: string;
    kind?: 'conflict' | 'skipped_dirty';
  }[];
}): CliHint {
  const firstConflict = opts.failedBranches.find((b) => (b.kind ?? 'conflict') === 'conflict');
  if (firstConflict !== undefined) {
    return {
      kind: 'fix',
      text: `已自动 \`git rebase --abort\` 回滚保洁并保活原上游分支。请先处理 \`${firstConflict.branch}\` 相对 \`${firstConflict.targetBase}\` 的冲突后执行 \`llman-sdd change restack ${firstConflict.id} --onto ${firstConflict.targetBase}\`（若冲突涉及高层规格语义漂移，先向人类汇报）`,
    };
  }
  const firstDirty = opts.failedBranches[0];
  if (firstDirty !== undefined) {
    return {
      kind: 'fix',
      text: `分支 \`${firstDirty.branch}\` 所在 worktree 有未提交改动已跳过重栈并保活原上游分支。清理该 worktree 后运行 \`llman-sdd change restack ${firstDirty.id} --onto ${firstDirty.targetBase}\``,
    };
  }
  return {
    kind: 'fix',
    text: '下游重栈存在未完成节点，请清理对应 worktree 或冲突后运行 `llman-sdd change restack`',
  };
}

export function hintForValidateCheckPass(handoffMode?: 'ask' | 'inline' | 'file'): CliHint {
  const mode = handoffMode ?? 'ask';
  return {
    kind: 'next',
    text: `非平凡改动须通过 llman-sdd-review 启动独立只读裁判核验（单会话交接模式 review.handoff_mode: ${mode}）`,
  };
}

export function hintForTheoremListCompact(): CliHint {
  return {
    kind: 'next',
    text: '命中相关作用域或语义时，运行 `llman-sdd theorem show <id>` 或直读对应 yaml 核对细则；传 `--full` 查看全文',
  };
}

export function hintForTheoremCheckFailure(): CliHint {
  return {
    kind: 'fix',
    text: '修复实现以满足上述项目定理；严禁修改 llmanspec/theorems/、削弱测试或绕过检查。若需求与定理冲突，立即停机向人类报告（人类如需调整定理可运行 `llman-sdd theorem edit <id>`）',
  };
}

export function hintForTheoremDoctor(): CliHint {
  return {
    kind: 'fix',
    text: '运行 `llman-sdd theorem doctor` 查看物理状态诊断与人类恢复命令（严禁由 Agent 直接编辑或解锁 llmanspec/theorems/）',
  };
}

export function hintForGlossaryNotFound(query: string): CliHint {
  return {
    kind: 'fix',
    text: `未找到术语 \`${query}\`：运行 \`llman-sdd glossary list --include-builtin\` 查看项目与内置词条；若尚未初始化术语表先运行 \`llman-sdd glossary init\`，再在 \`llmanspec/glossary/\` 增补（name/aliases 使用 \`[[术语]]\` 形态）；项目词条与内置词条同 id/name/alias 时会遮蔽内置词条`,
  };
}

export function hintForGlossaryCheckFailure(): CliHint {
  return {
    kind: 'fix',
    text: '修正 llmanspec/glossary/ 中的 YAML Schema 或重复 id/别名冲突；name 与 aliases 须保持 `[[术语]]` 字面形态，软锚点 WARNING 不会阻断校验',
  };
}

export function hintForArchiveMergeConflict(opts: {
  id: string;
  featureBranch: string;
  targetBranch: string;
  touchesSpecs: boolean;
}): CliHint {
  const specNote = opts.touchesSpecs
    ? '冲突涉及 llmanspec/specs/，若存在高层规格语义漂移或硬项目定理冲突，先停工向人类汇报；'
    : '';
  return {
    kind: 'fix',
    text: `已自动回滚目标分支 \`${opts.targetBranch}\` 保持干净，\`llmanspec/changes/${opts.id}/\` 未删除。${specNote}请在特性分支 \`${opts.featureBranch}\` 执行 \`git merge ${opts.targetBranch}\`（或 \`git rebase ${opts.targetBranch}\`）解决冲突并重跑全量验收与独立审查，再重新运行 \`llman-sdd change archive ${opts.id}\``,
  };
}

const STUDIO_DIAGNOSTIC_HINTS: Readonly<Record<string, string>> = {
  E1: 'E1: 检查状态表是否至少包含 2 个非空状态和 1 条有效迁移边',
  E2: 'E2: 移除同一源状态上的重复迁移边，或补充区分条件/事件标签',
  E3: 'E3: 修复不可达状态，确保所有状态均可从初始状态到达',
  E4: 'E4: 修复死锁/陷阱状态，确保每条非终态路径都能到达显式终态或回到初始态',
  W1: 'W1: 带条件出边的状态缺少兜底/否则分支，请补充未命中条件的处理分支',
  W2: 'W2: 将草稿占位状态名（如 `新状态1`）替换为真实领域状态名',
  F1: 'F1: `@flow` 流程图至少需要 2 个不同步骤、1 条连线与明确的起始步骤（如 `[开始]`）',
  F2: 'F2: 修复 `@flow` 中从起始步骤不可达的孤立步骤',
  F3: 'F3: 标记为 `类型=判断` 的步骤出度不足 2，请补全全部条件分支',
  F4: 'F4: 将 `@flow` 中的草稿占位步骤名（如 `新步骤1`）替换为真实业务动作名',
  N6: 'N6: 对齐子图 `[结束:X]`/`[终止:Y]` 出口标签与父级引用节点的出边分支名',
  A1: 'A1: 无 `引用` 指针的叶子节点须填写非空 `人类说明`，或添加 `@req:<id>[#<场景名>]` 展开子图',
};

export function hintForStudioDiagnostic(code: string): CliHint | null {
  const text = STUDIO_DIAGNOSTIC_HINTS[code];
  return text === undefined ? null : { kind: 'fix', text };
}

export function hintForValidationIssue(message: string): CliHint | null {
  if (message.includes('# purpose:')) {
    return {
      kind: 'fix',
      text: '在 .feature 文件顶部补充 `# purpose: <一句话概述>` 注释头',
    };
  }
  if (message.includes('N6') || message.includes('exit label')) {
    return { kind: 'fix', text: STUDIO_DIAGNOSTIC_HINTS.N6! };
  }
  if (message.includes('A1') || message.includes('人类说明')) {
    return { kind: 'fix', text: STUDIO_DIAGNOSTIC_HINTS.A1! };
  }
  if (message.includes('unchecked task')) {
    return {
      kind: 'fix',
      text: '完成并勾选 tasks.md 剩余任务（收口步骤不应列为任务项）',
    };
  }
  if (
    message.includes('depends_on references unknown change') ||
    message.includes('blocks references unknown change')
  ) {
    return {
      kind: 'fix',
      text: '依赖的 change 不在活跃队列中：若已完成收口或已延后至 `llmanspec/changes_deferred/` 请调整 depends_on/blocks，否则修正拼写错误',
    };
  }
  if (message.includes('concurrent spec overlap')) {
    return {
      kind: 'fix',
      text: '同级并发活跃分支修改了同一 .feature 规格文件：若应串行推进请在 proposal.md 声明 depends_on 并执行 `llman-sdd change restack <id> --onto <前驱分支>`，否则拆分到不同能力文件避免合入冲突',
    };
  }
  return null;
}
