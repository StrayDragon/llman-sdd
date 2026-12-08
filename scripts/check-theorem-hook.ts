/**
 * Block staged theorem deletions, then run the locked theorem check when theorem files are staged.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

function isManagedTheoremsAgentsDoc(file: string): boolean {
  const norm = file.replaceAll('\\', '/');
  return norm === 'llmanspec/theorems/AGENTS.md' || norm.endsWith('/llmanspec/theorems/AGENTS.md');
}

function staged(filter: string): string[] {
  const result = spawnSync(
    'git',
    [
      'diff',
      '--cached',
      '--no-renames',
      '--name-only',
      '--diff-filter=' + filter,
      '--',
      'llmanspec/theorems/',
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) return [];
  return result.stdout
    .split('\n')
    .filter((file) => file !== '' && !isManagedTheoremsAgentsDoc(file));
}

function main(): void {
  const deleted = staged('D');
  if (deleted.length > 0) {
    console.error('theorem guard: deleting theorem files requires human review');
    for (const file of deleted) console.error(file);
    process.exit(1);
  }
  const changed = staged('ACMR');
  if (changed.length === 0) return;
  const cli = join(import.meta.dirname, '..', 'apps', 'cli', 'src', 'main.ts');
  const result = spawnSync(
    process.execPath,
    [cli, 'theorem', 'check', '--strict', '--require-locked', '--quiet'],
    { stdio: 'inherit' },
  );
  if (result.error) {
    console.error('theorem guard: failed to run theorem check: ' + result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (import.meta.main) main();
