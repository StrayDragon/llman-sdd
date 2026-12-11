import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import {
  discoverTheoremFiles,
  renderTheoremUnifiedDiff,
  validateTheoremSet,
  type TheoremTransactionSpecState,
} from '@llman-sdd/core';
import { createActor, createAsyncLogic } from 'xstate';

import type { CliContext } from '../cli-shared.ts';
import {
  applyStrongLock,
  inspectLock,
  probeLockCapability,
  removeStrongLock,
  type CommandRunner,
  type TheoremPlatform,
} from './os-lock.ts';
import { toInstanceRelativePosixPath } from './paths.ts';
import { PromptAborted, type TheoremPromptPort } from './prompts.ts';

export interface TransactionContext {
  root: string;
  directory: string;
  run: CommandRunner;
  interactiveRun: CommandRunner;
  platform: TheoremPlatform;
  io: CliContext['io'];
  prompt: TheoremPromptPort;
  modeOf?: (file: string) => number | null;
  isTty?: () => boolean;
  /** Diagnostic printer (tests inject a no-op); defaults to console.log. */
  out?: (text: string) => void;
  /** Error printer (tests inject a no-op); defaults to console.error. */
  err?: (text: string) => void;
}

export interface TransactionPlan {
  targetFile: string;
  yaml: string;
  deleteInstead: boolean;
}

export type CollectDraftFn = (plan: TransactionPlan) => Promise<string[]>;

export interface TransactionArgs {
  plan: TransactionPlan;
  collectDraft: CollectDraftFn;
  summary: string;
}

export function validateDraft(context: TransactionContext, plan: TransactionPlan): string[] {
  const targetAbs = join(context.root, plan.targetFile);
  const sources = discoverTheoremFiles(context.directory, context.io)
    .filter((file) => file !== targetAbs)
    .map((file) => ({
      filePath: toInstanceRelativePosixPath(context.root, file),
      content: context.io.readText(file),
    }));
  sources.push({ filePath: plan.targetFile, content: plan.yaml });
  return validateTheoremSet(sources).issues.map((issue) => issue.filePath + ': ' + issue.message);
}

export function waitForFinal(actor: {
  getSnapshot(): { status: string; value: unknown };
  subscribe(listener: (snapshot: { status: string; value: unknown }) => void): {
    unsubscribe(): void;
  };
}): Promise<string> {
  const read = (snapshot: { status: string; value: unknown }): string =>
    typeof snapshot.value === 'string' ? snapshot.value : '';
  const current = actor.getSnapshot();
  if (current.status !== 'active') return Promise.resolve(read(current));
  return new Promise((resolve) => {
    const subscription = actor.subscribe((snapshot) => {
      if (snapshot.status === 'active') return;
      subscription.unsubscribe();
      resolve(read(snapshot));
    });
  });
}

export const OS_LOCK_NOTICE = [
  '[操作系统不可变锁说明]',
  '- 锁定仅对 .yaml 文件施加原生 OS 不可变/ACL 保护（目录本身保持未锁）。',
  '- 不涉及定理变动的常规 git pull / git checkout 可正常执行。',
  '- 若远端提交修改了已锁定定理或需删除含锁文件的 worktree，Git 可能报 EPERM；请先运行 llman-sdd theorem unlock --for-git，完成 Git 操作后再运行 llman-sdd theorem lock。',
  '- 零工具绑定：无需依赖 llman-sdd，随时可用下方打印的原生命令手动解锁。',
  '- 安全边界：OS 锁仅阻挡非特权写入；若 Agent 以 root/管理员身份运行或拥有免密 sudo，请配合最小权限运行及 Git hook / CI 门禁。',
].join('\n');

export function renderDiff(plan: TransactionPlan, original: string): string {
  const diff = renderTheoremUnifiedDiff({
    filePath: plan.targetFile,
    before: original,
    after: plan.yaml,
  });
  return diff === '' ? '（无文本变更）' : diff;
}

export function renderDeleteNotice(filePath: string): string {
  return ['--- a/' + filePath, '+++ /dev/null', '@@ delete this theorem @@', '-' + filePath].join(
    '\n',
  );
}

