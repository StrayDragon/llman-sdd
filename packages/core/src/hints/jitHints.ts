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

export function hintForChangeNew(id: string): CliHint {
  return {
    kind: 'next',
    text: `先运行 \`llman-sdd theorem list\` 核对提案与人类定理是否存在冲突；可在 change 目录内自由草拟（笔记、图或 HTML），就绪后运行 \`llman-sdd change start ${id}\``,
  };
}

export function hintForChangeStart(id: string): CliHint {
  return {
    kind: 'next',
    text: `在当前分支编码并测试（仅高层边界、状态或主流程变化时更新 llmanspec/specs/**，否则设 needs_specs_change: false）；完成后运行 \`llman-sdd validate ${id} --check --strict\``,
  };
}

export function hintForChangeStartStacked(opts: {
  id: string;
  parentId: string;
  parentBranch: string;
}): CliHint {
  return {
    kind: 'next',
    text: `已自动栈式分叉自前置 \`${opts.parentId}\`（\`${opts.parentBranch}\`）。可先仅编辑并提交 llmanspec/specs/** 后用 \`llman-sdd studio open\` 增量预览，实现完成再运行 \`llman-sdd validate ${opts.id} --check --strict\``,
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
    text: '修复实现以满足上述人类定理；严禁修改 llmanspec/theorems/、削弱测试或绕过检查。若需求与定理冲突，立即停机向人类报告',
  };
}

export function hintForGlossaryNotFound(query: string): CliHint {
  return {
    kind: 'fix',
    text: `未找到术语 \`${query}\`：运行 \`llman-sdd glossary list\` 查看全部词条，或直接在 \`llmanspec/glossary/\` 增补该项目的专属术语（name/aliases 使用 \`[[术语]]\` 形态）`,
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
  E1: 'E1: 检查状态/流程表是否使用合法 zh-Hans 中文列名且源/目标单元格非空',
  E2: 'E2: 移除重复迁移边，或补充区分条件/分支标签',
  E3: 'E3: 修复孤立或不可达节点，确保所有节点从初始入口可达',
  E4: 'E4: 确保每条终止路径都到达显式终态或 `[结束:X]` 节点',
  F3: 'F3: 确保 `@flow` 大纲为 0 步骤并使用 `当前步骤 | 分支 | 下一步` 列名',
  N6: 'N6: 对齐子图 `[结束:X]` 终态标签与父级引用节点的出边分支名',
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
  if (message.includes('Why section') || message.includes('What Changes section')) {
    return {
      kind: 'fix',
      text: '在 proposal.md 补充 `## Why` 与 `## What Changes` 小节',
    };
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
      text: '依赖的 change 不在活跃队列中：若已完成收口请将其从 depends_on/blocks 移除，否则修正拼写错误',
    };
  }
  if (message.includes('concurrent spec overlap')) {
    return {
      kind: 'fix',
      text: '同级并发活跃分支修改了同一 .feature 规格文件：若应串行推进请在 proposal.md 声明 depends_on 并执行 `llman-sdd change restack --onto <前驱分支>`，否则拆分到不同能力文件避免合入冲突',
    };
  }
  return null;
}
