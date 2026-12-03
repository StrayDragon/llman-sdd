// Repo-local capability DDD naming gate (monorepo-architecture @req:r204).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { collectRepoCapabilityIds, validateCapabilityIds } from '../helpers/capabilityNaming.ts';

const SPECS_DIR = join(import.meta.dirname, '..', '..', 'llmanspec', 'specs');

describe('repo capability DDD naming gate (r204)', () => {
  test('every live capability id uses <domain>-<subject> with a registered prefix', () => {
    const ids = collectRepoCapabilityIds(SPECS_DIR);
    expect(ids.length).toBeGreaterThan(0);
    expect(validateCapabilityIds(ids)).toEqual([]);
  });

  test('single-word names, unregistered prefixes and catch-all subjects are rejected', () => {
    const violations = validateCapabilityIds(['validation', 'foo-bar', 'spec-utils']);
    expect(violations.map((violation) => violation.id)).toEqual([
      'validation',
      'foo-bar',
      'spec-utils',
    ]);
    for (const violation of violations) {
      expect(violation.reason.length).toBeGreaterThan(0);
    }
  });
});
