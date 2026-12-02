// Agent theorem-conflict and write-gate decision function (validation r191).
// Pure: the six-row table in the spec maps one-to-one onto this function.
import type { TheoremSeverity } from './schema.ts';

// What the caller asked to do.
export type TheoremGuardScenario = 'conflict' | 'write';

// Verdicts, one per spec row.
export type TheoremGuardDecision =
  | 'agent-stop-and-escalate'
  | 'allow-with-documented-deviation'
  | 'reject-write-ask-human'
  | 'enter-human-transaction';

export interface TheoremGuardInput {
  scenario: TheoremGuardScenario;
  severity: TheoremSeverity;
  // True only when a real interactive human TTY drives the CLI.
  humanTty: boolean;
}

export interface TheoremGuardVerdict {
  decision: TheoremGuardDecision;
  // One-line operator-facing rationale (English, CLI output language).
  rationale: string;
}

// Row 1-2: implementation conflicts with a theorem.
function decideConflict(severity: TheoremSeverity): TheoremGuardVerdict {
  if (severity === 'hard') {
    return {
      decision: 'agent-stop-and-escalate',
      rationale: 'hard theorem conflict: stop and escalate to the human',
    };
  }
  return {
    decision: 'allow-with-documented-deviation',
    rationale: 'advisory theorem conflict: deviation allowed with an explicit rationale',
  };
}

// Row 3-6: someone wants to rewrite a theorem file.
function decideWrite(humanTty: boolean): TheoremGuardVerdict {
  if (!humanTty) {
    return {
      decision: 'reject-write-ask-human',
      rationale: 'CLI, OS lock and gates reject theorem writes without a human TTY',
    };
  }
  return {
    decision: 'enter-human-transaction',
    rationale: 'human TTY: enter the copy-edit transaction and relock after Diff confirmation',
  };
}

// The single decision point. Severity never relaxes the write gate: both hard and
// advisory theorem writes need a human TTY (rows 3-4 vs 5-6).
export function evaluateTheoremGuard(input: TheoremGuardInput): TheoremGuardVerdict {
  return input.scenario === 'conflict'
    ? decideConflict(input.severity)
    : decideWrite(input.humanTty);
}
