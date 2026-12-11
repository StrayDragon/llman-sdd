import type { GlossaryTerm } from './schema.ts';

export const BUILTIN_TERMS: readonly GlossaryTerm[] = [
  {
    "id": "spec-tag",
    "name": "[[规格标签]]",
    "summary": "specs/*.feature 中具解析语义的受控 @tag",
    "aliases": [
      "[[spec tag]]",
      "[[Spec Tag]]"
    ],
    "meaning": "绑定在 Gherkin .feature 规格文件上的受控 @tag 体系，驱动校验器、Studio 抽图与需求追溯； 目前下分 [[图谱标签]] 与 [[锚点标签]] 两类，未来非图类受控标签同样并列挂载于本概念下。",
    "not": [
      "不包含随手添加、无解析语义的普通自由分类 Gherkin tag"
    ],
    "anchors": [
      "llmanspec/specs/",
      "packages/core/src/spec/",
      "packages/core/src/validation/"
    ]
  },
  {
    "id": "graph-tag",
    "name": "[[图谱标签]]",
    "summary": "触发 Studio 抽图的白名单标签（@state/@flow 等）",
    "aliases": [
      "[[graph tag]]",
      "[[Graph Tag]]"
    ],
    "meaning": "属于 [[规格标签]] 的图谱建模子类，专指被 Studio 抽取为状态机、流程图、决策表或节点元信息表的白名单 tag： @state、@flow、@decision_table 与 @nodes；仅标记这些标签的 0 步场景大纲会被抽图。",
    "not": [
      "不包含 @req:rN 追溯锚点标签",
      "不包含带 假如/当/那么 步骤的可执行 BDD 场景"
    ],
    "anchors": [
      "llmanspec/specs/spec-graph-validation.feature",
      "packages/core/src/studio/",
      "packages/core/templates/zh-Hans/skills/llman-sdd-specs/"
    ]
  },
  {
    "id": "anchor-tag",
    "name": "[[锚点标签]]",
    "summary": "挂在规则上的唯一需求追溯标识 @req:rN",
    "aliases": [
      "[[anchor tag]]",
      "[[Anchor Tag]]",
      "[[需求锚点]]"
    ],
    "meaning": "属于 [[规格标签]] 的追溯子类，用于为每条高层行为规则赋予全仓唯一稳定编号（@req:rN）， 支撑 @nodes 的引用列子图下钻指针、@flow 的验证列追溯、代码漂移标注与提交 trailer 摘要。",
    "not": [
      "不触发 Studio 抽图（抽图由 [[图谱标签]] 负责）",
      "不是易碎的内部实现叶子文件路径"
    ],
    "anchors": [
      "llmanspec/specs/",
      "packages/core/src/spec/"
    ]
  }
];
