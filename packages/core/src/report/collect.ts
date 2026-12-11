import { type ChangeSummary, statusFor } from '../change/collect.ts';
/**
 * Change list rendering (peripheral-commands capability, r20): presentation
 * only — domain scan/stage derivation lives in change/collect.ts; this module
 * renders what it produces. Pure — no IO.
 */
import { renderMachine } from '../render/machine.ts';

const STAGE_HUMAN: Readonly<Record<string, string>> = {
  draft: '草拟',
  designed: '已设计',
  planned: '已规划',
  full: '完整',
};

export function stageHuman(stage: string): string {
  return STAGE_HUMAN[stage] ?? stage;
}

export function statusHuman(c: ChangeSummary): string {
  const s = statusFor(c.totalTasks, c.completedTasks);
  if (s === 'no-tasks') return '无任务';
  if (s === 'complete') return '已完成';
  return `${c.completedTasks}/${c.totalTasks} 任务`;
}

export function relativeTime(from: Date, now: Date): string {
  const ms = now.getTime() - from.getTime();
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

export function displayWidth(s: string): number {
  let width = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0x303e) ||
      (cp >= 0x3040 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x3fffd);
    width += wide ? 2 : 1;
  }
  return width;
}

export function pad(s: string, width: number): string {
  const w = displayWidth(s);
  return w >= width ? s : s + ' '.repeat(width - w);
}

export function renderChangesList(changes: readonly ChangeSummary[], now: Date): string[] {
  const lines = ['活跃变更 (changes)：'];
  if (changes.length === 0) return lines;
  const nameWidth = Math.max(...changes.map((c) => displayWidth(c.name)));
  for (const c of changes) {
    lines.push(
      `  ${pad(c.name, nameWidth)}  ${pad(stageHuman(c.stage), 8)}  ${pad(statusHuman(c), 12)}  ${relativeTime(
        c.lastModified,
        now,
      )}${statusFor(c.totalTasks, c.completedTasks) === 'no-tasks' ? `（闲置 ${c.idleDays} 天）` : ''}`,
    );
  }
  return lines;
}

export function renderChangesJson(
  changes: readonly ChangeSummary[],
  mode: 'json' | 'compact-json' | 'toon' = 'json',
): string {
  return renderMachine(
    {
      changes: changes.map((c) => ({
        name: c.name,
        path: c.path,
        stage: c.stage,
        completedTasks: c.completedTasks,
        totalTasks: c.totalTasks,
        lastModified: c.lastModified.toISOString(),
        idleDays: c.idleDays,
        status: statusFor(c.totalTasks, c.completedTasks),
      })),
    },
    mode,
  );
}
