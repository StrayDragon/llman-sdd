import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

import {
  TEMPLATES_ROOT,
  buildTemplateVars,
  enforceEthicsGovernance,
  loadConfig,
  loadSkillTemplates,
  localeFallbacks,
  normalizeLocale,
  renderTemplate,
  renderWithUnits,
  skillCandidates,
} from '@llman-sdd/core';

describe('renderTemplate (nunjucks adapter)', () => {
  test('undefined variables render empty (Lenient)', () => {
    expect(renderTemplate('a={{ nope }}', new Map(), {})).toBe('a=');
  });

  test('string globals substitute', () => {
    expect(renderTemplate('v={{ llman_version }}', new Map(), { llman_version: '0.1.0' })).toBe(
      'v=0.1.0',
    );
  });

  test('single trailing newline of source is stripped (keep_trailing_newline=false)', () => {
    expect(renderTemplate('x\n', new Map(), {})).toBe('x');
    expect(renderWithUnits('x\n', new Map(), {})).toBe('x');
  });

  test('unit() expands recursively; missing id errors; depth capped', () => {
    const units = new Map([
      ['a', 'A{{ unit("b") }}'],
      ['b', 'B'],
    ]);
    expect(renderTemplate('{{ unit("a") }}', units, {})).toBe('AB');
    expect(() => renderTemplate('{{ unit("nope") }}', units, {})).toThrow(/missing template unit/);

    const cyclic = new Map([['x', 'X{{ unit("x") }}']]);
    expect(() => renderTemplate('{{ unit("x") }}', cyclic, {})).toThrow(/nesting exceeded/);
  });

  test('product trailing whitespace is trimmed', () => {
    expect(renderTemplate('x  \n\n', new Map(), {})).toBe('x');
  });
});

describe('locale chain', () => {
  test('normalizeLocale mappings', () => {
    expect(normalizeLocale('zh-Hans')).toBe('zh-Hans');
    expect(normalizeLocale('zh-CN')).toBe('zh-Hans');
    expect(normalizeLocale('zh')).toBe('zh-Hans');
    expect(normalizeLocale('en_US')).toBe('zh-Hans');
    expect(normalizeLocale('fr')).toBe('zh-Hans');
    expect(normalizeLocale('')).toBe('zh-Hans');
  });
  test('fallback chain is normalized → language part → zh-Hans, deduped', () => {
    expect(localeFallbacks('zh-Hans')).toEqual(['zh-Hans', 'zh']);
    expect(localeFallbacks('en')).toEqual(['zh-Hans', 'zh']);
    expect(localeFallbacks('fr')).toEqual(['zh-Hans', 'zh']);
  });
});

describe('buildTemplateVars', () => {
  test('specs and review handoff vars', () => {
    const cfg = loadConfig(
      `schema: spec-driven\nspecs:\n  framework: ""\n  check_command: bun test\nreview:\n  handoff_mode: file\n  handoff_file: .llman-sdd/custom.md\n`,
    );
    const vars = buildTemplateVars(cfg, '0.12.2');
    expect(vars['llman_version']).toBe('0.12.2');
    expect(vars['specs_enabled']).toBe('true');
    expect(vars['review_handoff_mode']).toBe('file');
    expect(vars['review_handoff_file']).toBe('.llman-sdd/custom.md');
  });

  test('specs.verify_prompt is never baked into template variables (r70)', () => {
    const cfg = loadConfig(
      'schema: spec-driven\nspecs:\n  verify_prompt: bun test ghost-old-command\n',
    );
    const vars = buildTemplateVars(cfg, '0.12.2');
    expect(vars['specs_verify_prompt']).toBeUndefined();
  });
});

describe('review skill reads specs.verify_prompt directly (r70)', () => {
  test('render never contains the configured command text and instructs a direct config read', () => {
    const cfg = loadConfig(
      'schema: spec-driven\nspecs:\n  verify_prompt: bun test ghost-old-command\n',
    );
    const io = {
      exists: (path: string) => existsSync(path),
      readText: (path: string) => readFileSync(path, 'utf8'),
    };
    const skills = loadSkillTemplates(io, TEMPLATES_ROOT, cfg, buildTemplateVars(cfg, '0.12.2'));
    const review = skills.find((skill) => skill.name === 'llman-sdd-review');
    expect(review).toBeDefined();
    expect(review?.content).not.toContain('ghost-old-command');
    expect(review?.content).toContain('specs.verify_prompt');
  });
});

describe('skills', () => {
  test('candidates are every built-in domain skill package', () => {
    const base = loadConfig(`schema: spec-driven\n`);
    expect(skillCandidates(base)).toEqual([
      'llman-sdd-specs',
      'llman-sdd-studio',
      'llman-sdd-change',
      'llman-sdd-review',
      'llman-sdd-autopilot',
    ]);
  });

  test('ethics gate rejects products missing governance keys', () => {
    expect(() =>
      enforceEthicsGovernance([{ name: 'llman-sdd-x', content: 'no keys here', files: [] }]),
    ).toThrow(/ethics.risk_level/);
    const complete = ETHICS_SAMPLE;
    expect(() =>
      enforceEthicsGovernance([{ name: 'llman-sdd-x', content: complete, files: [] }]),
    ).not.toThrow();
  });
});

const ETHICS_SAMPLE = `ethics.risk_level: low
ethics.prohibited_actions: none
ethics.required_evidence: evidence
ethics.refusal_contract: refuse
ethics.escalation_policy: ask
`;
