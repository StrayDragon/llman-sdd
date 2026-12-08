import { describe, expect, test } from 'bun:test';

import { renderMermaidToHumanAscii } from '@llman-sdd/core';

import { runCli as spawnCli } from '../helpers/spawn.ts';

const runCli = (extra: string[]) => spawnCli(['graph', '--scope', 'active', ...extra]);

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

  test('renderMermaidToHumanAscii handles single, multi-subgraph, missing classDef, and empty graphs', () => {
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
      '    subgraph sg1["Active"]',
      '        a["task-a"]',
      '        b["task-b"]',
      '        a -->|depends on| b',
      '    end',
      '    subgraph sg2["Active"]',
      '        c["task-c"]',
      '    end',
    ]);
    expect(subgraphs).toInclude('task-a');
    expect(subgraphs).toInclude('task-b');
    expect(subgraphs).toInclude('task-c');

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
