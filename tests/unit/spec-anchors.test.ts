import { expect, test } from 'bun:test';

import { capabilityForAnchor } from '../../apps/cli/src/commands/specAnchors.ts';

test('capabilityForAnchor prefers the longest matching capability prefix', () => {
  const caps = ['sub', 'sub/bad', 'alpha'];
  expect(capabilityForAnchor('sub/bad/transitions/r30', caps)).toBe('sub/bad');
  expect(capabilityForAnchor('sub/transitions/r30', caps)).toBe('sub');
  expect(capabilityForAnchor('alpha/rule/x', caps)).toBe('alpha');
  expect(capabilityForAnchor('alpha', caps)).toBe('alpha');
  expect(capabilityForAnchor('unknown/x', caps)).toBeNull();
});
