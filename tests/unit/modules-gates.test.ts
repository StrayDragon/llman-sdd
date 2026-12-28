import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { initGitRepo, runCli } from '../helpers/spawn.ts';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function makeRepo(modulesYaml: string): string {
  const root = mkdtempSync(join(tmpdir(), 'llman-modules-gates-'));
  roots.push(root);
  initGitRepo(root, 'main');
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(
    join(root, 'llmanspec', 'config.yaml'),
    `schema: spec-driven\nlocale: zh-Hans\n${modulesYaml}`,
  );
  return root;
}

function seedSpec(root: string, capability: string): void {
  writeFileSync(
    join(root, 'llmanspec', 'specs', `${capability}.feature`),
    `# language: zh-CN\n# purpose: p\n\n功能: ${capability}\n\n  @req:r1\n  规则: 示例规则\n    系统 MUST x。\n`,
  );
}

function seedChange(root: string, id: string): void {
  const dir = join(root, 'llmanspec', 'changes', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'proposal.md'),
    '---\ndepends_on: []\ntitle: 示例变更\n---\n\n## Why\nx\n',
  );
}

describe('写命令对已关闭可选配置硬拒绝', () => {
  test('spec new：specs 关闭时非零退出并指引 modules', () => {
    const root = makeRepo('modules:\n  specs: false\n');
    const res = runCli(['spec', 'new', 'demo'], root);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('modules');
    expect(res.stderr).toContain('规格 (specs)');
  });

  test('change new：changes 关闭时非零退出', () => {
    const root = makeRepo('modules:\n  changes: false\n');
    const res = runCli(['change', 'new', 'demo-change'], root);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('modules');
  });

  test('glossary init：glossary 关闭时非零退出', () => {
    const root = makeRepo('modules:\n  glossary: false\n');
    const res = runCli(['glossary', 'init'], root);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('modules');
  });

  test('theorem add：theorems 关闭时在 TTY 校验前拒绝', () => {
    const root = makeRepo('modules:\n  theorems: false\n');
    const res = runCli(['theorem', 'add'], root);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('modules');
  });
});

describe('显式读命令照存量执行并打 NOTE', () => {
  test('glossary list：glossary 关闭时 NOTE 且退出 0', () => {
    const root = makeRepo('modules:\n  glossary: false\n');
    const res = runCli(['glossary', 'list'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('[NOTE]');
    expect(res.stderr).toContain('术语表 (glossary)');
  });

  test('theorem list：theorems 关闭时 NOTE', () => {
    const root = makeRepo('modules:\n  theorems: false\n');
    const res = runCli(['theorem', 'list'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('[NOTE]');
    expect(res.stderr).toContain('项目定理 (theorems)');
  });

  test('list（changes）：changes 关闭时 NOTE', () => {
    const root = makeRepo('modules:\n  changes: false\n');
    const res = runCli(['list'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('[NOTE]');
    expect(res.stderr).toContain('变更 (changes)');
  });

  test('show 规格：specs 关闭时 NOTE', () => {
    const root = makeRepo('modules:\n  specs: false\n');
    seedSpec(root, 'sample');
    const res = runCli(['show', 'sample', '--output', 'human'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('[NOTE]');
    expect(res.stderr).toContain('规格 (specs)');
  });

  test('graph：changes 关闭时 NOTE', () => {
    const root = makeRepo('modules:\n  changes: false\n');
    const res = runCli(['graph'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('[NOTE]');
    expect(res.stderr).toContain('变更 (changes)');
  });
});

describe('聚合校验存量漂移与单 item 消歧', () => {
  test('theorems/glossary 关闭且有存量：--all 各恰一行 WARNING 且退出 0', () => {
    const root = makeRepo('modules:\n  theorems: false\n  glossary: false\n');
    mkdirSync(join(root, 'llmanspec', 'theorems'), { recursive: true });
    writeFileSync(join(root, 'llmanspec', 'theorems', 't1.yaml'), 'id: t1\n');
    mkdirSync(join(root, 'llmanspec', 'glossary'), { recursive: true });
    writeFileSync(join(root, 'llmanspec', 'glossary', 'core.yaml'), 'terms: []\n');
    spawnSync('git', ['add', '-A'], { cwd: root });
    spawnSync('git', ['commit', '-qm', 'seed'], { cwd: root });
    const res = runCli(['validate', '--all'], root);
    expect(res.status).toBe(0);
    const theoremWarnings = res.stderr
      .split('\n')
      .filter((l) => l.includes('[WARNING]') && l.includes('theorems'));
    const glossaryWarnings = res.stderr
      .split('\n')
      .filter((l) => l.includes('[WARNING]') && l.includes('glossary'));
    expect(theoremWarnings).toHaveLength(1);
    expect(glossaryWarnings).toHaveLength(1);
  });

  test('单 item id 碰撞且 specs 关闭：跳过规格命中直达 change', () => {
    const root = makeRepo('modules:\n  specs: false\n');
    seedSpec(root, 'foo');
    seedChange(root, 'foo');
    const res = runCli(['validate', 'foo'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('跳过规格命中');
    const out = `${res.stdout}${res.stderr}`;
    expect(out).toContain('foo');
  });

  test('被忽略的 specs 段键名出现在加载期 WARNING', () => {
    const root = makeRepo('modules:\n  specs: false\nspecs:\n  check_command: "bun test"\n');
    const res = runCli(['validate', '--all'], root);
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('check_command');
    expect(res.stderr).toContain('modules.specs 为 false');
  });
});
