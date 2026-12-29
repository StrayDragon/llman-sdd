import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  formatCliHint,
  hintForChangeNew,
  hintForChangeStart,
  hintForGlossaryNotFound,
  hintForInitNext,
  hintForStudioDiagnostic,
  hintForTheoremCheckFailure,
  hintForTheoremListCompact,
  hintForValidateCheckPass,
  hintForValidationIssue,
  renderTheoremIndexTable,
  renderTheoremViolationBlock,
  shouldEmitCliHint,
  toTheoremIndexRow,
  type TheoremEntry,
} from '@llman-sdd/core';

import { runCli } from '../helpers/spawn.ts';

const SAMPLE_THEOREM: TheoremEntry = {
  id: 'core-zero-io',
  title: '核心域零副作用与零墙钟',
  statement: 'packages/core/src/** 不得直接导入 node:*。',
  rationale: '保证核心域纯算法确定性可测。',
  severity: 'hard',
  status: 'active',
  scope: ['packages/core/src/**'],
  tags: ['architecture', 'purity'],
  filePath: 'llmanspec/theorems/architecture/core-zero-io.yaml',
};

const ADVISORY_THEOREM: TheoremEntry = {
  id: 'legacy-note',
  title: 'A\\|B\r换行标题',
  statement: '建议保持接口简洁。',
  rationale: '',
  severity: 'advisory',
  status: 'deprecated',
  tags: [],
  filePath: 'llmanspec/theorems/legacy-note.yaml',
};

describe('JIT contextual hints (cli r203)', () => {
  test('shouldEmitCliHint blocks json and compact-json, allows human and toon', () => {
    expect(shouldEmitCliHint('json')).toBe(false);
    expect(shouldEmitCliHint('compact-json')).toBe(false);
    expect(shouldEmitCliHint('human')).toBe(true);
    expect(shouldEmitCliHint('toon')).toBe(true);
  });

  test('change new and change start produce unified Chinese [hint] next lines', () => {
    const newHint = formatCliHint(hintForChangeNew('demo-feat'));
    expect(newHint).toStartWith('[hint] next: ');
    expect(newHint).toContain('llman-sdd theorem list');
    expect(newHint).toContain('llman-sdd change start demo-feat');
    expect(newHint).not.toContain('\n');

    const startHint = formatCliHint(hintForChangeStart('demo-feat', { harnessConfigured: true }));
    expect(startHint).toStartWith('[hint] next: ');
    expect(startHint).toContain('llman-sdd validate demo-feat --check --strict');
    expect(startHint).not.toContain('\n');

    const adaptiveHint = formatCliHint(
      hintForChangeStart('demo-feat', { harnessConfigured: false }),
    );
    expect(adaptiveHint).toContain('llman-sdd validate --all --strict');
    expect(adaptiveHint).toContain('llman-sdd validate --anchors --strict');
    expect(adaptiveHint).toContain('specs.anchors.enabled');
    expect(adaptiveHint).not.toContain('--check --strict');

    const noTheoremsNewHint = formatCliHint(
      hintForChangeNew('demo-feat', { theoremsEnabled: false }),
    );
    expect(noTheoremsNewHint).not.toContain('theorem list');
    expect(noTheoremsNewHint).toContain('change start demo-feat');

    const noSpecsStartHint = formatCliHint(
      hintForChangeStart('demo-feat', { harnessConfigured: false, specsEnabled: false }),
    );
    expect(noSpecsStartHint).not.toContain('llmanspec/specs/**');
    expect(noSpecsStartHint).not.toContain('specs.anchors.enabled');
    expect(noSpecsStartHint).toContain('llman-sdd validate --all --strict');

    expect(hintForInitNext({ specsEnabled: false }).text).not.toContain('specs.check_command');
  });

  test('validate --check pass and theorem hints use [hint] prefix', () => {
    const defaultHint = formatCliHint(hintForValidateCheckPass());
    expect(defaultHint).toStartWith('[hint] next: ');
    expect(defaultHint).toContain('llman-sdd-review');
    expect(defaultHint).toContain('ask');

    const fileHint = formatCliHint(hintForValidateCheckPass('file'));
    expect(fileHint).toContain('file');

    const listHint = formatCliHint(hintForTheoremListCompact());
    expect(listHint).toStartWith('[hint] next: ');
    expect(listHint).toContain('--full');

    const checkFailHint = formatCliHint(hintForTheoremCheckFailure());
    expect(checkFailHint).toStartWith('[hint] fix: ');
    expect(checkFailHint).toContain('llmanspec/theorems/');
  });

  test('studio diagnostic and validation issue hints match known codes and return null otherwise', () => {
    for (const code of ['E1', 'E2', 'E3', 'E4', 'W1', 'W2', 'F1', 'F2', 'F3', 'F4', 'N6', 'A1']) {
      expect(hintForStudioDiagnostic(code)?.kind).toBe('fix');
    }
    expect(hintForStudioDiagnostic('F3')?.text).toContain('判断');
    expect(hintForStudioDiagnostic('UNKNOWN_CODE')).toBeNull();

    expect(hintForInitNext().text).toContain('llmanspec/AGENTS.md');
    expect(hintForTheoremCheckFailure().text).toContain('theorem edit');
    expect(hintForGlossaryNotFound('x').text).toContain('glossary init');

    expect(hintForValidationIssue('missing # purpose: header')?.kind).toBe('fix');
    expect(hintForValidationIssue('N6 exit label mismatch')?.text).toContain('N6');
    expect(hintForValidationIssue('A1 缺少 人类说明')?.text).toContain('A1');
    expect(hintForValidationIssue('2 unchecked tasks remain')?.kind).toBe('fix');
    expect(hintForValidationIssue('depends_on references unknown change: foo')?.text).toContain(
      'changes_deferred',
    );
    expect(hintForValidationIssue('concurrent spec overlap on a.feature')?.text).toContain(
      'restack <id> --onto',
    );
    expect(hintForValidationIssue('some unrelated error')).toBeNull();
  });
});

