import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decode } from '@toon-format/toon';

import { runCli as spawnCli } from '../helpers/spawn.ts';

const TMP_ROOTS: string[] = [];

const SPEC_BODY = (cap: string): string => `# language: zh-CN
# capability: ${cap}
# purpose: p
# scope: x/

功能: ${cap}

  @req:r1
  规则: 规则
    系统 MUST x

    场景: 验收
      假如 状态
      当 动作
      那么 结果
`;

function mkRepo(layout: 'flat' | 'dirstyle', cap: string): string {
  const root = mkdtempSync(join(tmpdir(), `llman-sdd-show-${layout}-`));
  TMP_ROOTS.push(root);
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\n');
  const specPath =
    layout === 'flat'
      ? join(root, 'llmanspec', 'specs', `${cap}.feature`)
      : join(root, 'llmanspec', 'specs', cap, `${cap}.feature`);
  mkdirSync(specPath.slice(0, specPath.lastIndexOf('/')), { recursive: true });
  writeFileSync(specPath, SPEC_BODY(cap));
  return root;
}

const runCli = (root: string, args: string[]) => spawnCli(args, root);

afterAll(() => {
  for (const root of TMP_ROOTS) rmSync(root, { recursive: true, force: true });
});

describe('show resolves specs in both layouts', () => {
  test('dir-style spec: default output is toon (toon-default-output)', () => {
    const root = mkRepo('dirstyle', 'agent-hooks');
    const res = runCli(root, ['show', 'agent-hooks']);
    expect(res.status).toBe(0);
    expect(res.stdout).not.toInclude('## Spec');
    const ir = decode(res.stdout) as { id: string; requirementCount: number };
    expect(ir.id).toBe('agent-hooks');
    expect(ir.requirementCount).toBe(1);
  });

  test('dir-style spec: --output human renders full text with morphology tail', () => {
    const root = mkRepo('dirstyle', 'agent-hooks');
    const res = runCli(root, ['show', 'agent-hooks', '--output', 'human']);
    expect(res.status).toBe(0);
    expect(res.stdout).toInclude('## 规格 (spec)');
    expect(res.stdout).toInclude('## 规格结构');
    expect(res.stdout).toInclude('功能: agent-hooks');
  });

  test('dir-style spec: --output json parses and ids the item', () => {
    const root = mkRepo('dirstyle', 'agent-hooks');
    const res = runCli(root, ['show', 'agent-hooks', '--output', 'json']);
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout) as { id: string; title: string };
    expect(parsed.id).toBe('agent-hooks');
    expect(parsed.title).toBe('agent-hooks');
  });

  test('dir-style spec: --type spec forced resolves and defaults to toon', () => {
    const root = mkRepo('dirstyle', 'agent-hooks');
    const res = runCli(root, ['show', 'agent-hooks', '--type', 'spec']);
    expect(res.status).toBe(0);
    expect(res.stdout).toInclude('id: agent-hooks');
  });

  test('missing item with --type spec: single-line spec not found, exit 1', () => {
    const root = mkRepo('dirstyle', 'agent-hooks');
    const res = runCli(root, ['show', 'no-such-cap', '--type', 'spec']);
    expect(res.status).toBe(1);
    expect(res.stderr.trim()).toStartWith('Error: spec not found: no-such-cap');
    expect(res.stderr).toInclude('Available:');
  });

  test('flat spec: default toon and human text both work', () => {
    const root = mkRepo('flat', 'loose-cap');
    const toon = runCli(root, ['show', 'loose-cap']);
    expect(toon.status).toBe(0);
    expect(toon.stdout).not.toInclude('## 规格 (spec)');
    expect(decode(toon.stdout)).toHaveProperty('id', 'loose-cap');
    const human = runCli(root, ['show', 'loose-cap', '--output', 'human']);
    expect(human.status).toBe(0);
    expect(human.stdout).toInclude('## 规格 (spec)');
    expect(human.stdout).toInclude('## 规格结构');
  });
});

describe('show does not misroute dir-style specs to change lookup', () => {
  test('no "change not found" for an existing dir-style spec id', () => {
    const root = mkRepo('dirstyle', 'agent-hooks');
    const res = runCli(root, ['show', 'agent-hooks']);
    expect(res.stderr).not.toInclude('change not found');
    expect(existsSync(join(root, 'llmanspec', 'specs', 'agent-hooks', 'agent-hooks.feature'))).toBe(
      true,
    );
  });
});
