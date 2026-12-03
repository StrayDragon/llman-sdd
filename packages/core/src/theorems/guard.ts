import type { TheoremSeverity } from './schema.ts';

export type TheoremGuardScenario = 'conflict' | 'write';

export type TheoremGuardDecision =
  | 'agent-stop-and-escalate'
  | 'allow-with-documented-deviation'
  | 'reject-write-ask-human'
  | 'enter-human-transaction';

export interface TheoremGuardInput {
  scenario: TheoremGuardScenario;
  severity: TheoremSeverity;
  humanTty: boolean;
}

export interface TheoremGuardVerdict {
  decision: TheoremGuardDecision;
  rationale: string;
}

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

export function evaluateTheoremGuard(input: TheoremGuardInput): TheoremGuardVerdict {
  return input.scenario === 'conflict'
    ? decideConflict(input.severity)
    : decideWrite(input.humanTty);
}