export async function runWriteTransaction(
  context: TransactionContext,
  args: TransactionArgs,
): Promise<boolean> {
  const { theoremTransactionMachine } = await import('@llman-sdd/core');
  const plan = args.plan;
  const out = context.out ?? console.log;
  const err = context.err ?? console.error;
  const resolveTarget = (): string | null =>
    plan.targetFile === '' ? null : join(context.root, plan.targetFile);
  let existedBeforeWrite = false;
  let original = '';

  const actors = {
    checkTty: async () =>
      context.isTty === undefined
        ? process.stdin.isTTY === true && process.stdout.isTTY === true
        : context.isTty(),
    probeLockCapability: async () =>
      probeLockCapability(context.platform, context.run, context.directory).supported,
    collectDraft: async () => {
      try {
        return await args.collectDraft(plan);
      } catch (error) {
        if (error instanceof PromptAborted) return ['aborted by human'];
        throw error;
      }
    },
    confirmDiff: async () => {
      const target = resolveTarget();
      existedBeforeWrite =
        target !== null && context.io.exists(target) && !context.io.isDirectory(target);
      original =
        !plan.deleteInstead && existedBeforeWrite && target !== null
          ? context.io.readText(target)
          : '';
      out('');
      out(plan.deleteInstead ? renderDeleteNotice(plan.targetFile) : renderDiff(plan, original));
      out('');
      out(OS_LOCK_NOTICE);
      out('');
      out('目标文件：' + plan.targetFile);
      out('执行操作：' + (plan.deleteInstead ? '删除此定理文件' : args.summary));
      out('');
      try {
        return await context.prompt.confirm('确认应用此变更？');
      } catch (error) {
        if (error instanceof PromptAborted) return false;
        throw error;
      }
    },
    unlockAndWrite: async () => {
      const target = resolveTarget();
      if (target === null) {
        err('unlock failed: missing target file path');
        return false;
      }
      if (existedBeforeWrite) {
        const unlock = removeStrongLock([target], {
          platform: context.platform,
          run: context.interactiveRun,
        });
        if (!unlock.ok) {
          err('unlock failed: ' + unlock.detail);
          return false;
        }
      }
      if (plan.deleteInstead) {
        context.io.remove(target);
        return true;
      }
      context.io.writeText(target, plan.yaml);
      return true;
    },
    rollbackAndRelock: async () => {
      const target = resolveTarget();
      if (target !== null && context.io.exists(target) && !context.io.isDirectory(target)) {
        applyStrongLock([target], { platform: context.platform, run: context.interactiveRun });
      }
      return true;
    },
    relockAndInspect: async () => {
      if (plan.deleteInstead) return true;
      const target = resolveTarget();
      if (target === null) return false;
      const locked = applyStrongLock([target], {
        platform: context.platform,
        run: context.interactiveRun,
      });
      if (!locked.ok) return false;
      return (
        inspectLock(target, {
          platform: context.platform,
          run: context.run,
          ...(context.modeOf === undefined ? {} : { modeOf: context.modeOf }),
        }) === 'strong'
      );
    },
  };

  const machine = theoremTransactionMachine.provide({
    actors: {
      checkTty: createAsyncLogic({ run: actors.checkTty }),
      probeLockCapability: createAsyncLogic({ run: actors.probeLockCapability }),
      collectDraft: createAsyncLogic({ run: actors.collectDraft }),
      confirmDiff: createAsyncLogic({ run: actors.confirmDiff }),
      unlockAndWrite: createAsyncLogic({ run: actors.unlockAndWrite }),
      rollbackAndRelock: createAsyncLogic({ run: actors.rollbackAndRelock }),
      relockAndInspect: createAsyncLogic({ run: actors.relockAndInspect }),
    },
  });
  const actor = createActor(machine);
  actor.start();
  let finalState = '';
  try {
    finalState = await waitForFinal(actor);
  } finally {
    actor.stop();
  }
  if (finalState === '[结束:已安全重锁]') return true;
  if (finalState === '[结束:取消或待人工恢复]') return false;
  throw new Error('transaction ended in an unexpected state: ' + (finalState || '<unknown>'));
}

export async function editInTempCopy(
  context: TransactionContext,
  filePath: string,
  currentYaml: string,
  validate: (yaml: string) => string[],
): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), 'llman-theorem-'));
  const copy = join(dir, basename(filePath));
  try {
    context.io.writeText(copy, currentYaml);
    for (;;) {
      openEditor(copy);
      const candidate = context.io.readText(copy);
      const issues = validate(candidate);
      if (issues.length === 0) return candidate;
      const err = context.err ?? console.error;
      err('编辑后的副本未通过校验：');
      for (const issue of issues) err('  - ' + issue);
      err('原文件仍处于锁定状态且未被改动。');
      let next: string;
      try {
        next = await context.prompt.select(
          '下一步如何处理？',
          [
            { name: '继续编辑临时副本', value: 'edit' },
            { name: '放弃修改（原文件保持不变）', value: 'abandon' },
          ],
          { default: 'edit' },
        );
      } catch (error) {
        if (error instanceof PromptAborted) return null;
        throw error;
      }
      if (next === 'abandon') return null;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Resolve the editor binary the way every POSIX tool does. */
export function resolveEditor(): string {
  const configured = process.env.EDITOR ?? process.env.VISUAL ?? '';
  return configured.trim() === '' ? 'vi' : configured.trim();
}

function openEditor(file: string): void {
  const result = spawnSync(resolveEditor(), [file], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error('editor exited with code ' + String(result.status ?? 1));
  }
}

export type { TheoremPlatform, TheoremTransactionSpecState };
