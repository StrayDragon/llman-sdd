// Golden drift gate: re-render skills with this repo's own renderer (runInit) and
// diff against the committed self-snapshot baseline under
// tests/golden/baseline/ (version-normalized — the local package version may
// move without touching template contracts). Also gates the repo's own
// committed .agents/skills against the zh-Hans baseline (init-generators r80).
// Exit code 1 on drift. Run: bun run check:skills-template-render
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { isVerbose } from '../../scripts/qa-verbose.ts';
import {
  BASELINE_DIR,
  CLI_VERSION,
  assertRepoConfigMatchesGolden,
  diffRepoSkills,
  diffTrees,
  formatTreeDiffs,
  normalizeTree,
  renderSkills,
} from './lib.ts';

let ok = true;
const counts: string[] = [];

// The baseline VERSION is written by generate.ts and never read by the diff;
// assert it so a stale capture cannot pass silently.
const baselineVersion = readFileSync(join(BASELINE_DIR, 'VERSION'), 'utf8').trim();
if (baselineVersion !== CLI_VERSION) {
  ok = false;
  console.error(
    `[baseline-version] VERSION is ${baselineVersion}, expected ${CLI_VERSION}; rerun: bun tests/golden/generate.ts`,
  );
}
counts.push(`baseline version: ${baselineVersion}`);

// Single built-in locale (r18): baseline/skills is the only template product tree.
const baselineTree = normalizeTree(join(BASELINE_DIR, 'skills'));
const fresh = renderSkills();
try {
  const diffs = diffTrees(baselineTree, normalizeTree(fresh.skillsDir));
  if (diffs.length > 0) {
    ok = false;
    console.error(`[render-vs-baseline/skills] drift:\n${formatTreeDiffs(diffs)}`);
  }
  counts.push(`skills: ${baselineTree.size} files`);
} finally {
  rmSync(fresh.tmpRoot, { recursive: true, force: true });
}

assertRepoConfigMatchesGolden();
const repoDiffs = diffRepoSkills();
if (repoDiffs.length > 0) {
  ok = false;
  console.error(
    `[repo-skills-vs-baseline] .agents/skills is stale:\n${formatTreeDiffs(repoDiffs)}\nrun: bun apps/cli/src/main.ts init --update`,
  );
}
counts.push('.agents/skills: fresh');

if (!ok) process.exit(1);
if (isVerbose()) {
  console.log(
    `golden check passed: fresh render matches baseline (${counts.join(', ')}, versions normalized)`,
  );
}
