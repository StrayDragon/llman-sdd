/**
 * Pure event-driven contextual CLI hints (Just-in-Time hints, cli r203).
 * Zero IO: core computes single-line next/fix hints and machine-mode gating;
 * CLI renders them to stderr in non-JSON modes so stdout remains pure.
 */

export type CliHintKind = 'next' | 'fix';

export interface CliHint {
  readonly kind: CliHintKind;
  readonly text: string;
}

export type HintOutputMode = 'toon' | 'json' | 'compact-json' | 'human';

/** JSON and compact-json modes must stay 100% pure machine payloads. */
export function shouldEmitCliHint(mode: HintOutputMode): boolean {
  return mode !== 'json' && mode !== 'compact-json';
}

export function formatCliHint(hint: CliHint): string {
  return `${hint.kind}: ${hint.text}`;
}

export function hintForChangeNew(id: string): CliHint {
  return {
    kind: 'next',
    text: `run \`llman-sdd change start ${id}\` to bind a feature branch (design.md and tasks.md are optional)`,
  };
}

export function hintForChangeStart(id: string): CliHint {
  return {
    kind: 'next',
    text: `edit llmanspec/specs/** on this branch and commit (or set needs_specs_change: false); run \`llman-sdd validate ${id} --check --strict\` when ready`,
  };
}

export function hintForValidateCheckPass(handoffMode?: 'ask' | 'inline' | 'file'): CliHint {
  const mode = handoffMode ?? 'ask';
  return {
    kind: 'next',
    text: `for non-trivial changes, run independent read-only review via llman-sdd-review (single-session review.handoff_mode: ${mode})`,
  };
}

const STUDIO_DIAGNOSTIC_HINTS: Readonly<Record<string, string>> = {
  E1: 'E1: ensure every state/flow table uses valid zh-Hans column headers and non-empty source/target cells',
  E2: 'E2: remove duplicate transition edges or add a distinct condition/branch label',
  E3: 'E3: fix disconnected or unreachable states/steps so all nodes connect from the initial entry',
  E4: 'E4: ensure every terminal path reaches an explicit end state or `[结束:X]` node',
  F3: 'F3: ensure `@flow` outlines have 0 GWT steps and use `当前步骤 | 分支 | 下一步` columns',
  N6: 'N6: align subgraph `[结束:X]` terminal labels with the parent reference node outgoing branch names',
  A1: 'A1: a leaf node without a 引用 pointer must carry a non-empty 人类说明 — fill it in, or add `@req:<id>[#<场景名>]` to expand a child machine',
};

export function hintForStudioDiagnostic(code: string): CliHint | null {
  const text = STUDIO_DIAGNOSTIC_HINTS[code];
  return text === undefined ? null : { kind: 'fix', text };
}

export function hintForValidationIssue(message: string): CliHint | null {
  if (message.includes('# purpose:')) {
    return {
      kind: 'fix',
      text: 'add a `# purpose: <one-line summary>` header comment at the top of the .feature file',
    };
  }
  if (message.includes('Why section') || message.includes('What Changes section')) {
    return {
      kind: 'fix',
      text: 'add both `## Why` and `## What Changes` headings to proposal.md',
    };
  }
  if (message.includes('unchecked task')) {
    return {
      kind: 'fix',
      text: 'complete or check off remaining tasks in tasks.md (or remove close-out pseudo-tasks)',
    };
  }
  return null;
}
