import { describe, expect, test } from 'bun:test';

import {
  buildTemplateVars,
  enforceEthicsGovernance,
  loadConfig,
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
  test('specs vars and every optional skill flag', () => {
    const cfg = loadConfig(
      `schema: spec-driven\nextra_skills:\n  - llman-sdd-arch-review\nspecs:\n  framework: ""\n  check_command: bun test\n`,
    );
    const vars = buildTemplateVars(cfg, '9.9.9');
    expect(vars['llman_version']).toBe('9.9.9');
    expect(vars['specs_enabled']).toBe('true');
    expect(vars['extra_skill_arch_review']).toBe('true');
    expect(vars['extra_skill_continue']).toBe('true');
  });
});

describe('skills', () => {
  test('candidates are every built-in skill', () => {
    const base = loadConfig(`schema: spec-driven\n`);
    expect(skillCandidates(base)).toHaveLength(21);
    expect(skillCandidates(base)).toContain('llman-sdd-continue.md');
    expect(skillCandidates(base)).toContain('llman-sdd-research.md');
    expect(skillCandidates(base)).toContain('llman-sdd-studio-drift.md');
    expect(skillCandidates(base)).toContain('llman-sdd-studio-onboard.md');
    expect(skillCandidates(base)).toContain('llman-sdd-studio-collab.md');
    expect(skillCandidates(base)).toContain('llman-sdd-specs-structure.md');
    expect(skillCandidates(base)).toContain('llman-sdd-specs-doctor.md');
  });

  test('ethics gate rejects products missing governance keys', () => {
    expect(() => enforceEthicsGovernance([{ name: 'x.md', content: 'no keys here' }])).toThrow(
      /ethics.risk_level/,
    );
    const complete = ETHICS_SAMPLE;
    expect(() => enforceEthicsGovernance([{ name: 'x.md', content: complete }])).not.toThrow();
  });
});

const ETHICS_SAMPLE = `ethics.risk_level: low
ethics.prohibited_actions: none
ethics.required_evidence: evidence
ethics.refusal_contract: refuse
ethics.escalation_policy: ask
`;
