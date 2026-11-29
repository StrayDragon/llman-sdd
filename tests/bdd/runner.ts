import { describe, test } from 'bun:test';
// BDD runner — Gherkin (.feature) → bun:test bridge.
//
// Ported from ../crystalith/apps/server/tests/bdd/runner.ts (predecessor pytest-bdd
// semantics, ~200 lines, self-contained):
//   - Parses `# language: zh-CN` features via @cucumber/gherkin (parser only).
//   - Maps 假如/当/那么/而且 keywords to Given/When/Then/And step kinds.
//   - Step patterns support "{name}" (string) and "{name:d}" (integer)
//     placeholders, compiled to capture-group regexes; param/fixture names may
//     be CJK.
//   - A per-scenario TestContext carries a fixture store (Given-produced
//     entities referenced by later steps); domain-neutral — no HTTP baked in.
//   - DocStrings are passed as the final string argument.
//   - Background steps run before each scenario; @skip/@experimental tags skip.
import { readFileSync } from 'node:fs';

import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { STEP_KIND_BY_KEYWORD } from '@llman-sdd/core';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StepKind = 'given' | 'when' | 'then';

/** Per-scenario mutable state shared across steps (the predecessor conftest model). */
export interface TestContext {
  fixtures: Record<string, unknown>;
}

/**
 * Step-author signature. `never[]` rest + `unknown` return make concrete
 * annotations on either side always assignable: authors write
 * `(ctx, 名称: string) => Record<...>` freely; the runner casts once at the
 * single call site (see runStep).
 */
export type StepFn = (ctx: TestContext, ...args: never[]) => unknown;

interface StepDef {
  kind: StepKind;
  pattern: RegExp;
  raw: string;
  paramNames: string[];
  fn: StepFn;
  /** Optional: store the step's return value into ctx.fixtures[target]. */
  target?: string;
}

// ---------------------------------------------------------------------------
// Pattern compilation — "{name}" / "{name:d}" → capture regex
// ---------------------------------------------------------------------------

interface CompiledPattern {
  regex: RegExp;
  paramNames: string[];
}

