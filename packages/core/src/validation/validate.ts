import { SPECS_DIR } from '../change/lifecycle.ts';
/**
 * Validation engine (validation capability): aggregates Phase-2 parse errors
 * plus the verdict-equivalent gates (r11/r12, ordered to match predecessor
 * `spec/validation.rs` observable issue order). Pure — filesystem access is
 * pure.
 */
import { assignSpecIds } from '../spec/assignSpecIds.ts';
import type { CapabilityDoc } from '../spec/ir.ts';
import { ruleHasRunnableScenario, specIdOf } from '../spec/ir.ts';
import { buildReqRegistry } from '../spec/reqRegistry.ts';
import { validateFlowAndNesting } from './flowAndNesting.ts';
import { validateTransitionsForRule } from './xstateTransitions.ts';

export type ValidationLevel = 'ERROR' | 'WARNING' | 'INFO';

export interface ValidationItem {
  level: ValidationLevel;
  /** Gate anchor, e.g. `t/rule/ok` or `t/valid_scope` (predecessor-style `path`). */
  id: string;
  message: string;
}

export interface SpecEntry {
  fileName: string;
  doc: CapabilityDoc;
  /** Set by discoverSpecs / assignSpecIds (r101). */
  specId?: string;
}

export interface SpecVerdict {
  fileName: string;
  capability: string;
  ok: boolean;
  items: ValidationItem[];
}

export interface ValidationReport {
  verdicts: SpecVerdict[];
  /** Report lines: `OK|FAIL spec/<cap>` entries, `[LEVEL]` details, Totals. */
  lines: string[];
  failed: boolean;
}

const rulesPath = (cap: string): string => `${cap}/rules`;
const coveragePath = (cap: string): string => `${cap}/coverage`;

export function validateCapability(
  entry: SpecEntry,
  duplicatesFor: (reqId: string) => boolean,
  opts: {
    duplicateSpecId?: boolean;
  } = {},
): SpecVerdict {
  const { doc } = entry;
  const cap = specIdOf(entry);
  const items: ValidationItem[] = [];

  const push = (level: ValidationLevel, id: string, message: string): void => {
    items.push({ level, id, message });
  };

  if (opts.duplicateSpecId) {
    push(
      'ERROR',
      `${cap}/spec-id`,
      `duplicate assigned spec id \`${cap}\` — adjust feature file paths`,
    );
  }

  if (doc.header.purpose === null || doc.header.purpose.trim() === '') {
    push('ERROR', `${cap}/purpose`, '`# purpose:` header comment must not be empty');
  }

  if ((doc.featureName ?? '').trim() === '') {
    push('ERROR', `${cap}/feature`, 'Feature line must carry a title');
  } else if (doc.featureName.trim() !== cap) {
    push(
      'ERROR',
      `${cap}/feature`,
      `Feature title must match assigned spec id: \`${doc.featureName.trim()}\` != \`${cap}\``,
    );
  }

  // Parser-level structural errors. Header gates are owned here (mapped below);
  // the parser's duplicate header findings are skipped.
  const OWNED_BY_THIS_LAYER = ['missing-header:'];
  for (const err of doc.errors) {
    if (OWNED_BY_THIS_LAYER.some((prefix) => err.code.startsWith(prefix))) continue;
    push('ERROR', err.code.startsWith('file') ? 'file' : `${cap}/${err.code}`, err.message);
  }

  // Native single-track gates: `规则:` blocks with `@req` handles; nested
  // `场景:` are their executable examples; top-level scenarios are orphans.
  const rules = doc.rules;

  if (rules.length === 0) {
    push('ERROR', rulesPath(cap), 'spec must define at least one rule');
  }

  for (const rule of rules) {
    const anchor = `${cap}/rule/${rule.title}`;
    if (rule.reqId === '') {
      push('ERROR', anchor, 'rule must carry an @req:<req_id> tag on the rule header');
    } else if (duplicatesFor(rule.reqId)) {
      push(
        'ERROR',
        `${cap}/registry/${rule.reqId}`,
        `global duplicate req_id \`${rule.reqId}\` used by multiple capabilities`,
      );
    }
  }

  // Same-rule duplicate scenario names are ERROR: `rN#<场景名>` is the Studio
  // machine primary key, so a duplicate silently overwrites the first graph.
  for (const rule of rules) {
    const seen = new Map<string, number>();
    for (const sc of rule.scenarios) {
      const name = sc.name.trim();
      if (name === '') continue;
      const prev = seen.get(name) ?? 0;
      if (prev > 0) {
        push(
          'ERROR',
          `${cap}/rule/${rule.title}`,
          `duplicate scenario name \`${name}\` under rule \`${rule.title}\``,
        );
      }
      seen.set(name, prev + 1);
    }
  }

  // Top-level `场景:` outside any rule are plain feature-level examples
  // (native Gherkin); they carry no rule handle, so no warning or signal —
  // they simply aren't part of rule accounting.

  // Unbound-requirement aggregate (r12/r90): rules without any runnable nested
  // scenario (@skip/@experimental-only or stepless included), aggregated per
  // capability (never one issue per rule), INFO so it never blocks anything.
  // The real accountability lives in the review `unbound` signal, the
  // `spec unbound` feed and the specs-compact workflow.
  const unbound = rules.filter((r) => !ruleHasRunnableScenario(r)).length;
  if (unbound > 0) {
    push(
      'INFO',
      coveragePath(cap),
      `${unbound} unbound requirement(s) without any runnable scenario — bind via 场景: or compact`,
    );
  }

  // Transition-table gates (r104, r124–r127) are tag-scoped per scenario — no config switch.
  for (const rule of rules) {
    for (const item of validateTransitionsForRule(cap, rule)) {
      push(item.level, item.id, item.message);
    }
  }

  return {
    fileName: entry.fileName,
    capability: cap,
    ok: !items.some((i) => i.level === 'ERROR'),
    items,
  };
}

