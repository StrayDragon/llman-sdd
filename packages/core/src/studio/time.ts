/**
 * Studio worldline clock formatting and retention (studio-core r187).
 * Pure: zero I/O, zero wall clock; nowIso and timeZone are injected.
 */
import type { MachineTimeline, StudioStateDoc, TimelineEntry } from './model.ts';

function localYmd(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

function addCalendarDays(ymd: string, delta: number): string {
  const [year, month, day] = ymd.split('-').map(Number);
  const utc = Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + delta);
  return new Date(utc).toISOString().slice(0, 10);
}

function windowCutoffYmd(nowIso: string, timeZone: string, windowDays: number): string {
  const today = localYmd(nowIso, timeZone);
  return addCalendarDays(today, -(windowDays - 1));
}

/** Format an injected ISO timestamp in the given IANA time zone, with local date and offset. */
export function formatStudioDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'shortOffset',
  }).format(new Date(iso));
}

export function partitionTimelineEntries(
  entries: readonly TimelineEntry[],
  nowIso: string,
  timeZone: string,
  windowDays = 7,
): { recent: TimelineEntry[]; older: TimelineEntry[] } {
  const cutoff = windowCutoffYmd(nowIso, timeZone, windowDays);
  const recent: TimelineEntry[] = [];
  const older: TimelineEntry[] = [];
  for (const entry of entries) {
    if (localYmd(entry.createdAt, timeZone) >= cutoff) recent.push(entry);
    else older.push(entry);
  }
  return { recent, older };
}

function ancestorIds(timeline: MachineTimeline): Set<string> {
  const byId = new Map(timeline.entries.map((e) => [e.id, e]));
  const keep = new Set<string>();
  let cur: TimelineEntry | undefined = timeline.entries[timeline.headIdx];
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    keep.add(cur.id);
    if (!cur.parentId) break;
    cur = byId.get(cur.parentId);
  }
  return keep;
}

/** Drop fork cells older than retainDays unless they sit on the current head ancestor chain. */
export function pruneTimelineEntries(
  timeline: MachineTimeline,
  nowIso: string,
  timeZone: string,
  retainDays = 30,
): MachineTimeline {
  const ancestors = ancestorIds(timeline);
  const cutoff = windowCutoffYmd(nowIso, timeZone, retainDays);
  const entries = timeline.entries.filter((entry) => {
    if (entry.isBase || ancestors.has(entry.id)) return true;
    return localYmd(entry.createdAt, timeZone) >= cutoff;
  });
  const headId = timeline.entries[timeline.headIdx]?.id;
  const found = headId === undefined ? -1 : entries.findIndex((e) => e.id === headId);
  return { entries, headIdx: found < 0 ? Math.max(0, entries.length - 1) : found };
}

/** Prune every machine timeline in a Studio state doc without touching specs or non-timeline data. */
export function pruneStudioTimelines(
  doc: StudioStateDoc,
  nowIso: string,
  timeZone: string,
  retainDays = 30,
): StudioStateDoc {
  let changed = false;
  const timelines = { ...doc.timelines };
  for (const [machineKey, timeline] of Object.entries(doc.timelines)) {
    const next = pruneTimelineEntries(timeline, nowIso, timeZone, retainDays);
    if (next.entries.length !== timeline.entries.length || next.headIdx !== timeline.headIdx) {
      timelines[machineKey] = next;
      changed = true;
    }
  }
  return changed ? { ...doc, timelines } : doc;
}