export function compilePattern(pattern: string): CompiledPattern {
  const paramNames: string[] = [];
  // Escape regex specials, then translate our two placeholder forms.
  // "{name}"  → non-greedy string capture (excludes the closing quote)
  // "{name:d}" → integer capture
  let regexSrc = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i] as string;
    if (ch === '{') {
      const end = pattern.indexOf('}', i);
      if (end === -1) {
        regexSrc += '\\{';
        i += 1;
        continue;
      }
      const inner = pattern.slice(i + 1, end);
      // Param names use CJK + word chars (前代 used Chinese names like 名称).
      const dMatch = inner.match(/^([\w\u4E00-\u9FFF]+):d$/);
      if (dMatch?.[1]) {
        paramNames.push(dMatch[1]);
        regexSrc += '(\\d+)';
      } else if (/^[\w\u4E00-\u9FFF]+$/.test(inner)) {
        paramNames.push(inner);
        // Match content up to the next quote or end-of-line, non-greedy.
        regexSrc += '([^"]*)';
      } else {
        // Unknown form — escape literally.
        regexSrc += pattern.slice(i, end + 1).replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
      i = end + 1;
    } else {
      regexSrc += (ch as string).replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  return { regex: new RegExp(`^${regexSrc}$`), paramNames };
}

// ---------------------------------------------------------------------------
// Path template resolution — {fixture[key]} → ctx.fixtures[fixture][key]
//
// Fixture + key names may be CJK (e.g. {当前仓库[id]}), so the character
// class mirrors compilePattern's param support (\w + CJK Unified Ideographs).
// ---------------------------------------------------------------------------

const PATH_TEMPLATE_RE = /\{([\w\u4E00-\u9FFF]+)\[([\w\u4E00-\u9FFF]+)\]\}/g;

export function resolvePath(path: string, ctx: TestContext): string {
  return path.replace(PATH_TEMPLATE_RE, (match, fixtureName: string, key: string) => {
    const fixture = ctx.fixtures[fixtureName];
    if (fixture !== null && typeof fixture === 'object') {
      const value = (fixture as Record<string, unknown>)[key];
      if (value !== null && value !== undefined) return String(value);
    }
    return match;
  });
}

// ---------------------------------------------------------------------------
// Registry + runner
// ---------------------------------------------------------------------------

const registry: StepDef[] = [];

function register(kind: StepKind, pattern: string, fn: StepFn, target?: string) {
  const compiled = compilePattern(pattern);
  registry.push({
    kind,
    pattern: compiled.regex,
    raw: pattern,
    paramNames: compiled.paramNames,
    fn,
    target,
  });
}

export const bdd = {
  given(pattern: string, fn: StepFn, target?: string) {
    register('given', pattern, fn, target);
  },
  when(pattern: string, fn: StepFn) {
    register('when', pattern, fn);
  },
  // Named `thenStep` (not `then`) so the registry object isn't mistaken for
  // a Promise thenable — unicorn's no-thenable rules would otherwise flag
  // every step callback's first param as a catch error.
  thenStep(pattern: string, fn: StepFn) {
    register('then', pattern, fn);
  },
};

function matchStep(kind: StepKind, text: string): StepDef | null {
  // And (*) inherits the preceding step's kind — we match any kind since
  // Gherkin's "*" / "And" / "But" keyword is descriptive, not structural.
  for (const def of registry) {
    if (def.kind !== kind) continue;
    const m = def.pattern.exec(text);
    if (m) return def;
  }
  // Fallback: match across all kinds (handles "And" which has no fixed kind).
  for (const def of registry) {
    const m = def.pattern.exec(text);
    if (m) return def;
  }
  return null;
}

async function runStep(def: StepDef, text: string, docString: string | null, ctx: TestContext) {
  const m = def.pattern.exec(text);
  if (!m) throw new Error(`step pattern failed to rematch: ${def.raw}`);
  const args: (string | number)[] = def.paramNames.map((name, idx) => {
    const raw = m[idx + 1] as string;
    // Integer params were declared with the {name:d} form in the pattern.
    return def.raw.includes(`{${name}:d}`) ? Number(raw) : raw;
  });
  if (docString !== null) args.push(docString);
  const callable = def.fn as (ctx: TestContext, ...args: (string | number)[]) => unknown;
  const result = await callable(ctx, ...args);
  if (def.target && result !== null && typeof result === 'object') {
    ctx.fixtures[def.target] = result;
  }
}

// Gherkin keyword (trimmed) → step kind, from the official dialect tables.
// And/But/* inherit from the most recent concrete kind.
function keywordToKind(keyword: string, prevKind: StepKind): StepKind {
  return STEP_KIND_BY_KEYWORD.get(keyword.trim()) ?? prevKind;
}

function substituteOutlinePlaceholders(text: string, colMap: Record<string, string>): string {
  return text.replace(/<([^>]+)>/gu, (match, col: string) => colMap[col] ?? match);
}

function expandOutlineRows(scenario: {
  name: string;
  steps: readonly {
    keyword: string;
    text: string;
    docString?: { content?: string } | null;
  }[];
  examples?: readonly {
    name: string;
    tableHeader?: { cells: readonly { value: string }[] } | null;
    tableBody: readonly { cells: readonly { value: string }[] }[];
  }[];
}): { name: string; steps: typeof scenario.steps }[] {
  const blocks = scenario.examples ?? [];
  if (blocks.length === 0) return [{ name: scenario.name, steps: scenario.steps }];
  const expanded: { name: string; steps: typeof scenario.steps }[] = [];
  for (const block of blocks) {
    const headers = block.tableHeader?.cells.map((c) => c.value.trim()) ?? [];
    for (let rowIndex = 0; rowIndex < block.tableBody.length; rowIndex++) {
      const row = block.tableBody[rowIndex];
      const cells = row?.cells.map((c) => c.value.trim()) ?? [];
      const colMap: Record<string, string> = {};
      for (let i = 0; i < headers.length; i++) {
        colMap[headers[i] ?? ''] = cells[i] ?? '';
      }
      const steps = scenario.steps.map((step) => ({
        ...step,
        text: substituteOutlinePlaceholders(step.text, colMap),
        docString:
          step.docString?.content === undefined
            ? step.docString
            : {
                ...step.docString,
                content: substituteOutlinePlaceholders(step.docString.content ?? '', colMap),
              },
      }));
      expanded.push({
        name: `${scenario.name} [${rowIndex + 1}: ${cells.join(', ')}]`,
        steps,
      });
    }
  }
  return expanded.length > 0 ? expanded : [{ name: scenario.name, steps: scenario.steps }];
}

function parseFeature(featurePath: string) {
  const src = readFileSync(featurePath, 'utf8');
  const parser = new Parser(
    new AstBuilder(() => `n-${++counter}`),
    new GherkinClassicTokenMatcher(),
  );
  return parser.parse(src);
}

let counter = 0;

/** Expanded GWT texts from a feature (background + outlines). Used by the dangling-BDD gate. */
export function collectFeatureStepTexts(featurePath: string): string[] {
  const doc = parseFeature(featurePath);
  const feature = doc.feature;
  if (!feature) return [];
  const texts: string[] = [];
  const featureBackgrounds = feature.children
    .filter((c) => c.background)
    .flatMap((c) => c.background?.steps ?? []);
  for (const step of featureBackgrounds) texts.push(step.text);
  for (const child of feature.children) {
    const scenarios = child.rule
      ? child.rule.children.flatMap((rc) => (rc.scenario ? [rc.scenario] : []))
      : child.scenario
        ? [child.scenario]
        : [];
    for (const scenario of scenarios) {
      if ((scenario.steps ?? []).length === 0) continue;
      for (const expanded of expandOutlineRows(scenario)) {
        for (const step of expanded.steps) texts.push(step.text);
      }
    }
  }
  return texts;
}

/**
 * Load step definitions from a module (side-effect import), then run every
 * scenario in the feature file as a bun:test test().
 *
 * Native model: scenarios nested under `规则:` containers are runnable like any
 * top-level scenario; stepless scenarios (legacy rule placeholders / empty
 * examples) are skipped silently; `@skip`/`@experimental` produce test.skip.
 *
 * Step modules must be imported before runFeature is called so the registry
 * is populated. A typical entry file:
 *
 *   import './steps/smoke.ts';
 *   import { runFeature } from './runner.ts';
 *   runFeature(join(import.meta.dirname, 'features/smoke.feature'), makeContext);
 */
export function runFeature(
  featurePath: string,
  makeContext: () => TestContext,
  options: { skipScenarios?: RegExp } = {},
) {
  const doc = parseFeature(featurePath);
  const feature = doc.feature;
  if (!feature) return;

  describe(feature.name, () => {
    // Collect every scenario: top-level and those nested under `规则:` rules.
    const scenarios: {
      scenario: {
        name: string;
        tags: readonly { name: string }[];
        steps: readonly {
          keyword: string;
          text: string;
          docString?: { content?: string } | null;
        }[];
        examples?: readonly {
          name: string;
          tableHeader?: { cells: readonly { value: string }[] } | null;
          tableBody: readonly { cells: readonly { value: string }[] }[];
        }[];
      };
      outlineLabel?: string;
    }[] = [];
    const featureBackgrounds = feature.children
      .filter((c) => c.background)
      .flatMap((c) => c.background?.steps ?? []);
    for (const child of feature.children) {
      if (child.rule) {
        for (const rc of child.rule.children) {
          if (rc.scenario) scenarios.push({ scenario: rc.scenario });
        }
      } else if (child.scenario) {
        scenarios.push({ scenario: child.scenario });
      }
    }

    const runnableCases: {
      name: string;
      steps: (typeof scenarios)[0]['scenario']['steps'];
      tags: readonly { name: string }[];
    }[] = [];
    for (const { scenario } of scenarios) {
      if ((scenario.steps ?? []).length === 0) continue;
      for (const expanded of expandOutlineRows(scenario)) {
        runnableCases.push({ ...expanded, tags: scenario.tags ?? [] });
      }
    }

    for (const scenario of runnableCases) {
      const shouldSkip =
        options.skipScenarios?.test(scenario.name) ||
        scenario.tags.some((t) => t.name === '@skip' || t.name === '@experimental');

      const runScenario = async () => {
        const ctx = makeContext();
        let prevKind: StepKind = 'given';

        // Feature-level Background steps (if any) run before each scenario.
        for (const step of featureBackgrounds) {
          prevKind = keywordToKind(step.keyword, prevKind);
          const def = matchStep(prevKind, step.text);
          if (!def) throw new Error(`No step definition for: ${step.keyword}${step.text}`);
          await runStep(def, step.text, step.docString?.content ?? null, ctx);
        }

        for (const step of scenario.steps) {
          prevKind = keywordToKind(step.keyword, prevKind);
          const def = matchStep(prevKind, step.text);
          if (!def) throw new Error(`No step definition for: ${step.keyword}${step.text}`);
          await runStep(def, step.text, step.docString?.content ?? null, ctx);
        }
      };

      if (shouldSkip) {
        test.skip(scenario.name, runScenario);
      } else {
        test(scenario.name, runScenario);
      }
    }
  });
}
