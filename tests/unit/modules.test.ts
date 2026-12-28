import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  disabledModuleIds,
  skillCandidates,
  enabledModuleIds,
  loadConfig,
  loadConfigDetail,
  renderConfigOverview,
  resolveModules,
} from '@llman-sdd/core';

import { runCli } from '../helpers/spawn.ts';

const MINIMAL = 'schema: spec-driven\nlocale: zh-Hans\n';

describe('resolveModules', () => {
  test('absent config and absent modules section default to all enabled', () => {
    expect(resolveModules(null)).toEqual({
      specs: true,
      changes: true,
      glossary: true,
      theorems: true,
    });
    expect(resolveModules(loadConfig(MINIMAL))).toEqual({
      specs: true,
      changes: true,
      glossary: true,
      theorems: true,
    });
  });

  test('explicit false disables only that surface; undeclared stays enabled', () => {
    const cfg = loadConfig(`${MINIMAL}modules:\n  specs: false\n  theorems: false\n`);
    const resolved = resolveModules(cfg);
    expect(resolved).toEqual({ specs: false, changes: true, glossary: true, theorems: false });
    expect(enabledModuleIds(resolved)).toEqual(['changes', 'glossary']);
    expect(disabledModuleIds(resolved)).toEqual(['specs', 'theorems']);
  });

  test('empty modules section is equivalent to all enabled', () => {
    const cfg = loadConfig(`${MINIMAL}modules: {}\n`);
    expect(enabledModuleIds(resolveModules(cfg))).toEqual([
      'specs',
      'changes',
      'glossary',
      'theorems',
    ]);
  });

  test('non-boolean module value fails config loading naming the key', () => {
    expect(() => loadConfig(`${MINIMAL}modules:\n  specs: "off"\n`)).toThrow(/modules\/specs/);
  });
});

describe('loadConfigDetail module flags', () => {
  test('unknown module keys are reported and stripped', () => {
    const detail = loadConfigDetail(`${MINIMAL}modules:\n  bogus: true\n  specs: false\n`);
    expect(detail.unknownModuleKeys).toEqual(['bogus']);
    expect(detail.config.modules).toEqual({ specs: false });
  });

  test('specs segment ignored flag only when modules.specs is false with a segment', () => {
    expect(
      loadConfigDetail(`${MINIMAL}modules:\n  specs: false\nspecs:\n  check_command: "bun test"\n`)
        .specsSegmentIgnored,
    ).toBe(true);
    expect(
      loadConfigDetail(`${MINIMAL}specs:\n  check_command: "bun test"\n`).specsSegmentIgnored,
    ).toBe(false);
    expect(loadConfigDetail(`${MINIMAL}modules:\n  specs: false\n`).specsSegmentIgnored).toBe(
      false,
    );
  });
});

describe('renderConfigOverview modules line', () => {
  test('absent modules section reports the all-enabled default', () => {
    const lines = renderConfigOverview(MINIMAL);
    expect(lines).toHaveLength(5);
    expect(lines[4]).toContain('可选模块配置 (modules)：全部启用（缺省）');
  });

  test('partial modules section lists effective enabled surfaces', () => {
    const lines = renderConfigOverview(
      `${MINIMAL}modules:\n  glossary: false\n  theorems: false\n`,
    );
    expect(lines[4]).toContain('specs、changes');
    expect(lines[4]).not.toContain('glossary');
  });

  test('all-disabled modules section reports none enabled', () => {
    const lines = renderConfigOverview(
      `${MINIMAL}modules:\n  specs: false\n  changes: false\n  glossary: false\n  theorems: false\n`,
    );
    expect(lines[4]).toContain('无（全部关闭）');
  });
});

describe('skillCandidates by modules (r234)', () => {
  test('decision table rows', () => {
    const cfg = (m: string) => loadConfig(`${MINIMAL}modules:\n${m}`);
    expect(skillCandidates(cfg('  specs: false\n  changes: false\n'))).toEqual([
      'llman-sdd-review',
    ]);
    expect(skillCandidates(cfg('  specs: false\n'))).toEqual([
      'llman-sdd-change',
      'llman-sdd-review',
      'llman-sdd-autopilot',
    ]);
    expect(skillCandidates(cfg('  changes: false\n'))).toEqual([
      'llman-sdd-specs',
      'llman-sdd-studio',
      'llman-sdd-review',
    ]);
    expect(skillCandidates(loadConfig(MINIMAL))).toEqual([
      'llman-sdd-specs',
      'llman-sdd-studio',
      'llman-sdd-change',
      'llman-sdd-review',
      'llman-sdd-autopilot',
    ]);
  });
});

describe('init shaping by modules (r232/r233/r236)', () => {
  test('disabled specs/changes are not created; enabled glossary/theorems are built; pointer lists enabled set', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-modules-init-'));
    try {
      mkdirSync(join(root, 'llmanspec'), { recursive: true });
      writeFileSync(
        join(root, 'llmanspec', 'config.yaml'),
        `${MINIMAL}modules:\n  specs: false\n  changes: false\n`,
      );
      expect(runCli(['init'], root).status).toBe(0);
      expect(existsSync(join(root, 'llmanspec', 'specs'))).toBe(false);
      expect(existsSync(join(root, 'llmanspec', 'changes'))).toBe(false);
      expect(existsSync(join(root, 'llmanspec', 'glossary', 'AGENTS.md'))).toBe(true);
      expect(existsSync(join(root, 'llmanspec', 'theorems', 'AGENTS.md'))).toBe(true);
      const skills = readdirSync(join(root, '.agents', 'skills')).toSorted();
      expect(skills).toEqual(['llman-sdd-review']);
      const pointer = readFileSync(join(root, 'AGENTS.md'), 'utf8');
      expect(pointer).toContain('已启用的可选模块配置：glossary、theorems');
      expect(runCli(['init', '--check'], root).status).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
