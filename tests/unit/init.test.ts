import { describe, expect, test } from 'bun:test';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveEffectiveLocale, updateFileWithMarkers } from '@llman-sdd/core';

import { initGitRepo, runCli } from '../helpers/spawn.ts';

/** Mirrors the real flow: renderTemplate trimEnds, so body has no trailing newline. */
const BODY = '# Managed Heading\n\nManaged body.';

describe('updateFileWithMarkers blank-line shape (formatter parity, 0.0.78)', () => {
  test('fresh file: exactly one blank line inside the block, final newline', () => {
    expect(updateFileWithMarkers('', BODY)).toBe(
      '<!-- LLMANSPEC:START -->\n\n# Managed Heading\n\nManaged body.\n<!-- LLMANSPEC:END -->\n',
    );
  });

  test('insert above existing content (Case B): blank line between END and content', () => {
    expect(updateFileWithMarkers('# My Project\n\nSome rules.\n', BODY)).toBe(
      '<!-- LLMANSPEC:START -->\n\n# Managed Heading\n\nManaged body.\n<!-- LLMANSPEC:END -->\n\n# My Project\n\nSome rules.\n',
    );
  });

  test('refresh a 0.2.x-era file (no blanks): both boundaries gain exactly one blank line', () => {
    const stale =
      '<!-- LLMANSPEC:START -->\n# Old body\n<!-- LLMANSPEC:END -->\n# My Project\n\nSome rules.\n';
    expect(updateFileWithMarkers(stale, BODY)).toBe(
      '<!-- LLMANSPEC:START -->\n\n# Managed Heading\n\nManaged body.\n<!-- LLMANSPEC:END -->\n\n# My Project\n\nSome rules.\n',
    );
  });

  test('refresh a 0.0.78-era file (blanks present): existing blanks are preserved', () => {
    const legacy =
      '<!-- LLMANSPEC:START -->\n\n# Old body\n\n<!-- LLMANSPEC:END -->\n\n# My Project\n\nSome rules.\n';
    expect(updateFileWithMarkers(legacy, BODY)).toBe(
      '<!-- LLMANSPEC:START -->\n\n# Managed Heading\n\nManaged body.\n<!-- LLMANSPEC:END -->\n\n# My Project\n\nSome rules.\n',
    );
  });

  test('END at EOF keeps its bare final newline (no trailing blank accumulation)', () => {
    const eof = '<!-- LLMANSPEC:START -->\n# Old\n<!-- LLMANSPEC:END -->\n';
    expect(updateFileWithMarkers(eof, BODY)).toBe(
      '<!-- LLMANSPEC:START -->\n\n# Managed Heading\n\nManaged body.\n<!-- LLMANSPEC:END -->\n',
    );
  });

  test('CRLF file: existing blank after END is preserved verbatim (no LF insertion)', () => {
    const crlf =
      '<!-- LLMANSPEC:START -->\r\n# Old\r\n<!-- LLMANSPEC:END -->\r\n\r\n# My Project\r\n';
    expect(updateFileWithMarkers(crlf, BODY).endsWith('\r\n\r\n# My Project\r\n')).toBe(true);
  });

  test('idempotent across shapes: repeated update produces byte-identical output', () => {
    const inputs = [
      '',
      '# My Project\n\nSome rules.\n',
      '<!-- LLMANSPEC:START -->\n# Old\n<!-- LLMANSPEC:END -->\n# Below\n',
      '<!-- LLMANSPEC:START -->\n\n# Old\n\n<!-- LLMANSPEC:END -->\n\n# Below\n',
      '<!-- LLMANSPEC:START -->\r\n# Old\r\n<!-- LLMANSPEC:END -->\r\n\r\n# Below\r\n',
      '<!-- LLMANSPEC:START -->\n# Old\n<!-- LLMANSPEC:END -->\n',
    ];
    for (const input of inputs) {
      const once = updateFileWithMarkers(input, BODY);
      expect(updateFileWithMarkers(once, BODY)).toBe(once);
    }
  });
});