describe('Theorem compact index & violation formatting', () => {
  test('toTheoremIndexRow omits bulky fields and optionally carries status', () => {
    const row = toTheoremIndexRow(SAMPLE_THEOREM);
    expect(row).toEqual({
      id: 'core-zero-io',
      severity: 'hard',
      scope: ['packages/core/src/**'],
      tags: ['architecture', 'purity'],
      title: '核心域零副作用与零墙钟',
      filePath: 'llmanspec/theorems/architecture/core-zero-io.yaml',
    });
    expect('statement' in row).toBe(false);
    expect('rationale' in row).toBe(false);
    expect('status' in row).toBe(false);

    const withStatus = toTheoremIndexRow(ADVISORY_THEOREM, { includeStatus: true });
    expect(withStatus.status).toBe('deprecated');
    expect(withStatus.scope).toEqual([]);
  });

  test('renderTheoremIndexTable handles default columns, status column, empty scope/tags, and GFM escaping', () => {
    const table = renderTheoremIndexTable([SAMPLE_THEOREM]);
    expect(table).toContain('| id | 严重度 | 作用域 | 标签 | 标题 | 文件 |');
    expect(table).toContain(
      '| core-zero-io | hard | packages/core/src/** | architecture,purity | 核心域零副作用与零墙钟 | llmanspec/theorems/architecture/core-zero-io.yaml |',
    );

    const tableWithStatus = renderTheoremIndexTable([ADVISORY_THEOREM], { includeStatus: true });
    expect(tableWithStatus).toContain('| id | 严重度 | 状态 | 作用域 | 标签 | 标题 | 文件 |');
    expect(tableWithStatus).toContain(
      '| legacy-note | advisory | deprecated | * | - | A\\\\\\|B 换行标题 | llmanspec/theorems/legacy-note.yaml |',
    );
  });

  test('renderTheoremViolationBlock formats hard vs advisory and omits empty rationale', () => {
    const hardBlock = renderTheoremViolationBlock(SAMPLE_THEOREM, 'verify failed with exit 1');
    expect(hardBlock).toContain('[违背硬项目定理: core-zero-io]');
    expect(hardBlock).toContain('规则：packages/core/src/**');
    expect(hardBlock).toContain('依据：保证核心域纯算法确定性可测。');
    expect(hardBlock).toContain('详情：verify failed with exit 1');

    const advisoryBlock = renderTheoremViolationBlock(
      ADVISORY_THEOREM,
      'verify failed with exit 1',
    );
    expect(advisoryBlock).toContain('[违背项目定理: legacy-note]');
    expect(advisoryBlock).not.toContain('依据：');
  });
});

function makeTheoremWorkspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'llman-theorem-cli-'));
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(root, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\nlocale: zh-Hans\n');
  writeFileSync(
    join(root, 'llmanspec', 'theorems', 'active-rule.yaml'),
    [
      'id: active-rule',
      'title: 活跃硬定理',
      'statement: 禁止绕过校验。',
      'rationale: 保护核心不变量。',
      'severity: hard',
      'status: active',
      'scope:',
      '  - src/**',
      'tags:',
      '  - safety',
      'verify:',
      '  command: node -e "process.exit(1)"',
      '  timeout_sec: 10',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(root, 'llmanspec', 'theorems', 'old-rule.yaml'),
    [
      'id: old-rule',
      'title: 已废弃定理',
      'statement: 旧规则。',
      'rationale: 已由新架构取代。',
      'severity: advisory',
      'status: deprecated',
      'tags: []',
      '',
    ].join('\n'),
  );
  return root;
}

describe('theorem CLI compact list, --full, and violation Error-as-Prompt', () => {
  test('theorem list compact vs --full vs --include-deprecated across json/human/empty', () => {
    const root = makeTheoremWorkspace();
    try {
      const compactJson = runCli(['theorem', 'list', '--json', '--directory', root], root);
      expect(compactJson.status).toBe(0);
      expect(compactJson.stderr).toBe('');
      const compactPayload = JSON.parse(compactJson.stdout) as {
        items: Array<Record<string, unknown>>;
      };
      expect(compactPayload.items).toHaveLength(1);
      expect(compactPayload.items[0]?.['id']).toBe('active-rule');
      expect('statement' in (compactPayload.items[0] ?? {})).toBe(false);
      expect('status' in (compactPayload.items[0] ?? {})).toBe(false);

      const fullJson = runCli(['theorem', 'list', '--full', '--json', '--directory', root], root);
      expect(fullJson.status).toBe(0);
      expect(fullJson.stderr).toBe('');
      const fullPayload = JSON.parse(fullJson.stdout) as { items: Array<Record<string, unknown>> };
      expect(fullPayload.items[0]?.['statement']).toBe('禁止绕过校验。');
      expect(fullPayload.items[0]?.['rationale']).toBe('保护核心不变量。');

      const humanCompact = runCli(
        ['theorem', 'list', '--output', 'human', '--directory', root],
        root,
      );
      expect(humanCompact.status).toBe(0);
      expect(humanCompact.stdout).toContain('| id | 严重度 | 作用域 | 标签 | 标题 | 文件 |');
      expect(humanCompact.stdout).toContain('| active-rule | hard | src/** | safety |');
      expect(humanCompact.stderr).toContain('[hint] next:');

      const humanDeprecated = runCli(
        ['theorem', 'list', '--include-deprecated', '--output', 'human', '--directory', root],
        root,
      );
      expect(humanDeprecated.status).toBe(0);
      expect(humanDeprecated.stdout).toContain(
        '| id | 严重度 | 状态 | 作用域 | 标签 | 标题 | 文件 |',
      );
      expect(humanDeprecated.stdout).toContain('| old-rule | advisory | deprecated |');

      const humanFull = runCli(
        [
          'theorem',
          'list',
          '--full',
          '--include-deprecated',
          '--output',
          'human',
          '--directory',
          root,
        ],
        root,
      );
      expect(humanFull.status).toBe(0);
      expect(humanFull.stdout).toContain('状态：active');
      expect(humanFull.stdout).toContain('状态：deprecated');
      expect(humanFull.stderr).not.toContain('[hint]');

      const emptyHuman = runCli(
        ['theorem', 'list', '--tag', 'nonexistent', '--output', 'human', '--directory', root],
        root,
      );
      expect(emptyHuman.status).toBe(0);
      expect(emptyHuman.stderr).not.toContain('[hint]');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('theorem check emits violation block and [hint] fix only on verify/deny-changes failures and stays pure in json', () => {
    const root = makeTheoremWorkspace();
    const emptyRoot = mkdtempSync(join(tmpdir(), 'llman-theorem-empty-'));
    try {
      mkdirSync(join(emptyRoot, 'llmanspec'), { recursive: true });
      writeFileSync(
        join(emptyRoot, 'llmanspec', 'config.yaml'),
        'schema: spec-driven\nlocale: zh-Hans\n',
      );

      const verifyFail = runCli(
        ['theorem', 'check', '--run-verify', '--output', 'human', '--directory', root],
        root,
      );
      expect(verifyFail.status).not.toBe(0);
      expect(verifyFail.stderr).toContain('[违背硬项目定理: active-rule]');
      expect(verifyFail.stderr).toContain('规则：禁止绕过校验。');
      expect(verifyFail.stderr).toContain('[hint] fix:');

      const verifyFailJson = runCli(
        ['theorem', 'check', '--run-verify', '--json', '--directory', root],
        root,
      );
      expect(verifyFailJson.status).not.toBe(0);
      expect(JSON.parse(verifyFailJson.stdout)).toMatchObject({ ok: false });
      expect(verifyFailJson.stderr).not.toContain('[hint]');

      const strictEmpty = runCli(
        ['theorem', 'check', '--strict', '--output', 'human', '--directory', emptyRoot],
        emptyRoot,
      );
      expect(strictEmpty.status).toBe(0);
      expect(strictEmpty.stderr).not.toContain('[hint]');

      const requireMissing = runCli(
        ['theorem', 'check', '--require-theorems', '--output', 'human', '--directory', emptyRoot],
        emptyRoot,
      );
      expect(requireMissing.status).not.toBe(0);
      expect(requireMissing.stderr).not.toContain('[违背硬项目定理');
      expect(requireMissing.stderr).toContain('[hint] fix:');
      expect(requireMissing.stderr).toContain('theorem doctor');
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(emptyRoot, { recursive: true, force: true });
    }
  });
});
