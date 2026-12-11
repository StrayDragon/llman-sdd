/**
 * Builtin glossary SSOT (glossary-builtin r219): llman-sdd's own open terms,
 * shipped read-only with the CLI. Terms are generated from the repository
 * glossary (`llmanspec/glossary/sdd.yaml`); tag membership derives from
 * DIALECT_TAGS and display order from a per-tag rank map; column families
 * derive from TRANSITIONS_INTROSPECTION in the guidance renderer.
 * Pure data, zero IO.
 */
import { DIALECT_TAGS, type DialectTag } from '../validation/xstateTransitions.ts';
import { BUILTIN_TERMS } from './builtin-terms.generated.ts';
import { GlossaryDocumentSchema, type GlossaryDocument, type GlossaryEntry } from './schema.ts';
import { findGlossaryTerm } from './validate.ts';

export const BUILTIN_GLOSSARY_DOMAIN = 'llman-sdd';
export const BUILTIN_GLOSSARY_FILE_PATH = '(builtin) llman-sdd';

/** Editorial scenario/notes/boundary for one whitelist tag; membership is owned by DIALECT_TAGS. */
export interface BuiltinTagGuidance {
  readonly tag: DialectTag;
  readonly scenario: string;
  readonly notes: string;
  readonly boundary: string;
  /** Fixed column wording for tags without a fixed column family (decision_table). */
  readonly columns?: {
    readonly required: readonly string[];
    readonly optional: readonly string[];
  };
}

type TagGuidanceFields = Omit<BuiltinTagGuidance, 'tag'>;

/** Rank map is exhaustive over DialectTag, so a new whitelist tag must be classified. */
const TAG_GUIDANCE: Record<DialectTag, TagGuidanceFields> = {
  state: {
    scenario: '有限状态机（状态 + 触发事件 + 迁移目标）',
    notes: '适合生命周期、协议状态流转；E4 拒绝无终态循环，循环流程用 @flow',
    boundary: '0 步；E1–E4',
  },
  flow: {
    scenario: '业务主流程、分支与汇聚',
    notes: '适合端到端流程与决策分支',
    boundary: '0 步；E1–E3，F3/F4 告警，跳过 E4',
  },
  decision_table: {
    scenario: '多条件组合到单一结论的规则矩阵',
    notes:
      '适合权限矩阵、路由表、定级规则；仅 ≥2 个条件列组合才用（D1 至少 2 列 × 2 行），单输入→单输出用普通规则与可执行场景',
    boundary: '0 步；D1/D2',
    columns: { required: ['无固定列名；≥2 列，末列即结论'], optional: [] },
  },
  nodes: {
    scenario: '为图中节点补充类型、引用、执行方与说明',
    notes: '配合 @flow/@state 增强可读性与分层下钻',
    boundary: '0 步；N1–N6，A1 告警；不作边表',
  },
};

const DISPLAY_RANK: Record<DialectTag, number> = {
  state: 0,
  flow: 1,
  decision_table: 2,
  nodes: 3,
};

/** Tag set comes from DIALECT_TAGS; this array only fixes display order. */
export const BUILTIN_TAG_DISPLAY_ORDER: readonly DialectTag[] = [...DIALECT_TAGS].toSorted(
  (a, b) => DISPLAY_RANK[a] - DISPLAY_RANK[b],
);

export const BUILTIN_TAG_GUIDANCE: readonly BuiltinTagGuidance[] = BUILTIN_TAG_DISPLAY_ORDER.map(
  (tag) => ({ tag, ...TAG_GUIDANCE[tag] }),
);

export const BUILTIN_GLOSSARY: GlossaryDocument = GlossaryDocumentSchema.parse({
  domain: BUILTIN_GLOSSARY_DOMAIN,
  description: 'llman-sdd 自身开放术语（只读，随 CLI 分发）',
  terms: BUILTIN_TERMS,
});

/** Builtin terms as `GlossaryEntry` values (domain/filePath filled in). */
export function builtinGlossaryEntries(): GlossaryEntry[] {
  return BUILTIN_GLOSSARY.terms.map((term) => ({
    ...term,
    domain: BUILTIN_GLOSSARY.domain,
    filePath: BUILTIN_GLOSSARY_FILE_PATH,
  }));
}

/** Case-insensitive lookup over builtin terms by id/name/alias. */
export function findBuiltinGlossaryTerm(query: string): GlossaryEntry | null {
  return findGlossaryTerm(builtinGlossaryEntries(), query);
}

/** Tag literals in display order (e.g. `['@state', '@flow', ...]`). */
export function builtinTagLiterals(): string[] {
  return BUILTIN_TAG_DISPLAY_ORDER.map((tag) => `@${tag}`);
}
