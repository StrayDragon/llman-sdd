#!/usr/bin/env bun
/**
 * 本仓 BDD 死胶水门：已注册 step pattern 对当前 specs + tests/bdd/features
 * 展开后的步骤文本无一命中则失败。pattern 编译与 runner 共用 compilePattern。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { collectFeatureStepTexts, compilePattern } from '../tests/bdd/runner.ts';

const root = join(import.meta.dirname, '..');
const STEPS_DIR = join(root, 'tests', 'bdd', 'steps');
const FEATURE_DIRS = [join(root, 'llmanspec', 'specs'), join(root, 'tests', 'bdd', 'features')];

const STEP_RE = /bdd\.(given|when|thenStep)\(\s*(['"])([^'"]*)\2/gu;

interface RegisteredPattern {
  file: string;
  line: number;
  kind: string;
  pattern: string;
  regex: RegExp;
}

function collectFiles(dir: string, suffix: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) results.push(...collectFiles(full, suffix));
    else if (entry.endsWith(suffix)) results.push(full);
  }
  return results.toSorted();
}

function extractPatterns(file: string): RegisteredPattern[] {
  const src = readFileSync(file, 'utf8');
  const out: RegisteredPattern[] = [];
  for (const match of src.matchAll(STEP_RE)) {
    const kind = match[1] as string;
    const pattern = match[3] as string;
    const index = match.index ?? 0;
    const line = src.slice(0, index).split('\n').length;
    out.push({
      file: relative(root, file),
      line,
      kind,
      pattern,
      regex: compilePattern(pattern).regex,
    });
  }
  return out;
}

function main(): void {
  const patterns = collectFiles(STEPS_DIR, '.ts').flatMap(extractPatterns);
  const texts = FEATURE_DIRS.flatMap((dir) =>
    collectFiles(dir, '.feature').flatMap(collectFeatureStepTexts),
  );
  const dangling = patterns.filter((p) => !texts.some((text) => p.regex.test(text)));
  if (dangling.length === 0) {
    console.log(`check-dangling-bdd: ${patterns.length} pattern(s), 0 unused`);
    return;
  }
  console.error(`check-dangling-bdd FAILED: ${dangling.length} unused step pattern(s)`);
  for (const item of dangling) {
    console.error(`  ${item.file}:${item.line} [${item.kind}] ${item.pattern}`);
  }
  process.exit(1);
}

main();
