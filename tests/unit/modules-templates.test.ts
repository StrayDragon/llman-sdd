import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  buildTemplateVars,
  loadUnitRegistry,
  renderTemplate,
  type SddConfig,
} from '../../packages/core/src/index.ts';

const TEMPLATES_ROOT = join(import.meta.dirname, '..', '..', 'packages', 'core', 'templates');
const io = {
  exists: (p: string): boolean => {
    try {
      readFileSync(p);
      return true;
    } catch {
      return false;
    }
  },
  readText: (p: string): string => readFileSync(p, 'utf8'),
};
const units = loadUnitRegistry(io as never, TEMPLATES_ROOT, ['zh-Hans']);

function configWith(modules: Record<string, boolean>): SddConfig {
  return { schema: 'spec-driven', locale: 'zh-Hans', modules } as unknown as SddConfig;
}

function render(rel: string, modules: Record<string, boolean>): string {
  const vars = buildTemplateVars(configWith(modules), '0.14.0');
  return renderTemplate(readFileSync(join(TEMPLATES_ROOT, rel), 'utf8'), units, vars);
}

const ALL_ON: Record<string, boolean> = {};
const GT_ONLY: Record<string, boolean> = { specs: false, changes: false };
const NO_THEOREMS: Record<string, boolean> = { theorems: false, glossary: false };

describe('stub 片段按可选模块配置显隐', () => {
  test('仅 glossary+theorems 时规格分流与默认分支禁写规格条消失', () => {
    const rendered = render('zh-Hans/llmanspec-agents-stub.md', GT_ONLY);
    expect(rendered).toContain('项目定理（人类维护，只读）');
    expect(rendered).not.toContain('核对 `specs/`');
    expect(rendered).toContain('显式术语记号');
    expect(rendered).not.toContain('默认分支禁写规格');
  });

  test('全开时关键片段齐备', () => {
    const rendered = render('zh-Hans/llmanspec-agents-stub.md', ALL_ON);
    expect(rendered).toContain('默认分支禁写规格');
    expect(rendered).toContain('显式术语记号');
    expect(rendered).toContain('内置术语词扩展');
  });
});

describe('技能模板片段按可选模块配置显隐', () => {
  test('specs 技能：theorems/glossary 关闭时对应预检句消失，内置术语查询保留', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-specs/SKILL.md', NO_THEOREMS);
    expect(rendered).not.toContain('llman-sdd theorem list');
    expect(rendered).not.toContain('glossary list --include-builtin');
    expect(rendered).toContain('glossary show');
  });

  test('change 技能：theorems 关闭时定理预检整节消失', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-change/SKILL.md', NO_THEOREMS);
    expect(rendered).not.toContain('规划前先查定理');
    expect(rendered).not.toContain('theorem check --deny-changes');
    expect(rendered).toContain('先对齐规格再实现');
  });

  test('change 技能：specs 关闭时规格对齐步骤与 specs 门禁句消失', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-change/SKILL.md', GT_ONLY);
    expect(rendered).not.toContain('先对齐规格再实现');
    expect(rendered).not.toContain('specs.landed');
    expect(rendered).toContain('validate --all --strict');
  });

  test('review 技能：theorems 关闭时定理核查命令与侧面标题消失', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-review/SKILL.md', NO_THEOREMS);
    expect(rendered).not.toContain('theorem check --deny-changes');
    expect(rendered).not.toContain('theorem list --full');
    expect(rendered).toContain('多侧面独立审查');
  });

  test('review 技能：specs 关闭时 verify_prompt 节消失且门禁口径回退聚合', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-review/SKILL.md', GT_ONLY);
    expect(rendered).not.toContain('项目附加核验要求');
    expect(rendered).toContain('validate --all --strict');
  });

  test('autopilot 技能：theorems 关闭时定理预检命令消失', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-autopilot/SKILL.md', NO_THEOREMS);
    expect(rendered).not.toContain('theorem list');
    expect(rendered).toContain('validate --changes');
  });

  test('studio 技能：theorems 关闭时拒绝契约改走通用口径', () => {
    const rendered = render('zh-Hans/skills/llman-sdd-studio/SKILL.md', NO_THEOREMS);
    expect(rendered).not.toContain('修订与项目定理冲突');
    expect(rendered).toContain('已启用可选配置约束');
  });
});
