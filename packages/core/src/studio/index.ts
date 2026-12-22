/**
 * Browser-safe Studio pure domain barrel (`@llman-sdd/core/studio`).
 * Contains strictly zero `node:*` imports so Web bundlers (rsbuild) can consume
 * Zod contracts, IR models, semantic Diff, Worldline, and Linter directly.
 */
export * from './model.ts';
export * from './diff.ts';
export * from './validate.ts';
export * from './revisions.ts';
export * from './store.ts';
export * from './contracts.ts';
export * from './recentWorkspaces.ts';
export * from './deeplink.ts';
export * from './decisionTree.ts';
export * from './demos.ts';
export * from './drift.ts';
export * from './forest.ts';
export * from './search.ts';
export * from './sync.ts';
export * from './time.ts';
export * from './changeScope.ts';
export { isJudgmentKind, parseNestRef, type NestRef } from '../validation/xstateTransitions.ts';
export {
  REQ_ID_RE,
  allocateNextReqId,
  formatReqRef,
  parseReqRef,
  quoteScenarioName,
  reqIdFromTag,
  tokenizeReqRefs,
  type ReqRef,
} from '../spec/reqRef.ts';
