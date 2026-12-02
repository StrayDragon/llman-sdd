import { expect, test } from 'bun:test';

import { isVerbose } from '../../scripts/qa-verbose.ts';
import { STEPS, runSteps } from '../../scripts/qa.ts';

function withEnv(value: string | undefined, fn: () => void): void {
  const previous = process.env.QA_VERBOSE;
  if (value === undefined) delete process.env.QA_VERBOSE;
  else process.env.QA_VERBOSE = value;
  try {
    fn();
  } finally {
    if (previous === undefined) delete process.env.QA_VERBOSE;
    else process.env.QA_VERBOSE = previous;
  }
}

test('isVerbose treats empty and "0" as quiet', () => {
  withEnv(undefined, () => expect(isVerbose()).toBe(false));
  withEnv('', () => expect(isVerbose()).toBe(false));
  withEnv('0', () => expect(isVerbose()).toBe(false));
});

test('isVerbose expands on any other non-empty value', () => {
  withEnv('1', () => expect(isVerbose()).toBe(true));
  withEnv('2', () => expect(isVerbose()).toBe(true));
});

test('the step table covers the check trio and the qa gates', () => {
  const names = STEPS.map((step) => step.name);
  expect(names.slice(0, 3)).toEqual(['typecheck', 'lint', 'format']);
  expect(names).toContain('test');
  expect(names).toContain('qa-studio-e2e');
  expect(STEPS.filter((step) => step.tag === 'check')).toHaveLength(3);
});

test('runSteps returns the first failing exit code', () => {
  const calls: string[][] = [];
  const status = runSteps(
    [
      { name: 'one', tag: 'check', quiet: 'one', full: 'one:full' },
      { name: 'two', tag: 'pass', quiet: 'two', full: 'two:full' },
      { name: 'three', tag: 'pass', quiet: 'three', full: 'three:full' },
    ],
    false,
    (args) => {
      calls.push([...args]);
      return { status: args.includes('two') ? 7 : 0 };
    },
    () => {},
  );
  expect(status).toBe(7);
  expect(calls).toEqual([
    ['run', '--silent', 'one'],
    ['run', '--silent', 'two'],
  ]);
});
