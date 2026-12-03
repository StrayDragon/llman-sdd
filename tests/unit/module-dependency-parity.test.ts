import { expect, test } from 'bun:test';
// declared allowlist. Cycles found in the 2026-09 architecture review stay
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const SRC_DIR = join(REPO_ROOT, 'packages', 'core', 'src');

/** Declared allowed module edges — SSOT for r72. Shrink on decoupling. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  archive: ['change', 'util'],
  change: ['git', 'util'],
  config: ['templates', 'root'],
  context: ['util'],
  init: ['change', 'config', 'context', 'root', 'templates', 'util'],
  project: ['util'],
  report: ['archive', 'change', 'git', 'render', 'root', 'spec', 'util', 'validation'],
  review: ['report', 'spec', 'validation'],
  self: [],
  studio: ['spec', 'theorems', 'util', 'validation'],
  theorems: [],
  util: [],
  validation: ['change', 'git', 'spec', 'util'],
  templates: ['config', 'root'],
  git: [],
  spec: ['root', 'util'],
  render: [],
  root: [],
};

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

function moduleOf(rel: string): string {
  const first = rel.split('/')[0] ?? rel;
  return first.endsWith('.ts') ? 'root' : first;
}

test('core cross-module imports match the declared allowlist (r72)', () => {
  const violations: string[] = [];
  const actual = new Set<string>();

  for (const file of collectTsFiles(SRC_DIR)) {
    const rel = file.slice(SRC_DIR.length + 1);
    if (rel === 'index.ts') continue;
    const srcMod = moduleOf(rel);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/from '(\.\.?\/[^']+)'/gu)) {
      const spec = m[1];
      if (spec === undefined) continue;
      const target = posix.normalize(posix.join(posix.dirname(rel), spec));
      const dstMod = moduleOf(target);
      if (dstMod === srcMod) continue;
      actual.add(`${srcMod} -> ${dstMod}`);
      const allowed = ALLOWED[srcMod] ?? [];
      if (!allowed.includes(dstMod)) {
        violations.push(`[${rel}] ${srcMod} -> ${dstMod} is not in the allowlist`);
      }
    }
  }

  for (const [srcMod, dsts] of Object.entries(ALLOWED)) {
    for (const dstMod of dsts) {
      if (!actual.has(`${srcMod} -> ${dstMod}`)) {
        violations.push(
          `[ALLOWED] ${srcMod} -> ${dstMod} has no implementation — shrink the table`,
        );
      }
    }
  }

  expect(actual.size).toBeGreaterThan(0);
  expect(violations).toEqual([]);
});
