/**
 * Generate guidance units from the builtin glossary SSOT and gate drift.
 *
 * Targets:
 *   packages/core/templates/zh-Hans/units/spec-tags.md
 *   packages/core/templates/zh-Hans/units/spec-tag-index.md
 *
 * `--check` exits non-zero on drift instead of writing (qa gate); `--unit-dir`
 * points the check at another unit directory for drift tests.
 * Run: bun run gen:guidance-terms [-- --check [--unit-dir <path>]]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GUIDANCE_UNIT_TARGETS, findGuidanceUnitDrift } from '@llman-sdd/core';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_UNIT_DIR = join(REPO_ROOT, 'packages/core/templates/zh-Hans/units');

const args = process.argv.slice(2);
const check = args.includes('--check');
const unitDirIndex = args.indexOf('--unit-dir');
const unitDir = unitDirIndex === -1 ? DEFAULT_UNIT_DIR : args[unitDirIndex + 1];

if (unitDir === undefined) {
  console.error('--unit-dir requires a path');
  process.exit(2);
}

if (check) {
  const drift = findGuidanceUnitDrift(
    { exists: existsSync, readText: (path) => readFileSync(path, 'utf8') },
    unitDir,
  );
  if (drift.length > 0) {
    for (const item of drift) {
      console.error(`[drift] ${relative(REPO_ROOT, join(unitDir, item.rel))}`);
    }
    console.error('rerun: bun scripts/gen-guidance-terms.ts');
    process.exit(1);
  }
  console.log(`guidance units up to date (${GUIDANCE_UNIT_TARGETS.length} files)`);
} else {
  mkdirSync(unitDir, { recursive: true });
  for (const target of GUIDANCE_UNIT_TARGETS) {
    writeFileSync(join(unitDir, target.rel), target.render());
  }
  console.log(
    `wrote ${GUIDANCE_UNIT_TARGETS.length} guidance unit(s) to ${relative(REPO_ROOT, unitDir)}`,
  );
}
