import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  formatStudioDateTime,
  partitionTimelineEntries,
  pruneTimelineEntries,
  type MachineTimeline,
  type TimelineEntry,
} from '@llman-sdd/core';

function entry(id: string, createdAt: string, extra: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    seq: extra.seq ?? 0,
    id,
    label: extra.label ?? id,
    createdAt,
    isBase: extra.isBase ?? false,
    mode: extra.mode ?? 'modify',
    snapshot: extra.snapshot ?? null,
    parentId: extra.parentId,
  };
}

describe('studio/time (r187)', () => {
  const TZ = 'Asia/Shanghai';

  test('formatStudioDateTime includes local date and offset, not just ISO clock', () => {
    const iso = '2026-11-22T04:00:00.000Z';
    const text = formatStudioDateTime(iso, TZ);
    expect(text).toMatch(/2026/);
    expect(text).toMatch(/11/);
    expect(text).toMatch(/22/);
    expect(/GMT|UTC|[+-]\d{1,2}/u.test(text)).toBe(true);
    expect(text).not.toBe(iso.slice(11, 19));
  });

  test('partitionTimelineEntries folds cells older than 7 local days', () => {
    const nowIso = '2026-11-30T04:00:00.000Z';
    const entries = [
      entry('today', '2026-11-30T04:00:00.000Z'),
      entry('week', '2026-11-24T04:00:00.000Z'),
      entry('older', '2026-11-22T04:00:00.000Z'),
    ];
    const { recent, older } = partitionTimelineEntries(entries, nowIso, TZ, 7);
    expect(recent.map((e) => e.id)).toEqual(['today', 'week']);
    expect(older.map((e) => e.id)).toEqual(['older']);
  });

  test('pruneTimelineEntries keeps head ancestors and drops expired forks', () => {
    const timeline: MachineTimeline = {
      headIdx: 3,
      entries: [
        entry('BASE', '2026-01-01T04:00:00.000Z', { isBase: true, seq: 0 }),
        entry('#1', '2026-01-02T04:00:00.000Z', { parentId: 'BASE', seq: 1, label: 'ancestor' }),
        entry('#2', '2026-01-03T04:00:00.000Z', {
          parentId: 'BASE',
          seq: 2,
          label: 'expired-fork',
        }),
        entry('#3', '2026-11-30T04:00:00.000Z', { parentId: '#1', seq: 3, label: 'head' }),
      ],
    };
    const pruned = pruneTimelineEntries(timeline, '2026-11-30T04:00:00.000Z', TZ, 30);
    const ids = pruned.entries.map((e) => e.id);
    expect(ids).toContain('BASE');
    expect(ids).toContain('#1');
    expect(ids).toContain('#3');
    expect(ids).not.toContain('#2');
    expect(pruned.entries[pruned.headIdx]?.id).toBe('#3');
  });

  test('source has zero node: imports and no-arg wall clock', () => {
    const src = readFileSync(
      join(import.meta.dirname, '../../../packages/core/src/studio/time.ts'),
      'utf8',
    );
    expect(src.includes("from 'node:")).toBe(false);
    expect(src.includes('from "node:')).toBe(false);
    expect(src.includes('Date.now(')).toBe(false);
    expect(/new Date\(\s*\)/u.test(src)).toBe(false);
  });
});
