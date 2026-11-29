/**
 * Spec IR (spec-parsing capability): pure data shapes produced by
 * parseCapability() and consumed by validation (Phase 3) and downstream
 * commands. No IO of any kind lives here.
 *
 * Native model (v2): a capability feature is `功能:` → `规则:` blocks (the
 * requirement: title + free-form description + `@req:<id>` handle on the block
 * header) → nested `场景:` (executable GWT examples). Top-level scenarios that
 * are not under any rule are orphans. Legacy tags (@human/@rule/@executable)
 * are inert to parsing; migrate with `spec migrate-native`.
 */

export interface CapabilityHeader {
  purpose: string | null;
}

export type ScenarioStepKind = 'given' | 'when' | 'then';

export interface ScenarioStep {
  kind: ScenarioStepKind;
  text: string;
}

export interface ExamplesBlockIR {
  name: string;
  /** Trimmed header column names, e.g. ['from', 'event', 'to']. */
  headers: string[];
  /** Each row is a list of trimmed cell values aligned with `headers`. */
  rows: string[][];
}

export interface ScenarioIR {
  name: string;
  /** Non-`@req` tags on this scenario (e.g. `@skip`, `@experimental`). */
  tags: string[];
  /** Whether the runner should execute this scenario (false for @skip etc.). */
  runnable: boolean;
  stepCount: number;
  steps: ScenarioStep[];
  /** Step-texts joined (retrieval/context surface); empty for a stepless scenario. */
  statement: string;
  /** True when the scenario has at least one Examples block or uses Scenario Outline keyword. */
  isOutline?: boolean;
  /** Parsed Examples blocks attached to this scenario. */
  examples?: ExamplesBlockIR[];
}

export interface RuleIR {
  /** The `@req:<id>` handle on the rule block header (global-registry key). */
  reqId: string;
  /** The `规则:` block title. */
  title: string;
  /** Free-form requirement statement (block description lines, as authored). */
  description: string;
  /** Nested executable examples belonging to this rule. */
  scenarios: ScenarioIR[];
  /** Non-`@req` tags on the rule block header (legacy @human etc. — inert). */
  tags: string[];
}

export interface SpecStructuralError {
  /** Machine-ish anchor, e.g. `missing-header:purpose` or `scenario:样例`. */
  code: string;
  message: string;
}

export interface CapabilityDoc {
  fileName: string;
  header: CapabilityHeader;
  featureName: string;
  language: string;
  /** Requirement blocks (`规则:`); the canonical rule set. */
  rules: RuleIR[];
  /** Top-level scenarios not enclosed by any rule (orphans). */
  orphans: ScenarioIR[];
  errors: SpecStructuralError[];
}

/**
 * Whether a requirement is bound in spec shape — it has at least one runnable
 * nested scenario (not `@skip`/`@experimental`, and either carrying steps or a
 * dialect-tagged examples table with a data row). That is not "tests executed
 * the rows". Single authority for bound/unbound shared by review, validate INFO,
 * list/show morphology and `spec unbound`.
 */
const DIALECT_BIND_TAGS = new Set(['flow', 'state', 'nodes', 'decision_table']);

export function ruleHasRunnableScenario(rule: RuleIR): boolean {
  return rule.scenarios.some((s) => {
    if (!s.runnable) return false;
    if (s.stepCount > 0) return true;
    const hasDialect = s.tags.some((t) => DIALECT_BIND_TAGS.has(t));
    if (!hasDialect) return false;
    return (s.examples ?? []).some((ex) => ex.rows.length >= 1);
  });
}

/**
 * Spec id for a discovered entry (r101): `entry.specId` after assignSpecIds;
 * inline-parse fallback uses the basename stem only.
 */
export function specIdOf(entry: { fileName: string; doc: CapabilityDoc; specId?: string }): string {
  if (entry.specId !== undefined && entry.specId !== '') return entry.specId;
  const base = entry.fileName.replace(/\\/g, '/').split('/').pop() ?? entry.fileName;
  return base.replace(/\.feature$/u, '');
}