/**
 * Shared req_id duplicate gate — single source of truth for the CLI
 * (`validate <spec>` path) and the full sweep. The registry is built from the
 * already-parsed docs, so a duplicate is reported for every involved
 * capability regardless of unrelated parse errors elsewhere (r12 acceptance:
 * 重复 req_id MUST 对每个涉事 capability 判 ERROR — the 前代 "structural error
 * aborts the index scan" guard is intentionally dropped; a parse-failed spec
 * merely omits the scenarios it could not decode, never invents ids).
 */
export function buildDuplicatesFor(entries: readonly SpecEntry[]): (reqId: string) => boolean {
  const registry = buildReqRegistry(entries);
  const duplicateIds = new Set(registry.duplicates.flatMap((d) => d.reqId));
  return (reqId: string): boolean => duplicateIds.has(reqId);
}

/** `Totals:` report line — single wording source for the engine and the CLI. */
export function formatTotals(passed: number, failed: number, total: number): string {
  return `Totals: ${passed} passed, ${failed} failed (${total} items)`;
}

export function validateAllSpecs(
  entries: readonly SpecEntry[],
  opts: { specsDir?: string } = {},
): ValidationReport {
  const specsDir = opts.specsDir ?? SPECS_DIR;
  const list: SpecEntry[] = entries.map((e) => ({ ...e }));
  const duplicateSpecIds = assignSpecIds(list, specsDir);
  const duplicatesFor = buildDuplicatesFor(list);

  const verdicts = list.map((e) =>
    validateCapability(e, duplicatesFor, {
      duplicateSpecId: duplicateSpecIds.has(specIdOf(e)),
    }),
  );

  const nesting = validateFlowAndNesting(list);
  for (const item of nesting) {
    const cap = item.id.split('/')[0] ?? '';
    const verdict = verdicts.find((v) => v.capability === cap);
    if (!verdict) continue;
    verdict.items.push(item);
    if (item.level === 'ERROR') verdict.ok = false;
  }

  const failed = verdicts.some((v) => !v.ok);
  const passed = verdicts.filter((v) => v.ok).length;

  const lines: string[] = [];
  for (const v of verdicts) {
    lines.push(`${v.ok ? 'OK' : 'FAIL'} spec/${v.capability}`);
    for (const item of v.items) {
      lines.push(`  [${item.level}] ${item.id}: ${item.message}`);
    }
  }
  lines.push(formatTotals(passed, verdicts.length - passed, verdicts.length));

  return { verdicts, lines, failed };
}
