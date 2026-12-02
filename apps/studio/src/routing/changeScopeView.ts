/**
 * Pure frontend projection helpers for Studio change-scoped spec view (studio-web r200).
 * Keeps macro canvas filtering, auto L1 composite expansion, two-tier related-spec lookup
 * (`exact`: touched @req evidence match; `broad`: whole-capability 1-hop fallback),
 * and capability SpecDoc rule filtering 100% deterministic and unit-testable without DOM.
 */
import type {
  SpecIndexEdge,
  SpecIndexItem,
  SpecRuleItem,
  StudioChangeScope,
  StudioScopeViewMode,
  StudioTouchedSpec,
} from '@llman-sdd/core/studio';

export type DocRuleFilterMode = 'changed' | 'all' | 'doc';
export type RelatedSpecsMode = 'none' | 'exact' | 'broad';

export interface MacroChangeScopeProjection {
  isScoped: boolean;
  visibleSpecs: SpecIndexItem[];
  touchedByCapId: Map<string, StudioTouchedSpec>;
  /** Related caps directly referenced by or referencing touched `@req` IDs. */
  exactRelatedCapIds: Set<string>;
  /** All 1-hop capability neighbors (superset of exactRelatedCapIds, used as zoom-out option). */
  broadRelatedCapIds: Set<string>;
  /** Currently active related caps included in `visibleSpecs`. */
  relatedCapIds: Set<string>;
  autoExpandedCapIds: string[];
}

export interface DocRulesChangeFilterResult {
  visibleRules: SpecRuleItem[];
  hiddenUnchangedCount: number;
}

export function computeDefaultChangeScopeMode(changeScope: StudioChangeScope): StudioScopeViewMode {
  return changeScope.active && changeScope.touchedSpecs.length > 0 ? 'changed' : 'all';
}

export function computeAutoExpandedSpecIds(
  specs: readonly SpecIndexItem[],
  changeScope: StudioChangeScope,
): string[] {
  if (!changeScope.active) return [];
  if (changeScope.touchedSpecs.length === 0 || changeScope.touchedSpecs.length > 4) return [];

  const touchedByCap = new Map<string, StudioTouchedSpec>();
  for (const item of changeScope.touchedSpecs) touchedByCap.set(item.capId, item);

  const expanded: string[] = [];
  for (const spec of specs) {
    if (spec.kind !== 'composite') continue;
    const touched = touchedByCap.get(spec.id);
    if (!touched || touched.touchedGraphIds.length === 0) continue;
    expanded.push(spec.id);
  }
  return expanded;
}

function edgeMatchesTouchedReqs(edge: SpecIndexEdge, touchedReqSet: ReadonlySet<string>): boolean {
  if (touchedReqSet.size === 0) return false;
  if (edge.evidence && edge.evidence.length > 0) {
    return edge.evidence.some(
      (ev) =>
        (ev.sourceReqId !== undefined && touchedReqSet.has(ev.sourceReqId)) ||
        (ev.targetReqId !== undefined && touchedReqSet.has(ev.targetReqId)),
    );
  }
  // Fallback for minimal edges without evidence array: check @req:<id> tokens in label
  for (const m of edge.label.matchAll(/@req:([a-zA-Z0-9_-]+)/gu)) {
    if (m[1] && touchedReqSet.has(m[1])) return true;
  }
  return false;
}

export function projectMacroSpecsForChangeScope(opts: {
  specs: readonly SpecIndexItem[];
  edges: readonly SpecIndexEdge[];
  changeScope: StudioChangeScope;
  mode: StudioScopeViewMode;
  relatedMode?: RelatedSpecsMode;
  /** Legacy boolean shorthand: true maps to exact (or broad if exact is empty). */
  includeRelated?: boolean;
}): MacroChangeScopeProjection {
  const { specs, edges, changeScope, mode } = opts;
  const touchedByCapId = new Map<string, StudioTouchedSpec>();
  for (const item of changeScope.touchedSpecs) {
    touchedByCapId.set(item.capId, item);
  }

  const isScoped = changeScope.active && changeScope.touchedSpecs.length > 0 && mode === 'changed';
  const autoExpandedCapIds = isScoped ? computeAutoExpandedSpecIds(specs, changeScope) : [];

  const exactRelatedCapIds = new Set<string>();
  const broadRelatedCapIds = new Set<string>();

  if (changeScope.active && changeScope.touchedSpecs.length > 0) {
    for (const edge of edges) {
      const fromTouched = touchedByCapId.get(edge.from);
      const toTouched = touchedByCapId.get(edge.to);
      if (fromTouched && !toTouched) {
        broadRelatedCapIds.add(edge.to);
        if (edgeMatchesTouchedReqs(edge, new Set(fromTouched.touchedReqIds))) {
          exactRelatedCapIds.add(edge.to);
        }
      } else if (toTouched && !fromTouched) {
        broadRelatedCapIds.add(edge.from);
        if (edgeMatchesTouchedReqs(edge, new Set(toTouched.touchedReqIds))) {
          exactRelatedCapIds.add(edge.from);
        }
      }
    }
  }

  const effectiveRelatedMode: RelatedSpecsMode =
    opts.relatedMode ??
    (opts.includeRelated ? (exactRelatedCapIds.size > 0 ? 'exact' : 'broad') : 'none');

  const relatedCapIds = new Set<string>();
  if (isScoped) {
    if (effectiveRelatedMode === 'exact') {
      for (const id of exactRelatedCapIds) relatedCapIds.add(id);
    } else if (effectiveRelatedMode === 'broad') {
      for (const id of broadRelatedCapIds) relatedCapIds.add(id);
    }
  }

  const visibleSpecs = isScoped
    ? specs.filter((s) => touchedByCapId.has(s.id) || relatedCapIds.has(s.id))
    : [...specs];

  return {
    isScoped,
    visibleSpecs,
    touchedByCapId,
    exactRelatedCapIds,
    broadRelatedCapIds,
    relatedCapIds,
    autoExpandedCapIds,
  };
}

export function filterDocRulesForChangeScope(
  rules: readonly SpecRuleItem[],
  touchedSpec: StudioTouchedSpec | null,
  filterMode: DocRuleFilterMode,
): DocRulesChangeFilterResult {
  const touchedSet = new Set(touchedSpec?.touchedReqIds ?? []);
  if (filterMode === 'changed' && touchedSet.size > 0) {
    const visibleRules = rules.filter((r) => r.reqId !== null && touchedSet.has(r.reqId));
    return {
      visibleRules,
      hiddenUnchangedCount: Math.max(0, rules.length - visibleRules.length),
    };
  }
  if (filterMode === 'doc') {
    const visibleRules = rules.filter((r) => r.hardness === 'doc');
    return {
      visibleRules,
      hiddenUnchangedCount: 0,
    };
  }
  return {
    visibleRules: [...rules],
    hiddenUnchangedCount: 0,
  };
}
