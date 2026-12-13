import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { renderMermaidToHumanAscii } from '@llman-sdd/core';

import { runCli as spawnCli } from '../helpers/spawn.ts';

const runCli = (extra: string[], cwd?: string) =>
  spawnCli(['graph', '--scope', 'active', ...extra], cwd);

function makeGraphWorkspace(
  active: Record<string, string[]>,
  deferred: Record<string, string[]> = {},
): string {
  const root = mkdtempSync(join(tmpdir(), 'llman-graph-test-'));
  mkdirSync(join(root, 'llmanspec'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  for (const [id, deps] of Object.entries(active)) {
    const dir = join(root, 'llmanspec', 'changes', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'proposal.md'),
      `---\ndepends_on: [${deps.join(', ')}]\ntitle: ${id}\n---\n\n## Why\nx\n`,
    );
  }
  for (const [id, deps] of Object.entries(deferred)) {
    const dir = join(root, 'llmanspec', 'changes_deferred', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'proposal.md'),
      `---\ndepends_on: [${deps.join(', ')}]\ntitle: ${id}\n---\n\n## Why\nx\n`,
    );
  }
  return root;
}

describe('graph --format (mermaid only)', () => {
  test('mermaid default unchanged', () => {
    const m = runCli([]);
    expect(m.status).toBe(0);
    expect(m.stdout).toInclude('flowchart TD');
  });
  test('non-mermaid formats rejected with exit 2', () => {
    for (const format of ['json', 'toon', 'dot']) {
      const r = runCli(['--format', format]);
      expect(r.status).toBe(2);
      expect(r.stderr).toInclude('unsupported --format');
      expect(r.stderr).toInclude('mermaid only');
    }
  });
});

describe('graph --output code|human (r217)', () => {
  test('--output code matches default mermaid output byte-for-byte', () => {
    const def = runCli([]);
    const code = runCli(['--output', 'code']);
    expect(code.status).toBe(0);
    expect(code.stdout).toBe(def.stdout);
  });

  test('--output human renders terminal box art for active changes', () => {
    const human = runCli(['--output', 'human']);
    expect(human.status).toBe(0);
    expect(human.stdout).not.toInclude('flowchart TD');
    expect(human.stdout).toMatch(/[┌┐└┘─│]/u);
  });

  test('unsupported --output values fail with exit 2', () => {
    for (const mode of ['json', 'toon', 'svg', 'compact-json']) {
      const r = runCli(['--output', mode]);
      expect(r.status).toBe(2);
      expect(r.stderr).toInclude('unsupported --output');
      expect(r.stderr).toInclude('code or human only');
    }
  });

  test('renderMermaidToHumanAscii handles single, multi-subgraph, deferred, missing, and empty graphs', () => {
    const single = renderMermaidToHumanAscii([
      'flowchart TD',
      '    alpha["alpha"]',
      '    beta["beta"]',
      '    alpha -->|depends on| beta',
    ]);
    expect(single).toInclude('alpha');
    expect(single).toInclude('beta');
    expect(single).toInclude('depends on');

    const subgraphs = renderMermaidToHumanAscii([
      'flowchart TD',
      '    subgraph sg1["活跃"]',
      '        a["task-a"]',
      '        b["task-b"]',
      '        a -->|依赖| b',
      '    end',
      '    subgraph sg2["延后"]',
      '        c["task-c [延后]"]:::deferred',
      '    end',
      '    classDef deferred fill:#f1f3f5,stroke:#6c757d,stroke-dasharray: 5 5,color:#495057',
    ]);
    expect(subgraphs).toInclude('task-a');
    expect(subgraphs).toInclude('task-b');
    expect(subgraphs).toInclude('task-c [延后]');
    expect(subgraphs).not.toInclude('classDef');

    const missing = renderMermaidToHumanAscii([
      'flowchart TD',
      '    child["child"]',
      '    ghost["ghost ⚠ missing"]:::missing',
      '    child -->|depends on| ghost',
      '    classDef missing fill:#f8d7da,stroke:#dc3545,color:#333',
    ]);
    expect(missing).toInclude('child');
    expect(missing).toInclude('ghost ⚠ missing');
    expect(missing).not.toInclude('classDef');

    const empty = renderMermaidToHumanAscii([
      'flowchart TD',
      `    empty["No changes in scope 'active'"]`,
    ]);
    expect(empty).toInclude("No changes in scope 'active'");
  });
});

describe('graph --scope deferred|all and --check cycle detection (issue #10)', () => {
  test('CLI renders active, deferred, and all scopes with deferred styles and human labels', () => {
    const root = makeGraphWorkspace(
      { 'act-main': ['def-sub'] },
      { 'def-sub': ['ghost-ref'], 'def-idle': [] },
    );

    const active = spawnCli(['graph', '--scope', 'active', '--depth', '0'], root);
    expect(active.status).toBe(0);
    expect(active.stdout).toInclude('act_main["act-main"]');
    expect(active.stdout).not.toInclude('def_sub');

    const deferred = spawnCli(['graph', '--scope', 'deferred'], root);
    expect(deferred.status).toBe(0);
    expect(deferred.stdout).toInclude('def_sub["def-sub [延后]"]:::deferred');
    expect(deferred.stdout).toInclude('ghost_ref["ghost-ref ⚠ 缺失"]:::missing');
    expect(deferred.stdout).toInclude(
      'classDef deferred fill:#f1f3f5,stroke:#6c757d,stroke-dasharray: 5 5,color:#495057',
    );

    const all = spawnCli(['graph', '--scope', 'all'], root);
    expect(all.status).toBe(0);
    expect(all.stdout).toInclude('act_main -->|依赖| def_sub');
    expect(all.stdout).toInclude('def_sub -->|依赖| ghost_ref');

    const human = spawnCli(['graph', '--scope', 'all', '--output', 'human'], root);
    expect(human.status).toBe(0);
    expect(human.stdout).toInclude('def-sub [延后]');
    expect(human.stdout).toInclude('def-idle [延后]');
    expect(human.stdout).toMatch(/[┌┐└┘─│]/u);
    expect(human.stdout).not.toInclude('classDef');
  });

  test('--check exits 0 without cycles, non-zero with cycle path, and default warns on stderr', () => {
    const acyclic = makeGraphWorkspace({ 'a-one': ['b-two'], 'b-two': [] });
    const ok = spawnCli(['graph', '--check'], acyclic);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toInclude('flowchart TD');
    expect(ok.stderr).toBe('');

    const cyclic = makeGraphWorkspace({ 'a-cyc': ['b-cyc'] }, { 'b-cyc': ['a-cyc'] });
    const warn = spawnCli(['graph', '--scope', 'all'], cyclic);
    expect(warn.status).toBe(0);
    expect(warn.stdout).toInclude('flowchart TD');
    expect(warn.stderr).toInclude('[WARNING]');
    expect(warn.stderr).toInclude('a-cyc -> b-cyc -> a-cyc');

    const fail = spawnCli(['graph', '--scope', 'all', '--check'], cyclic);
    expect(fail.status).not.toBe(0);
    expect(fail.stderr).toInclude('a-cyc -> b-cyc -> a-cyc');
  });
});