describe('init managed-block output (CLI end-to-end)', () => {
  const runInit = (root: string, args: string[]) => runCli(['init', ...args], root);

  test('root AGENTS.md without markers gains the slim pointer block and keeps user text (r233)', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initblank-'));
    writeFileSync(join(root, 'AGENTS.md'), '# My Project\n\nSome rules.\n');
    expect(runInit(root, ['--lang', 'zh-Hans']).status).toBe(0);
    const rootAgents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    expect(rootAgents).toContain('<!-- LLMANSPEC:START -->');
    expect(rootAgents).toContain('已启用的可选模块配置');
    expect(rootAgents.endsWith('# My Project\n\nSome rules.\n')).toBe(true);
    expect(readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain('LLMANSPEC:START');
  });

  test('init replaces a legacy root managed block with the slim pointer and keeps the suffix (r233)', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initupd-'));
    const legacy =
      '<!-- LLMANSPEC:START -->\n\n# 旧标题\n\n<!-- LLMANSPEC:END -->\n\n# My Project\n\nSome rules.\n';
    writeFileSync(join(root, 'AGENTS.md'), legacy);
    expect(runInit(root, ['--lang', 'zh-Hans']).status).toBe(0);
    const afterUpdate = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    expect(afterUpdate).toContain('<!-- LLMANSPEC:START -->');
    expect(afterUpdate).not.toContain('旧标题');
    expect(afterUpdate).toContain('# My Project\n');
    expect(runInit(root, ['--update', '--lang', 'zh-Hans']).status).toBe(0);
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe(afterUpdate);
  });
});

describe('init specs/.gitkeep idempotence (r19)', () => {
  const runInit = (root: string, args: string[]) => runCli(['init', ...args], root);

  test('fresh init creates .gitkeep in an empty specs directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initgitkeep-fresh-'));
    expect(runInit(root, ['--lang', 'zh-Hans']).status).toBe(0);
    expect(existsSync(join(root, 'llmanspec', 'specs', '.gitkeep'))).toBe(true);
  });

  test('update creates .gitkeep when an existing specs directory is empty', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initgitkeep-empty-update-'));
    mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\nlocale: zh-Hans\n');
    const gitkeep = join(root, 'llmanspec', 'specs', '.gitkeep');

    expect(runInit(root, ['--update']).status).toBe(0);
    expect(existsSync(gitkeep)).toBe(true);
  });

  test('update does not recreate .gitkeep in a non-empty specs directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initgitkeep-update-'));
    expect(runInit(root, []).status).toBe(0);
    const gitkeep = join(root, 'llmanspec', 'specs', '.gitkeep');
    const spec = join(root, 'llmanspec', 'specs', 'demo.feature');
    const content = '# language: zh-CN\n# purpose: demo\n\n功能: demo\n';
    rmSync(gitkeep);
    writeFileSync(spec, content);

    expect(runInit(root, ['--update']).status).toBe(0);
    expect(existsSync(gitkeep)).toBe(false);
    expect(readFileSync(spec, 'utf8')).toBe(content);

    expect(runInit(root, ['--update']).status).toBe(0);
    expect(existsSync(gitkeep)).toBe(false);
    expect(readFileSync(spec, 'utf8')).toBe(content);
  });
});

describe('init --update does not bake specs.verify_prompt (r19/r70)', () => {
  const runInit = (root: string, args: string[]) => runCli(['init', ...args], root);

  test('changing or deleting verify_prompt leaves no stale command in the review skill', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initprompt-'));
    mkdirSync(join(root, 'llmanspec'), { recursive: true });
    const configPath = join(root, 'llmanspec', 'config.yaml');
    const writePrompt = (prompt: string) => {
      writeFileSync(
        configPath,
        `schema: spec-driven\nlocale: zh-Hans\nspecs:\n  verify_prompt: "${prompt}"\n`,
      );
    };
    writePrompt('bun test ghost-old-command');
    expect(runInit(root, []).status).toBe(0);

    const reviewPath = join(root, '.agents', 'skills', 'llman-sdd-review', 'SKILL.md');
    const before = readFileSync(reviewPath, 'utf8');
    expect(before).not.toContain('ghost-old-command');

    writePrompt('bun test ghost-new-command');
    expect(runInit(root, ['--update']).status).toBe(0);
    const afterChange = readFileSync(reviewPath, 'utf8');
    expect(afterChange).not.toContain('ghost-old-command');
    expect(afterChange).not.toContain('ghost-new-command');
    expect(afterChange).toBe(before);

    writeFileSync(configPath, 'schema: spec-driven\nlocale: zh-Hans\n');
    expect(runInit(root, ['--update']).status).toBe(0);
    expect(readFileSync(reviewPath, 'utf8')).toBe(before);
  });
});

