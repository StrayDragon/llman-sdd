import { spawnSync } from 'node:child_process';

import type { CommandResult, CommandRunner } from './os-lock.ts';

export interface RunnerOptions {
  cwd?: string;
  timeoutMs?: number;
  interactive?: boolean;
  spawn?: typeof spawnSync;
}

export const INTERACTIVE_TIMEOUT_MS = 10 * 60 * 1000;

export function makeCommandRunner(options: RunnerOptions = {}): CommandRunner {
  const spawn = options.spawn ?? spawnSync;
  return (command, args): CommandResult => {
    if (options.interactive === true) {
      const result = spawn(command, [...args], {
        cwd: options.cwd,
        encoding: 'utf8',
        timeout: options.timeoutMs ?? INTERACTIVE_TIMEOUT_MS,
        stdio: 'inherit',
      });
      return {
        status: result.status ?? 1,
        stdout: typeof result.stdout === 'string' ? result.stdout : '',
        stderr: typeof result.stderr === 'string' ? result.stderr : '',
      };
    }
    const result = spawn(command, [...args], {
      cwd: options.cwd,
      encoding: 'utf8',
      timeout: options.timeoutMs ?? 30_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return {
      status: result.status ?? 1,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  };
}

export function currentPlatform(): 'linux' | 'darwin' | 'win32' {
  const platform = process.platform;
  if (platform === 'darwin' || platform === 'win32') return platform;
  return 'linux';
}
