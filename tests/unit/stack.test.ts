import { describe, expect, test } from 'bun:test';

import {
  computeSiblingSpecOverlaps,
  hintForChangeStartStacked,
  hintForRestackConflict,
  hintForStackDiamondConflict,
  hintForValidationIssue,
} from '@llman-sdd/core';

describe('computeSiblingSpecOverlaps', () => {
  test('detects overlapping specs between unrelated sibling changes', () => {
    const overlaps = computeSiblingSpecOverlaps([
      {
        id: 'alpha',
        branch: 'sdd/alpha',
        dependsOn: [],
        touchedSpecs: ['llmanspec/specs/auth.feature', 'llmanspec/specs/billing.feature'],
      },
      {
        id: 'beta',
        branch: 'sdd/beta',
        dependsOn: [],
        touchedSpecs: ['llmanspec/specs/billing.feature'],
      },
    ]);
    expect(overlaps).toEqual([
      {
        aId: 'alpha',
        aBranch: 'sdd/alpha',
        bId: 'beta',
        bBranch: 'sdd/beta',
        overlappingSpecs: ['llmanspec/specs/billing.feature'],
      },
    ]);
  });

  test('ignores pairs with direct or transitive depends_on relationships', () => {
    const overlaps = computeSiblingSpecOverlaps([
      {
        id: 'a',
        branch: 'sdd/a',
        dependsOn: [],
        touchedSpecs: ['llmanspec/specs/shared.feature'],
      },
      {
        id: 'b',
        branch: 'sdd/b',
        dependsOn: ['a'],
        touchedSpecs: ['llmanspec/specs/shared.feature'],
      },
      {
        id: 'c',
        branch: 'sdd/c',
        dependsOn: ['b'],
        touchedSpecs: ['llmanspec/specs/shared.feature'],
      },
    ]);
    expect(overlaps).toEqual([]);
  });

  test('ignores unrelated siblings whose touched specs are disjoint', () => {
    const overlaps = computeSiblingSpecOverlaps([
      {
        id: 'a',
        branch: 'sdd/a',
        dependsOn: [],
        touchedSpecs: ['llmanspec/specs/one.feature'],
      },
      {
        id: 'b',
        branch: 'sdd/b',
        dependsOn: [],
        touchedSpecs: ['llmanspec/specs/two.feature'],
      },
    ]);
    expect(overlaps).toEqual([]);
  });
});

describe('M2 stack & concurrency JIT hints', () => {
  test('formats stacked start, diamond conflict, restack conflict, and overlap validation hints', () => {
    const stacked = hintForChangeStartStacked({
      id: 'dep-b',
      parentId: 'dep-a',
      parentBranch: 'sdd/dep-a',
      harnessConfigured: true,
    });
    expect(stacked.kind).toBe('next');
    expect(stacked.text).toContain('dep-a');
    expect(stacked.text).toContain('llman-sdd validate dep-b');

    const adaptiveStacked = hintForChangeStartStacked({
      id: 'dep-b',
      parentId: 'dep-a',
      parentBranch: 'sdd/dep-a',
      harnessConfigured: false,
    });
    expect(adaptiveStacked.text).toContain('llman-sdd validate --all --strict');
    expect(adaptiveStacked.text).toContain('llman-sdd validate --anchors --strict');
    expect(adaptiveStacked.text).not.toContain('--check --strict');

    const diamond = hintForStackDiamondConflict({
      id: 'dep-c',
      parents: [
        { id: 'dep-a', branch: 'sdd/dep-a' },
        { id: 'dep-b', branch: 'sdd/dep-b' },
      ],
    });
    expect(diamond.kind).toBe('fix');
    expect(diamond.text).toContain('--no-stack');
    expect(diamond.text).toContain('--base sdd/dep-a');

    const restack = hintForRestackConflict({
      failedBranches: [{ id: 'dep-b', branch: 'sdd/dep-b', targetBase: 'main' }],
    });
    expect(restack.kind).toBe('fix');
    expect(restack.text).toContain('git rebase --abort');
    expect(restack.text).toContain('llman-sdd change restack dep-b --onto main');

    const overlap = hintForValidationIssue(
      'concurrent spec overlap with active sibling change `beta` (`sdd/beta`) on: llmanspec/specs/x.feature',
    );
    expect(overlap?.kind).toBe('fix');
    expect(overlap?.text).toContain('depends_on');
    expect(overlap?.text).toContain('llman-sdd change restack');
  });
});
