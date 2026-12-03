/**
 * Single requirement-reference coordinate system (unify-req-ref-and-clean-graph-dsl).
 *
 * One `REQ_ID_RE`, one `parseReqRef`, one tokenizer and one allocator serve every
 * surface that names a requirement: `.feature` `@req:` handles, `@nodes` 引用 cells,
 * `@flow` 验证 cells and source-code `@llmanspec:req:` anchors.
 *
 * Pure — zero I/O, zero `node:*`, zero wall-clock calls (core-zero-io).
 */
import { nextNumber } from '../util/nextNumber.ts';

/** The only legal requirement id shape: `r` followed by digits. */
export const REQ_ID_RE = /^r\d+$/u;

export interface ReqRef {
  /** Parsed requirement id; empty string marks a syntactically invalid cell. */
  reqId: string;
  /** Scenario name when the reference pins one, `null` for a rule-level reference. */
  scenarioName: string | null;
  /** Original cell text, trimmed. */
  raw: string;
}

const REF_PREFIX_RE = /^@?(?:llmanspec:)?req:/u;
const REQ_TAG_RE = /^@?req:(.+)$/u;

/**
 * Which prefix a reference cell must carry.
 * - `spec`: `.feature` cells (`引用` / `验证`) must be exactly `@req:...`.
 * - `anchor`: source-code anchors must be exactly `@llmanspec:req:...`.
 * - `payload`: bare `rN[#场景名]` payload (already prefix-stripped).
 */
export type ReqRefMode = 'spec' | 'anchor' | 'payload';

/** Extract the requirement id from a Gherkin tag name (`@req:r12` / `req:r12`). */
export function reqIdFromTag(tagName: string): string | null {
  const m = REQ_TAG_RE.exec(tagName.trim());
  if (!m?.[1]) return null;
  return REQ_ID_RE.test(m[1]) ? m[1] : null;
}

function parseScenarioName(raw: string): string | null {
  // No leading whitespace after `#`: `# foo` is malformed, not `foo`.
  if (/^\s/u.test(raw)) return null;
  const text = raw.trim();
  if (text === '') return null;
  if (text.startsWith('"')) {
    if (text.length < 3 || !text.endsWith('"')) return null;
    const inner = text.slice(1, -1);
    if (inner.trim() === '' || inner.includes('"') || /[\r\n]/u.test(inner)) return null;
    return inner;
  }
  // Bare scenario names never carry whitespace; spaces require double quotes.
  if (text.includes('"')) return null;
  if (/\s/u.test(text)) return null;
  return text;
}

/**
 * Parse a requirement reference payload — with or without the `@req:` /
 * `@llmanspec:req:` prefix: `r12`, `r12#待办生命周期`, `r12#"Studio Web 主态流转"`.
 * Empty cell → `null`; syntactically invalid cell → `{ reqId: '', ... }`.
 */
export function parseReqRef(cell: string, mode: ReqRefMode = 'payload'): ReqRef | null {
  const raw = cell.trim();
  if (raw === '') return null;
  let payload: string;
  if (mode === 'spec') {
    if (!raw.startsWith('@req:')) return { reqId: '', scenarioName: null, raw };
    payload = raw.slice('@req:'.length);
  } else if (mode === 'anchor') {
    if (!raw.startsWith('@llmanspec:req:')) return { reqId: '', scenarioName: null, raw };
    payload = raw.slice('@llmanspec:req:'.length);
  } else {
    payload = raw.replace(REF_PREFIX_RE, '');
  }
  const hashAt = payload.indexOf('#');
  const idPart = hashAt === -1 ? payload : payload.slice(0, hashAt);
  if (!REQ_ID_RE.test(idPart)) return { reqId: '', scenarioName: null, raw };
  if (hashAt === -1) return { reqId: idPart, scenarioName: null, raw };
  const scenarioName = parseScenarioName(payload.slice(hashAt + 1));
  if (scenarioName === null) return { reqId: '', scenarioName: null, raw };
  return { reqId: idPart, scenarioName, raw };
}

/**
 * Split a whitespace-separated `验证` cell into reference tokens.
 * Whitespace inside double quotes never splits:
 * `@req:r1#"主态 流转" @req:r2` → 2 tokens.
 */
export function tokenizeReqRefs(cell: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of cell.trim()) {
    if (ch === '"') {
      quoted = !quoted;
      current += ch;
      continue;
    }
    if (!quoted && /\s/u.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

/** Wrap a scenario name in double quotes when it carries whitespace. */
export function quoteScenarioName(scenarioName: string): string {
  return /\s/u.test(scenarioName) ? `"${scenarioName}"` : scenarioName;
}

/** Render `@req:rN` / `@req:rN#场景名` / `@req:rN#"带空格 场景"`. */
export function formatReqRef(reqId: string, scenarioName?: string | null): string {
  const name = scenarioName?.trim() ?? '';
  if (name === '') return `@req:${reqId}`;
  return `@req:${reqId}#${quoteScenarioName(name)}`;
}

/**
 * Allocate the repo-wide next requirement id (`r<max+1>`).
 * Retired ranges are never reused (align-next-req-id-max-plus-one).
 */
export function allocateNextReqId(existingReqIds: Iterable<string>): string {
  const used: number[] = [];
  for (const id of existingReqIds) {
    const trimmed = id.trim();
    if (REQ_ID_RE.test(trimmed)) used.push(Math.trunc(Number(trimmed.slice(1))));
  }
  return `r${String(nextNumber(used))}`;
}
