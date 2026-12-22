import { describe, expect, test } from 'bun:test';

import {
  replayPopStateDeepLink,
  type PopStateLocation,
} from '../../../apps/studio/src/store/popstateReplay.ts';

describe('studio popstate deep-link replay (r226)', () => {
  test('captures the deep link before async workspace loading rewrites the URL', async () => {
    let location: PopStateLocation = {
      search: '?kind=machine&target=k0&nest=k0,k1,k2',
      hash: '#focus=macro-edge:ref_1',
    };
    const applied: unknown[] = [];
    await replayPopStateDeepLink(
      () => location,
      async () => {
        await Promise.resolve();
        location = { search: '', hash: '' };
        return true;
      },
      (link) => {
        applied.push(link);
      },
    );
    expect(applied).toEqual([
      {
        kind: 'machine',
        target: 'k0',
        nest: ['k0', 'k1', 'k2'],
        focus: { kind: 'macro-edge', id: 'ref_1' },
      },
    ]);
  });

  test('does not apply a deep link when the workspace route fails to load', async () => {
    let applied = false;
    await replayPopStateDeepLink(
      () => ({ search: '?kind=machine&target=k0', hash: '' }),
      async () => false,
      () => {
        applied = true;
      },
    );
    expect(applied).toBe(false);
  });
});
