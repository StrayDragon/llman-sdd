/**
 * Single Studio machine-key coordinate system (unify-req-ref-and-clean-graph-dsl).
 *
 * Formal graphs key as `rN#<场景名>`; drafts without a `reqId` key as
 * `draft:<capability>#<场景名>`. `capability` stays a structured IR field —
 * consumers MUST NOT reverse-split it out of the key.
 *
 * Authority lives in `spec/` so `validation/` never imports `studio/` (r72).
 * Pure — zero I/O, zero `node:*`, zero wall-clock calls (core-zero-io).
 */
import { REQ_ID_RE } from './reqRef.ts';

const DRAFT_PREFIX = 'draft:';

export interface ParsedMachineKey {
  /** `r1` for a formal graph; `null` for a draft. */
  reqId: string | null;
  /** Capability carried by a draft key only. */
  draftCapability?: string;
  /** Full scenario name (may contain `/`, `#` and spaces). */
  scenarioName: string;
}

export function makeMachineKey(
  capability: string,
  reqId: string | null | undefined,
  scenarioName: string,
): string {
  const id = reqId?.trim();
  if (id !== undefined && id !== '' && REQ_ID_RE.test(id)) return `${id}#${scenarioName}`;
  return `${DRAFT_PREFIX}${capability}#${scenarioName}`;
}

/** Split on the first `#`: `rN` head → formal graph, `draft:<cap>` head → draft. */
export function splitMachineKey(machineKey: string): ParsedMachineKey | null {
  const key = machineKey.trim();
  const hashAt = key.indexOf('#');
  if (hashAt <= 0) return null;
  const head = key.slice(0, hashAt);
  const scenarioName = key.slice(hashAt + 1);
  if (scenarioName === '') return null;
  if (REQ_ID_RE.test(head)) return { reqId: head, scenarioName };
  if (head.startsWith(DRAFT_PREFIX)) {
    const draftCapability = head.slice(DRAFT_PREFIX.length);
    if (draftCapability === '') return null;
    return { reqId: null, draftCapability, scenarioName };
  }
  return null;
}
