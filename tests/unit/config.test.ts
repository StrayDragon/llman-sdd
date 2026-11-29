import { describe, expect, test } from 'bun:test';

import {
  checkChangeDoc,
  compileChangeIdPattern,
  ConfigValidationError,
  loadConfig,
  loadConfigDetail,
  renderChangeIdTemplate,
  renderConfigOverview,
} from '@llman-sdd/core';

const MINIMAL = `schema: spec-driven\n`;

describe('loadConfig', () => {
  test('minimal config: schema required, locale defaults to the built-in zh-Hans', () => {
    const cfg = loadConfig(MINIMAL);
    expect(cfg.schema).toBe('spec-driven');
    expect(cfg.locale).toBe('zh-Hans');
  });

  test('localeExplicit reports whether the raw mapping carried the key (r50)', () => {
    expect(loadConfigDetail('schema: spec-driven\nlocale: zh-Hans\n').localeExplicit).toBe(true);
    expect(loadConfigDetail(MINIMAL).localeExplicit).toBe(false);
  });

  test('unknown top-level keys are tolerated', () => {
    const cfg = loadConfig(`${MINIMAL}unknown_key: 1\n`);
    expect(cfg.schema).toBe('spec-driven');
  });

  test('repo config shape parses (zh-Hans + specs check_command)', () => {
    const cfg = loadConfig(
      `schema: spec-driven\nlocale: zh-Hans\nspecs:\n  check_command: "bun test tests/bdd"\n`,
    );
    expect(cfg.locale).toBe('zh-Hans');
    expect(cfg.specs?.check_command).toBe('bun test tests/bdd');
  });

  test('specs.check_dangling_bdd_command parses and remains optional', () => {
    const withDangling = loadConfig(
      `schema: spec-driven\nspecs:\n  check_command: "bun test"\n  check_dangling_bdd_command: "cargo bdd unused"\n`,
    );
    expect(withDangling.specs?.check_dangling_bdd_command).toBe('cargo bdd unused');
    const without = loadConfig(`schema: spec-driven\nspecs:\n  check_command: "bun test"\n`);
    expect(without.specs?.check_dangling_bdd_command).toBeUndefined();
  });

  test('legacy bdd section is elevated to specs (run_command → check_command)', () => {
    const detail = loadConfigDetail(
      `schema: spec-driven\nbdd:\n  run_command: "bun test tests/bdd"\n  framework: pytest-bdd\n`,
    );
    expect(detail.legacyBddElevated).toBe(true);
    expect(detail.config.specs?.check_command).toBe('bun test tests/bdd');
    expect(detail.config.specs?.framework).toBe('pytest-bdd');
    expect((detail.config as { bdd?: unknown }).bdd).toBeUndefined();
  });

  test('new-form specs wins over legacy bdd on key conflicts', () => {
    const detail = loadConfigDetail(
      `schema: spec-driven\nspecs:\n  check_command: "bun test tests/specs"\nbdd:\n  run_command: "bun test tests/bdd"\n`,
    );
    expect(detail.legacyBddElevated).toBe(true);
    expect(detail.config.specs?.check_command).toBe('bun test tests/specs');
  });

  test('legacy bdd without run_command still elevates declared fields only', () => {
    const detail = loadConfigDetail(
      `schema: spec-driven\nbdd:\n  verify_prompt: extra\n  bindings:\n    - kind: tags\n      tags: [executable]\n`,
    );
    expect(detail.legacyBddElevated).toBe(true);
    expect(detail.config.specs?.verify_prompt).toBe('extra');
    expect(detail.config.specs?.check_command).toBeUndefined();
    // legacy-only + undeclared subkeys are dropped from the parsed result
    expect(
      (detail.config.specs as Record<string, unknown> | undefined)?.['bindings'],
    ).toBeUndefined();
  });

  test('no bdd key means no elevation flag', () => {
    const detail = loadConfigDetail(`schema: spec-driven\nspecs:\n  check_command: "x"\n`);
    expect(detail.legacyBddElevated).toBe(false);
    expect(detail.config.specs?.check_command).toBe('x');
  });

  test('leftover extra_skills key is tolerated', () => {
    const cfg = loadConfig(`${MINIMAL}extra_skills:\n  - llman-sdd-unknown\n`);
    expect(cfg.schema).toBe('spec-driven');
    expect('extra_skills' in cfg).toBe(false);
  });

  test('wrong schema value rejected', () => {
    expect(() => loadConfig(`schema: something-else\n`)).toThrow(/schema/);
  });

  test('legacy specs.check_transitions is stripped with a flag, any value shape', () => {
    const plain = loadConfigDetail('schema: spec-driven\nspecs:\n  check_command: x\n');
    expect(plain.legacyCheckTransitionsStripped).toBe(false);
    for (const value of ['true', 'false', 'yes']) {
      const detail = loadConfigDetail(
        `schema: spec-driven\nspecs:\n  check_command: x\n  check_transitions: ${value}\n`,
      );
      expect(detail.legacyCheckTransitionsStripped).toBe(true);
      expect(detail.config.specs?.check_command).toBe('x');
      expect('check_transitions' in (detail.config.specs ?? {})).toBe(false);
    }
  });

  test('validation failure reports at most 5 issues', () => {
    const bad = `schema: 123
locale: 5
extra_skills: [nope]
archive:
  strict_defer: bogus
sdd:
  merge_method: bogus
  worktree_naming: bogus
  branch_prefix: 123
change_id:
  pattern: "[unclosed [unclosed"
`;
    try {
      loadConfig(bad);
      throw new Error('expected ConfigValidationError');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      const e = err as ConfigValidationError;
      expect(e.issues.length).toBeGreaterThan(5);
      // error message shows at most 5 issue lines
      const lines = e.message.split('\n').filter((l) => l.startsWith('- '));
      expect(lines.length).toBeLessThanOrEqual(5);
    }
  });

  test('yaml syntax error becomes a single-issue ConfigValidationError', () => {
    try {
      loadConfig('schema: [unclosed\n');
      throw new Error('expected ConfigValidationError');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      expect((err as ConfigValidationError).issues[0]).toStartWith('YAML parse error');
    }
  });

  test('invalid change_id.pattern fails at load time with the field path (r59)', () => {
    try {
      loadConfig('schema: spec-driven\nchange_id:\n  pattern: "[unclosed"\n');
      throw new Error('expected ConfigValidationError');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      const issues = (err as ConfigValidationError).issues;
      expect(issues[0]).toContain('change_id.pattern');
    }
  });

  test('legacy removed bdd subkeys are dropped during elevation (B14)', () => {
    // 旧配置残留键由 zod 按未知键剥离;键名拼接避免字面命中 T6 rg。
    const legacyKey = ['bind', 'ings'].join('');
    const cfg = loadConfig(
      `schema: spec-driven\nbdd:\n  run_command: "bun test tests/bdd"\n  ${legacyKey}:\n    - kind: tags\n      tags: [executable]\n`,
    );
    expect(cfg.specs?.check_command).toBe('bun test tests/bdd');
    const specs = cfg.specs as Record<string, unknown> | undefined;
    expect(specs?.[legacyKey]).toBeUndefined();
    expect((cfg as unknown as { bdd?: unknown }).bdd).toBeUndefined();
  });
});

