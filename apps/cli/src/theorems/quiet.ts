// Quiet-gate mapping for `theorem check` (validation r161).
//
// Silent only in healthy states; degraded lock states emit a one-line stderr
// reminder so humans and agents see "lock before commit"; failures keep the
// existing mode-based report. Unknown states never hide output.
import type { TheoremCheckResult } from '../commands/theorem.ts';
import { RECOVERY_ACTIONS, type TheoremStateCode } from './diagnose.ts';

export type QuietAction =
  | { kind: 'silent' }
  | { kind: 'reminder'; message: string }
  | { kind: 'report' };

// No theorems to lock (S0/S1) or fully locked (S2): nothing to report.
const SILENT_STATES: ReadonlySet<string> = new Set(['S0_ABSENT', 'S1_EMPTY', 'S2_LOCKED_STRONG']);

export function quietAction(result: TheoremCheckResult, culprits: readonly string[]): QuietAction {
  if (!result.ok) return { kind: 'report' };
  if (SILENT_STATES.has(result.stateCode)) return { kind: 'silent' };
  const recovery: string | undefined = RECOVERY_ACTIONS[result.stateCode as TheoremStateCode];
  if (recovery === undefined) return { kind: 'report' };
  const suffix = culprits.length > 0 ? ` (${culprits.join(', ')})` : '';
  return {
    kind: 'reminder',
    message: `theorem check: ${result.stateCode}${suffix} — ${recovery}`,
  };
}
