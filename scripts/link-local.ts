#!/usr/bin/env bun
/**
 * Local CLI registration: `bun link` plus source symlinks in ~/.bun/bin and
 * ~/.local/bin. POSIX only; Windows is reported as unsupported.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

if (process.platform === 'win32') {
  console.error('link-local: POSIX only; Windows is not supported');
  process.exit(1);
}

const root = join(import.meta.dirname, '..');
const src = join(root, 'apps', 'cli', 'src', 'main.ts');
const home = homedir();

function commandExists(command: string): boolean {
  return spawnSync('sh', ['-c', `command -v ${command} >/dev/null 2>&1`]).status === 0;
}

function runWithTimeout(
  command: string,
  args: string[],
  env: Record<string, string | undefined> = process.env,
): void {
  if (commandExists('timeout')) {
    spawnSync('timeout', ['12', command, ...args], { stdio: 'ignore', env });
  } else {
    spawnSync(command, args, { stdio: 'ignore', env });
  }
}

for (const manager of ['npm', 'pnpm']) {
  if (commandExists(manager)) {
    runWithTimeout(manager, ['uninstall', '-g', '@llman-sdd/cli', 'llman-sdd'], {
      ...process.env,
      npm_config_fund: 'false',
      npm_config_audit: 'false',
    });
  }
}

if (commandExists('bun')) {
  runWithTimeout('bun', ['remove', '-g', '@llman-sdd/cli']);
  runWithTimeout('bun', ['remove', '-g', 'llman-sdd']);
}

spawnSync('bun', ['link'], { stdio: 'inherit' });

function pathExists(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

function dropShadow(file: string): void {
  if (!pathExists(file)) return;
  let resolved: string | null = null;
  try {
    resolved = realpathSync(file);
  } catch {
    resolved = null;
  }
  if (resolved === src) return;
  if (
    resolved !== null &&
    (resolved.includes('@llman-sdd/cli') ||
      resolved.includes('/node_modules/llman-sdd/') ||
      resolved.includes('/node_modules/llman-sdd'))
  ) {
    rmSync(file, { force: true });
    const prefix = dirname(dirname(file));
    rmSync(join(prefix, 'lib', 'node_modules', '@llman-sdd'), { recursive: true, force: true });
    rmSync(join(prefix, 'lib', 'node_modules', 'llman-sdd'), { recursive: true, force: true });
  }
}

for (const dir of (process.env.PATH ?? '').split(':')) {
  if (dir === '') continue;
  dropShadow(join(dir, 'llman-sdd'));
  dropShadow(join(dir, 'llmanspec'));
}

const uid = process.getuid?.();
if (uid !== undefined) {
  const base = `/run/user/${uid}/fnm_multishells`;
  if (existsSync(base)) {
    for (const entry of readdirSync(base)) {
      dropShadow(join(base, entry, 'bin', 'llman-sdd'));
      dropShadow(join(base, entry, 'bin', 'llmanspec'));
    }
  }
}

for (const dir of [join(home, '.bun', 'bin'), join(home, '.local', 'bin')]) {
  mkdirSync(dir, { recursive: true });
  for (const name of ['llman-sdd', 'llmanspec']) {
    const target = join(dir, name);
    rmSync(target, { force: true });
    symlinkSync(src, target);
  }
}

console.log(`linked: ${join(home, '.bun', 'bin', 'llman-sdd')} -> ${src}`);
