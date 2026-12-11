#!/usr/bin/env bun
/**
 * Gate aggregator: `--check` runs the three static gates, no flag runs the full
 * qa set. Default tier uses quiet scripts and prints one `[check]`/`[pass]` line
 * per step; QA_VERBOSE expands to full output. The first failing step's exit code
 * is preserved and its output is inherited, never filtered.
 */
import { spawnSync } from 'node:child_process';

import { isVerbose } from './qa-verbose.ts';

type Tag = 'check' | 'pass';

export interface Step {
  name: string;
  tag: Tag;
  quiet: string;
  full: string;
}

export type SpawnResult = { status: number | null };
export type SpawnFn = (args: readonly string[]) => SpawnResult;

export const STEPS: readonly Step[] = [
  { name: 'typecheck', tag: 'check', quiet: 'typecheck', full: 'typecheck' },
  { name: 'lint', tag: 'check', quiet: 'lint', full: 'lint:full' },
  { name: 'format', tag: 'check', quiet: 'format:check', full: 'format:check' },
  { name: 'check:hygiene', tag: 'pass', quiet: 'check:hygiene', full: 'check:hygiene' },
  { name: 'test', tag: 'pass', quiet: 'test', full: 'test:full' },
  {
    name: 'check:skills-template-render',
    tag: 'pass',
    quiet: 'check:skills-template-render',
    full: 'check:skills-template-render',
  },
  { name: 'pending-gate', tag: 'pass', quiet: 'pending-gate', full: 'pending-gate' },
  {
    name: 'check:dangling-bdd',
    tag: 'pass',
    quiet: 'check:dangling-bdd',
    full: 'check:dangling-bdd',
  },
  { name: 'check:schema', tag: 'pass', quiet: 'check:schema', full: 'check:schema' },
  {
    name: 'check:guidance-terms',
    tag: 'pass',
    quiet: 'check:guidance-terms',
    full: 'check:guidance-terms',
  },
  {
    name: 'check:builtin-glossary',
    tag: 'pass',
    quiet: 'check:builtin-glossary',
    full: 'check:builtin-glossary',
  },
  { name: 'check:comments', tag: 'pass', quiet: 'check:comments', full: 'check:comments:full' },
  { name: 'check:theorems', tag: 'pass', quiet: 'check:theorems', full: 'check:theorems' },
  {
    name: 'qa-studio-e2e',
    tag: 'pass',
    quiet: 'qa-studio-e2e',
    full: 'qa-studio-e2e:full',
  },
];

export function runSteps(
  steps: readonly Step[],
  verbose: boolean,
  spawn: SpawnFn = (args) => spawnSync('bun', args, { stdio: 'inherit', env: process.env }),
  log: (line: string) => void = console.log,
): number {
  for (const step of steps) {
    const script = verbose ? step.full : step.quiet;
    const args = ['run', ...(verbose ? [] : ['--silent']), script];
    const result = spawn(args);
    if (result.status !== 0) return result.status ?? 1;
    log(`[${step.tag}] ${step.name}`);
  }
  return 0;
}

if (import.meta.main) {
  const verbose = isVerbose();
  const checkOnly = process.argv.includes('--check');
  const steps = checkOnly ? STEPS.filter((step) => step.tag === 'check') : STEPS;
  process.exit(runSteps(steps, verbose));
}
