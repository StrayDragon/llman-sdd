// Node-side CommandRunner: the only place the CLI shells out for OS locks.
// Dual-runtime safe (node:child_process only), no shell interpolation: argv is
// passed as an array and sudo is never implicit.
//
// Two execution modes exist because the two kinds of call have opposite needs:
// - read-only probes capture stdout/stderr and keep a short wall-clock budget;
// - privilege escalation MUST hand the terminal to sudo, otherwise the password
//   prompt has nowhere to appear and the command fails with "no tty present".
import { spawnSync } from 'node:child_process';

import type { CommandResult, CommandRunner } from './os-lock.ts';

export interface RunnerOptions {
  // Working directory for the child process.
  cwd?: string;
  // Maximum wall-clock budget per read-only command.
  timeoutMs?: number;
  // Route the child through the real terminal (sudo password entry). Disables
  // both output capture and the timeout: a human typing a password must never
  // be killed by a timer, and sudo needs the tty it was given.
  interactive?: boolean;
  // Spawn seam for tests: production uses node:child_process.spawnSync.
  spawn?: typeof spawnSync;
}

// A long but finite ceiling for interactive commands so a hung sudo cannot block
// the CLI forever; it is far longer than any plausible password entry.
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

// Read the current OS platform without importing node:process at module scope.
export function currentPlatform(): 'linux' | 'darwin' | 'win32' {
  const platform = process.platform;
  if (platform === 'darwin' || platform === 'win32') return platform;
  return 'linux';
}
