/**
 * Build Studio Web (`apps/studio/dist`) when missing or stale and sync into `apps/cli/studio-dist/`
 * for `@llman-sdd/cli` npm packaging (`files: ["src", "studio-dist"]`).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cliRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(cliRoot, '..', '..');
const studioDist = join(repoRoot, 'apps', 'studio', 'dist');
const cliStudioDist = join(cliRoot, 'studio-dist');

const build = spawnSync(
  'bun',
  ['--filter', '@llman-sdd/studio', 'build', '--log-level', 'silent'],
  {
    cwd: repoRoot,
    stdio: 'inherit',
  },
);
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

if (!existsSync(join(studioDist, 'index.html'))) {
  console.error(`Error: Studio build output missing at ${studioDist}`);
  process.exit(1);
}

rmSync(cliStudioDist, { recursive: true, force: true });
cpSync(studioDist, cliStudioDist, { recursive: true });

if (!existsSync(join(cliStudioDist, 'index.html'))) {
  console.error(`Error: Failed to sync Studio static assets into ${cliStudioDist}`);
  process.exit(1);
}

console.log(`synced studio-dist -> ${cliStudioDist}`);