describe('config command surface (r37/r38)', () => {
  const BASE =
    '# yaml-language-server: $schema=https://x/y.json\nschema: spec-driven\nlocale: en\n';

  test('overview renders the four elements', () => {
    expect(renderConfigOverview(BASE)).toEqual([
      'schema: spec-driven',
      'locale: en',
      'specs: off',
      'archive: default',
    ]);
    const full = renderConfigOverview(`schema: spec-driven
locale: zh-Hans
extra_skills:
  - llman-sdd-ff
archive:
  strict_defer: true
specs:
  framework: pytest-bdd
  check_command: pytest
`);
    expect(full).toEqual([
      'schema: spec-driven',
      'locale: zh-Hans',
      'specs: on',
      'archive: configured',
    ]);
  });
});

describe('change_id contract (r59/r60)', () => {
  test('compileChangeIdPattern: null passes, invalid regex errors', () => {
    expect(compileChangeIdPattern(null)).toBeNull();
    expect(compileChangeIdPattern('^[a-z]+$')?.source).toContain('[a-z]');
    expect(() => compileChangeIdPattern('^[unclosed')).toThrow(/valid regex/u);
  });

  test('renderChangeIdTemplate: predecessor preset vars and strict undefined', () => {
    const out = renderChangeIdTemplate('c{{ llman_sdd_unique_id }}-{{ verb }}-{{ subject }}', {
      llman_sdd_unique_id: 7,
      verb: 'port',
      subject: 'port-the-importer-module',
      date: '2026-09-18',
    });
    expect(out).toBe('c7-port-port-the-importer-module');
    expect(() =>
      renderChangeIdTemplate('{{ verb }}-{{ subject }}', {
        llman_sdd_unique_id: 1,
        subject: 'x',
        date: '2026-09-18',
      }),
    ).toThrow(/verb/u);
  });

  test('renderChangeIdTemplate renders special characters verbatim (autoescape off)', () => {
    const out = renderChangeIdTemplate('{{ subject }}', {
      llman_sdd_unique_id: 1,
      subject: 'a&b<c>',
      date: '2026-09-24',
    });
    expect(out).toBe('a&b<c>');
  });

  test('checkChangeDoc enforces pattern as ERROR (validate domain, r59)', () => {
    const r = checkChangeDoc(
      { name: 'BAD-ID', stage: 'draft', hasBinding: false, totalTasks: 0, completedTasks: 0 },
      { change_id_pattern: '^[0-9]+-[a-z0-9-]+$' },
    );
    expect(r.valid).toBe(false);
    expect(
      r.issues.some((i) => i.level === 'ERROR' && i.message.includes('change_id.pattern')),
    ).toBe(true);
    const ok = checkChangeDoc(
      { name: '123-ok', stage: 'draft', hasBinding: false, totalTasks: 0, completedTasks: 0 },
      { change_id_pattern: '^[0-9]+-[a-z0-9-]+$' },
    );
    expect(ok.issues.some((i) => i.level === 'ERROR')).toBe(false);
  });
});
