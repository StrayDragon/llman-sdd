import { describe, expect, test } from 'bun:test';

import { hookSetupSkipReason, shouldSkipHookSetup } from '../../scripts/setup-hooks.ts';

describe('setup-hooks skip decisions', () => {
  test('CI truthy skips', () => {
    expect(hookSetupSkipReason({ CI: 'true' }, true, undefined)).toBe('ci');
    expect(hookSetupSkipReason({ CI: '1' }, true, '')).toBe('ci');
  });

  test('CI 0/false and empty do not skip', () => {
    expect(hookSetupSkipReason({ CI: '0' }, true, undefined)).toBeNull();
    expect(hookSetupSkipReason({ CI: 'false' }, true, undefined)).toBeNull();
    expect(hookSetupSkipReason({ CI: '' }, true, undefined)).toBeNull();
  });

  test('LEFTHOOK=0 or false skips', () => {
    expect(hookSetupSkipReason({ LEFTHOOK: '0' }, true, undefined)).toBe('lefthook');
    expect(hookSetupSkipReason({ LEFTHOOK: 'false' }, true, undefined)).toBe('lefthook');
    expect(hookSetupSkipReason({ LEFTHOOK: '1' }, true, undefined)).toBeNull();
  });

  test('missing .git skips', () => {
    expect(hookSetupSkipReason({}, false, undefined)).toBe('no-git');
  });

  test('non-empty core.hooksPath skips', () => {
    expect(hookSetupSkipReason({}, true, '.husky/_')).toBe('hooks-path');
    expect(hookSetupSkipReason({}, true, '  ')).toBeNull();
    expect(hookSetupSkipReason({}, true, '')).toBeNull();
  });

  test('shouldSkipHookSetup mirrors the reason', () => {
    expect(shouldSkipHookSetup({ CI: 'true' }, true, undefined)).toBe(true);
    expect(shouldSkipHookSetup({}, true, undefined)).toBe(false);
  });
});
