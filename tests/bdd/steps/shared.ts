import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { initGitRepo } from '../../helpers/spawn.ts';

export { CLI, REPO_ROOT, runCli } from '../../helpers/spawn.ts';

export interface CliResult {
  exitCode: number;
  stdout: string;
  /** Populated by steps that need to assert on error output. */
  stderr?: string;
}

export interface TempRepo {
  root: string;
  run: (cmd: string, args: string[]) => { code: number; stdout: string; stderr: string };
}

/** 已提交 `sample` spec 的临时 git 仓库(`branch` 缺省 main)。 */
export function makeTempRepo(opts: { branch?: string; prefix?: string } = {}): TempRepo {
  const root = mkdtempSync(join(tmpdir(), opts.prefix ?? 'llman-sdd-bdd-'));
  const run: TempRepo['run'] = (cmd, args) => {
    const { LLMAN_SDD_HARNESS_ACTIVE: _guard, ...env } = process.env;
    const proc = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', env });
    return { code: proc.status ?? 1, stdout: proc.stdout ?? '', stderr: proc.stderr ?? '' };
  };
  initGitRepo(root, opts.branch);
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  writeFileSync(
    join(root, 'llmanspec', 'specs', 'sample.feature'),
    '# language: zh-CN\n# capability: sample\n# purpose: p\n# scope: llmanspec/\n\n功能: sample\n\n  @req:r1\n  规则: 示例规则\n    系统 MUST x\n',
  );
  run('git', ['add', '-A']);
  run('git', ['commit', '-qm', 'init']);
  return { root, run };
}

/** Record-style fixture field read (fixtures stored as plain records). */
export function field(fixture: unknown, key: string): unknown {
  if (fixture !== null && typeof fixture === 'object') {
    return (fixture as Record<string, unknown>)[key];
  }
  return undefined;
}

/** 子根实例在临时仓库内的相对路径(多根场景:根实例 + 一个子包实例)。 */
export const SUB = 'packages/tui';

export const subRootOf = (repo: TempRepo): string => join(repo.root, SUB);

/**
 * 在临时仓库内建立子根实例:`llmanspec/config.yaml`(可选 check_command)、
 * `tuicap` capability(`@req:r5` 子规则)与 `tests/` 目录。
 */
export function seedSubRoot(repo: TempRepo, checkCommand?: string): void {
  mkdirSync(join(subRootOf(repo), 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(
    join(subRootOf(repo), 'llmanspec', 'config.yaml'),
    checkCommand === undefined
      ? 'schema: spec-driven\n'
      : `schema: spec-driven\nspecs:\n  check_command: "${checkCommand}"\n`,
  );
  writeFileSync(
    join(subRootOf(repo), 'llmanspec', 'specs', 'tuicap.feature'),
    '# language: zh-CN\n# capability: tuicap\n# purpose: p\n# scope: tests/\n\n功能: tuicap\n\n  @req:r5\n  规则: 子规则\n    系统 MUST y\n',
  );
  mkdirSync(join(subRootOf(repo), 'tests'), { recursive: true });
}

/** 覆写临时仓库根实例的 config.yaml,钉住根侧 check_command。 */
export function seedRootCheck(repo: TempRepo, checkCommand: string): void {
  writeFileSync(
    join(repo.root, 'llmanspec', 'config.yaml'),
    `schema: spec-driven\nspecs:\n  check_command: "${checkCommand}"\n`,
  );
}

/**
 * 在临时仓库创建 llmanspec/changes/<id>/ 草稿(proposal.md + 可选附加文件);
 * 给定 commit 消息则 `git add -A` 后以仓库级身份提交。proposal 缺省为最小
 * `## Why` 草案(含 r99 title 门所需的非空 title)。
 */
export function seedChange(
  repo: TempRepo,
  id: string,
  opts: { proposal?: string; files?: Record<string, string>; commit?: string } = {},
): void {
  const dir = join(repo.root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'proposal.md'),
    opts.proposal ?? '---\ndepends_on: []\ntitle: 示例变更\n---\n\n## Why\nx\n',
  );
  for (const [name, content] of Object.entries(opts.files ?? {})) {
    writeFileSync(join(dir, name), content);
  }
  if (opts.commit !== undefined) {
    repo.run('git', ['add', '-A']);
    repo.run('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', opts.commit]);
  }
}

let sevenZipAvailable: boolean | undefined;

/**
 * Freeze/thaw capability comes from the bundled 7z-wasm dependency; a missing one
 * is a broken environment, so scenarios fail fast instead of skipping silently.
 */
export function assertBundledSevenZip(scene: string): void {
  sevenZipAvailable ??= (() => {
    try {
      import.meta.resolve('7z-wasm');
      return true;
    } catch {
      return false;
    }
  })();
  if (!sevenZipAvailable) {
    throw new Error(`[7z 环境守卫] bundled 7z-wasm 依赖不可用——${scene} 无法执行,请先 bun install`);
  }
}