describe('init CLI compat (r49/r50)', () => {
  test('init into missing nested subdirectory creates it (via CLI contract)', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initpath-'));
    const target = join(root, 'sub', 'proj');
    const proc = runCli(['init', 'sub/proj', '--lang', 'zh-Hans'], root);
    expect(proc.status).toBe(0);
    expect(existsSync(join(target, 'llmanspec', 'config.yaml'))).toBe(true);
    expect(existsSync(join(target, 'llmanspec', 'AGENTS.md'))).toBe(true);
  });

  test('--lang and --locale are exclusive aliases', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-initlang-'));
    const both = runCli(['init', '--locale', 'en', '--lang', 'zh-Hans'], root);
    expect(both.status).not.toBe(0);
    const alias = runCli(['init', '--lang', 'zh-Hans'], root);
    expect(alias.status).toBe(0);
    const config = readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8');
    expect(config).toContain('zh-Hans');
  });
});

describe('init per-root skills policy (r93)', () => {
  const runInit = (root: string, args: string[]) => runCli(['init', ...args], root);
  const makeMultiRootRepo = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'llman-mrinit-'));
    initGitRepo(root);
    return root;
  };

  test('sub-root init writes blocks but no .agents/skills; --skills opts in', () => {
    const root = makeMultiRootRepo();
    mkdirSync(join(root, 'packages', 'tui'), { recursive: true });
    const sub = join(root, 'packages', 'tui');
    expect(runInit(sub, []).status).toBe(0);
    expect(existsSync(join(sub, 'llmanspec', 'config.yaml'))).toBe(true);
    expect(readFileSync(join(sub, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain('LLMANSPEC:START');
    expect(existsSync(join(sub, 'AGENTS.md'))).toBe(true);
    expect(readFileSync(join(sub, 'AGENTS.md'), 'utf8')).toContain('已启用的可选模块配置');
    expect(existsSync(join(root, 'AGENTS.md'))).toBe(false);
    expect(existsSync(join(sub, '.agents', 'skills'))).toBe(false);
    expect(runInit(sub, ['--skills']).status).toBe(0);
    expect(existsSync(join(sub, '.agents', 'skills'))).toBe(true);
  });

  test('repo-root init always injects skills; --update sweeps sub-root blocks', () => {
    const root = makeMultiRootRepo();
    mkdirSync(join(root, 'packages', 'tui', 'llmanspec'), { recursive: true });
    writeFileSync(
      join(root, 'packages', 'tui', 'llmanspec', 'config.yaml'),
      'schema: spec-driven\n',
    );
    writeFileSync(join(root, 'packages', 'tui', 'AGENTS.md'), '# TUI notes\n');
    expect(runInit(root, ['--update']).status).toBe(0);
    expect(existsSync(join(root, '.agents', 'skills'))).toBe(true);
    const swept = readFileSync(join(root, 'packages', 'tui', 'AGENTS.md'), 'utf8');
    expect(swept).toContain('<!-- LLMANSPEC:START -->');
    expect(swept.endsWith('# TUI notes\n')).toBe(true);
    expect(readFileSync(join(root, 'packages', 'tui', 'llmanspec', 'AGENTS.md'), 'utf8')).toContain(
      'LLMANSPEC:START',
    );
  });
});

describe('init effective-locale precedence (r50)', () => {
  const runInit = (root: string, args: string[]): SpawnSyncReturns<string> =>
    runCli(['init', ...args], root);
  const seedZhWorkspace = (prefix: string): string => {
    const root = mkdtempSync(join(tmpdir(), prefix));
    expect(runInit(root, ['--locale', 'zh-Hans']).status).toBe(0);
    return root;
  };
  const stripLocaleKey = (root: string): void => {
    const cfg = join(root, 'llmanspec', 'config.yaml');
    writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/^locale:.*\n/mu, ''));
  };

  test('resolveEffectiveLocale: explicit config key > option > built-in floor', () => {
    expect(
      resolveEffectiveLocale({
        configLocale: 'zh-Hans',
        configLocaleExplicit: true,
        optionLocale: 'en',
      }),
    ).toBe('zh-Hans');
    expect(
      resolveEffectiveLocale({
        configLocale: 'zh-Hans',
        configLocaleExplicit: false,
        optionLocale: 'zh-Hans',
      }),
    ).toBe('zh-Hans');
    expect(resolveEffectiveLocale({ configLocale: 'zh-Hans', configLocaleExplicit: false })).toBe(
      'zh-Hans',
    );
  });

  test('update: explicit config locale wins over --locale, no warning', () => {
    const root = seedZhWorkspace('llman-locprec-');
    expect(readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain(
      '最高优先级：项目定理（人类维护，只读）',
    );
    expect(runInit(root, ['--update', '--locale', 'en']).status).toBe(0);
    expect(readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain(
      '最高优先级：项目定理（人类维护，只读）',
    );
    expect(readFileSync(join(root, 'llmanspec', 'config.yaml'), 'utf8')).toContain(
      'locale: zh-Hans',
    );
  });

  test('update: missing locale key falls back to the option and warns', () => {
    const root = seedZhWorkspace('llman-locwarn-');
    stripLocaleKey(root);
    const proc = runInit(root, ['--update', '--locale', 'zh-Hans']);
    expect(proc.status).toBe(0);
    expect(proc.stderr).toContain('WARNING');
    expect(proc.stderr).toContain("'zh-Hans'");
    expect(readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain(
      '最高优先级：项目定理（人类维护，只读）',
    );
  });

  test('update: missing key without option falls back to the built-in zh-Hans and warns', () => {
    const root = seedZhWorkspace('llman-locfloor-');
    stripLocaleKey(root);
    const proc = runInit(root, ['--update']);
    expect(proc.status).toBe(0);
    expect(proc.stderr).toContain('WARNING');
    expect(proc.stderr).toContain("'zh-Hans'");
    expect(readFileSync(join(root, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain(
      '最高优先级：项目定理（人类维护，只读）',
    );
  });
});

describe('init new-instance warning (r106)', () => {
  const runInit = (root: string, args: string[]): SpawnSyncReturns<string> =>
    runCli(['init', ...args], root);

  test('init in a sub-root under an existing instance warns with its path', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-newinst-'));
    initGitRepo(root);
    expect(runInit(root, []).status).toBe(0);
    mkdirSync(join(root, 'packages', 'tui'), { recursive: true });
    const proc = runInit(join(root, 'packages', 'tui'), []);
    expect(proc.status).toBe(0);
    expect(proc.stderr).toContain('WARNING');
    expect(proc.stderr).toContain(root);
    expect(existsSync(join(root, 'packages', 'tui', 'llmanspec', 'config.yaml'))).toBe(true);
  });

  test('init in a fresh workspace emits no instance warning', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-freshws-'));
    const proc = runInit(root, []);
    expect(proc.status).toBe(0);
    expect(proc.stderr).not.toContain('WARNING');
  });
});

describe('init sub-root skips the uncomment config patch (r206)', () => {
  const runInit = (root: string, args: string[]): SpawnSyncReturns<string> =>
    runCli(['init', ...args], root);

  test('init in a sub-root leaves its .uncomment.toml untouched', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-subroot-uncomment-'));
    initGitRepo(root);
    expect(runInit(root, []).status).toBe(0);
    const sub = join(root, 'packages', 'sub');
    mkdirSync(sub, { recursive: true });
    const config = '[global]\npreserve_patterns = ["@llmanspec:"]\n';
    writeFileSync(join(sub, '.uncomment.toml'), config);
    const proc = runInit(sub, []);
    expect(proc.status).toBe(0);
    expect(readFileSync(join(sub, '.uncomment.toml'), 'utf8')).toBe(config);
    expect(`${proc.stdout}${proc.stderr}`).not.toContain('patched');
  });
});
