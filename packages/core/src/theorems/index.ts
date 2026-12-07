export {
  THEOREM_ID_RE,
  THEOREM_LEGACY_LOCK_FILE,
  THEOREM_LOCK_STRENGTHS,
  THEOREMS_DIR_REL,
  TheoremDocumentSchema,
  TheoremSeveritySchema,
  TheoremStatusSchema,
  TheoremVerifySchema,
  type TheoremDocument,
  type TheoremEntry,
  type TheoremIssue,
  type TheoremLockStrength,
  type TheoremSeverity,
  type TheoremSourceFile,
  type TheoremStatus,
  type TheoremValidationResult,
  type TheoremVerify,
} from './schema.ts';
export {
  discoverTheoremFiles,
  findLegacyTheoremFiles,
  validateTheoremSet,
  type TheoremDiscoverIo,
} from './validate.ts';
export {
  compileScopeGlob,
  normalizeTheoremPath,
  selectTheoremsByTag,
  selectTheoremsForPaths,
  theoremMatchesPath,
} from './scope.ts';
export {
  isSingleTheoremDocument,
  migrateLegacyTheoremMarkdown,
  type MigratedTheorem,
  type TheoremMigrationResult,
} from './migrate.ts';
export { renderTheoremUnifiedDiff, renderTheoremYaml, yamlBlock, yamlScalar } from './serialize.ts';
export {
  THEOREM_CONFIRM_STATE,
  THEOREM_TRANSACTION_FINAL_STATES,
  THEOREM_TRANSACTION_SPEC_STATES,
  theoremTransactionMachine,
  type TheoremTransactionActors,
  type TheoremTransactionContext,
  type TheoremTransactionEvent,
  type TheoremTransactionSpecState,
} from './transactionMachine.ts';
export {
  evaluateTheoremGuard,
  type TheoremGuardDecision,
  type TheoremGuardInput,
  type TheoremGuardScenario,
  type TheoremGuardVerdict,
} from './guard.ts';
export {
  renderTheoremIndexTable,
  renderTheoremViolationBlock,
  toTheoremIndexRow,
  type TheoremIndexFormatOptions,
  type TheoremIndexRow,
} from './format.ts';
