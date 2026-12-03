/**
 * Install lefthook hooks on bun install unless CI, LEFTHOOK=0|false, no .git, or core.hooksPath is set.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export type HookSetupSkipReason = 'ci' | 'lefthook' | 'no-git' | 'hooks-path';

function truthy(value: string | undefined): boolean {
  return value !== undefined && value !== '' && value !== '0' && value !== 'false';
}

export function hookSetupSkipReason(
  env: NodeJS.ProcessEnv,
  hasGitDir: boolean,
  hooksPath: string | undefined,
): HookSetupSkipReason | null {
  if (truthy(env.CI)) return 'ci';
  if (env.LEFTHOOK === '0' || env.LEFTHOOK === 'false') return 'lefthook';
  if (!hasGitDir) return 'no-git';
  if (hooksPath !== undefined && hooksPath.trim() !== '') return 'hooks-path';
  return null;
}

export function shouldSkipHookSetup(
  env: NodeJS.ProcessEnv,
  hasGitDir: boolean,
  hooksPath: string | undefined,
): boolean {
  return hookSetupSkipReason(env, hasGitDir, hooksPath) !== null;
}

function readHooksPath(): string | undefined {
  const result = spawnSync('git', ['config', '--get', 'core.hooksPath'], { encoding: 'utf8' });
  if (result.status !== 0) return undefined;
  return result.stdout.trim();
}

function main(): void {
  const hooksPath = readHooksPath();
  const reason = hookSetupSkipReason(process.env, existsSync('.git'), hooksPath);
  if (reason === 'hooks-path') {
    console.error(
      'setup-hooks: core.hooksPath is set to "' +
        hooksPath +
        '"; skipping lefthook install. Run `git config --unset core.hooksPath` and `bun install` to let lefthook manage hooks.',
    );
    return;
  }
  if (reason !== null) return;
  const result = spawnSync(process.execPath, ['x', 'lefthook', 'install'], { stdio: 'inherit' });
  if (result.error) {
    console.error('setup-hooks: failed to run lefthook install: ' + result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (import.meta.main) main();
