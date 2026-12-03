/**
 * Nest 引用 cell ↔ machineKey helpers for property panel (zh-Hans 引用列).
 */
import {
  formatReqRef,
  parseNestRef,
  splitMachineKey,
  type MachineDraft,
} from '@llman-sdd/core/studio';

export function formatNestRefCell(machineKey: string): string {
  const parts = splitMachineKey(machineKey);
  // Draft machines carry no @req handle yet — show the raw key so it round-trips.
  if (parts === null || parts.reqId === null) return machineKey;
  return formatReqRef(parts.reqId, parts.scenarioName);
}

export function resolveNestRefInput(
  raw: string,
  machines: Record<string, MachineDraft | undefined>,
): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (machines[trimmed]?.current ?? machines[trimmed]?.baseline) return trimmed;
  const ref = parseNestRef(trimmed);
  if (!ref || ref.reqId === '') return null;
  const matches: string[] = [];
  for (const d of Object.values(machines)) {
    const m = d?.current ?? d?.baseline;
    if (!m) continue;
    if ((m.reqId ?? '') !== ref.reqId) continue;
    if (ref.scenarioName === null) {
      matches.push(m.machineKey);
      continue;
    }
    if (m.scenarioName === ref.scenarioName) matches.push(m.machineKey);
  }
  if (matches.length === 1) return matches[0]!;
  return null;
}
