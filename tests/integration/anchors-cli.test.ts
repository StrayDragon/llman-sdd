import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI_MAIN = resolve(import.meta.dir, '../../apps/cli/src/main.ts');

function runCli(cwd: string, args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [CLI_MAIN, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

function makeTempRepo(extraConfig = ''): string {
  const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-anchors-'));
  mkdirSync(join(dir, 'llmanspec/specs'), { recursive: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'llmanspec/config.yaml'),
    `schema: spec-driven\nlocale: zh-Hans\n${extraConfig}`,
    'utf8',
  );
  writeFileSync(
    join(dir, 'llmanspec/specs/demo.feature'),
    [
      '# language: zh-CN',
      '# purpose: demo spec',
      '',
      '功能: demo',
      '',
      '  @req:r1',
      '  规则: 示例规则',
      '    说明。',
      '',
      '    场景: 初始场景',
      '      假如 a',
      '      当 b',
      '      那么 c',
      '',
    ].join('\n'),
    'utf8',
  );
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'test'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
  return dir;
}

describe('CLI anchors end-to-end', () => {
  test('validate --anchors, spec add-scenario --emit-anchor, spec anchor add & sync', () => {
    const dir = makeTempRepo();
    try {
      const addSc = runCli(dir, [
        'spec',
        'add-scenario',
        'demo',
        'r1',
        '带空格 场景',
        '--when',
        '触发',
        '--then',
        '通过',
        '--emit-anchor',
      ]);
      expect(addSc.status).toBe(0);
      expect(addSc.stdout).toContain('@llmanspec:req:r1#"带空格 场景"');

      const snip = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--scene', '初始场景']);
      expect(snip.status).toBe(0);
      expect(snip.stdout.trim()).toBe('@llmanspec:req:r1#初始场景');

      writeFileSync(join(dir, 'src/demo.ts'), 'export const demo = 1;\n', 'utf8');
      const addFile1 = runCli(dir, [
        'spec',
        'anchor',
        'add',
        'r1',
        '--scene',
        '初始场景',
        '--file',
        'src/demo.ts',
      ]);
      expect(addFile1.status).toBe(0);
      expect(readFileSync(join(dir, 'src/demo.ts'), 'utf8')).toContain(
        '// @llmanspec:req:r1#初始场景',
      );
      const addFile2 = runCli(dir, [
        'spec',
        'anchor',
        'add',
        'r1',
        '--scene',
        '初始场景',
        '--file',
        'src/demo.ts',
      ]);
      expect(addFile2.status).toBe(0);
      expect(addFile2.stdout).toContain('零改动');

      const okVal = runCli(dir, ['validate', '--anchors', '--json']);
      expect(okVal.status).toBe(0);
      expect(JSON.parse(okVal.stdout).issues).toEqual([]);

      const updatedSpec = readFileSync(join(dir, 'llmanspec/specs/demo.feature'), 'utf8').replace(
        '场景: 初始场景',
        '场景: 重命名场景',
      );
      writeFileSync(join(dir, 'llmanspec/specs/demo.feature'), updatedSpec, 'utf8');

      const warnVal = runCli(dir, ['validate', '--anchors', '--json']);
      expect(warnVal.status).toBe(0);
      const warnJson = JSON.parse(warnVal.stdout);
      expect(warnJson.issues).toHaveLength(1);
      expect(warnJson.issues[0].reason).toBe('missing_scene');

      const strictVal = runCli(dir, ['validate', '--anchors', '--strict', '--json']);
      expect(strictVal.status).toBe(1);

      const ambSync = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--dry-run',
        '--json',
      ]);
      expect(ambSync.status).toBe(0);
      const ambJson = JSON.parse(ambSync.stdout);
      expect(ambJson.ambiguous).toHaveLength(1);
      expect(ambJson.rewrites).toHaveLength(0);

      const drySync = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--map',
        'r1#初始场景=重命名场景',
        '--dry-run',
        '--json',
      ]);
      expect(drySync.status).toBe(0);
      expect(JSON.parse(drySync.stdout).rewrites).toHaveLength(1);
      expect(readFileSync(join(dir, 'src/demo.ts'), 'utf8')).toContain(
        '// @llmanspec:req:r1#初始场景',
      );

      const realSync = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--map',
        'r1#初始场景=重命名场景',
      ]);
      expect(realSync.status).toBe(0);
      expect(readFileSync(join(dir, 'src/demo.ts'), 'utf8')).toContain(
        '// @llmanspec:req:r1#重命名场景',
      );

      const afterSyncVal = runCli(dir, ['validate', '--anchors', '--strict', '--json']);
      expect(afterSyncVal.status).toBe(0);
      expect(JSON.parse(afterSyncVal.stdout).issues).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('CLI anchors guardrails', () => {
  test('flag exclusivity, unsupported formats, invalid ref and workspace containment', () => {
    const dir = makeTempRepo();
    try {
      const both = runCli(dir, ['validate', '--anchors', '--check', '--output', 'human']);
      expect(both.status).toBe(2);
      expect(both.stderr).toContain('--anchors 仅支持全仓扫描');

      const allRoots = runCli(dir, ['validate', '--anchors', '--all-roots', '--output', 'human']);
      expect(allRoots.status).toBe(2);
      expect(allRoots.stderr).toContain('--anchors 仅支持全仓扫描');

      writeFileSync(join(dir, 'src/data.json'), '{"a": 1}\n', 'utf8');
      const jsonAdd = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', 'src/data.json']);
      expect(jsonAdd.status).toBe(1);
      expect(jsonAdd.stderr).toContain('不支持为该文件类型写入锚点');
      expect(readFileSync(join(dir, 'src/data.json'), 'utf8')).toBe('{"a": 1}\n');

      const badRef = runCli(dir, ['spec', 'anchor', 'sync', '--since', 'no-such-ref', '--dry-run']);
      expect(badRef.status).toBe(1);
      expect(badRef.stderr).toContain('无法读取 git 引用');
      expect(badRef.stderr).not.toContain('Command failed');

      const outside = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', '../outside.ts']);
      expect(outside.status).toBe(2);
      expect(outside.stderr).toContain('目标文件必须位于工作区内');

      mkdirSync(join(dir, 'src/dir'), { recursive: true });
      const dirTarget = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', 'src/dir']);
      expect(dirTarget.status).toBe(1);
      expect(dirTarget.stderr).toContain('目标不是可读文件');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('specs.anchors.enabled feeds validate --check JSON payload', () => {
    const dir = makeTempRepo('specs:\n  anchors:\n    enabled: true\n');
    try {
      writeFileSync(join(dir, 'src/demo.ts'), '// @llmanspec:req:r1#不存在场景\n', 'utf8');
      const res = runCli(dir, ['validate', '--check', '--json']);
      expect(res.status).toBe(0);
      const payload = JSON.parse(res.stdout);
      expect(payload.anchors).toBeDefined();
      expect(payload.anchors.issues).toHaveLength(1);
      expect(payload.anchors.issues[0].reason).toBe('missing_scene');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('atomic write preserves file mode and symlink targets', () => {
    const dir = makeTempRepo();
    try {
      const script = join(dir, 'src/run.sh');
      writeFileSync(script, '#!/bin/sh\necho hi\n', 'utf8');
      chmodSync(script, 0o755);
      const add = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', 'src/run.sh']);
      expect(add.status).toBe(0);
      expect(statSync(script).mode & 0o777).toBe(0o755);

      const real = join(dir, 'src/real.ts');
      writeFileSync(real, 'export const x = 1;\n', 'utf8');
      const link = join(dir, 'src/link.ts');
      symlinkSync(real, link);
      const linkAdd = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', 'src/link.ts']);
      expect(linkAdd.status).toBe(0);
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(readFileSync(real, 'utf8')).toContain('@llmanspec:req:r1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('symlink escaping the workspace is rejected', () => {
    const dir = makeTempRepo();
    const outside = join(tmpdir(), `llman-sdd-outside-${String(Date.now())}.ts`);
    writeFileSync(outside, 'export const x = 1;\n', 'utf8');
    try {
      symlinkSync(outside, join(dir, 'src/escape.ts'));
      const res = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', 'src/escape.ts']);
      expect(res.status).toBe(2);
      expect(res.stderr).toContain('符号链接');
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { force: true });
    }
  });

  test('unclosed markdown frontmatter is rejected', () => {
    const dir = makeTempRepo();
    try {
      writeFileSync(join(dir, 'src/doc.md'), '---\ntitle: t\n', 'utf8');
      const res = runCli(dir, ['spec', 'anchor', 'add', 'r1', '--file', 'src/doc.md']);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('frontmatter 未闭合');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('--anchors rejects any scoped flag', () => {
    const dir = makeTempRepo();
    try {
      const cases: string[][] = [
        ['validate', '--anchors', '--all'],
        ['validate', '--anchors', '--changes'],
        ['validate', '--anchors', '--specs'],
        ['validate', '--anchors', '--stage', 'design'],
        ['validate', '--anchors', '--type', 'spec'],
        ['validate', '--anchors', '--defer-spec-check'],
        ['validate', '--anchors', 'foo'],
      ];
      for (const args of cases) {
        const res = runCli(dir, [...args, '--output', 'human']);
        expect(res.status).toBe(2);
        expect(res.stderr).toContain('--anchors 仅支持全仓扫描');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('duplicate and empty --map are usage errors', () => {
    const dir = makeTempRepo();
    try {
      const dup = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--map',
        'r1#A=C',
        '--map',
        'r1#A=D',
        '--dry-run',
      ]);
      expect(dup.status).toBe(2);
      expect(dup.stderr).toContain('--map 冲突');

      const empty = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--map',
        'r1#=C',
        '--dry-run',
      ]);
      expect(empty.status).toBe(2);
      expect(empty.stderr).toContain('不能为空');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('unmatched --map is reported', () => {
    const dir = makeTempRepo();
    try {
      const res = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--map',
        'r1#不存在=新场景',
        '--dry-run',
        '--json',
      ]);
      expect(res.status).toBe(0);
      const payload = JSON.parse(res.stdout);
      expect(payload.unmatchedMaps).toHaveLength(1);
      expect(payload.unmatchedMaps[0].oldScene).toBe('不存在');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('markdown fenced examples do not count as anchors', () => {
    const dir = makeTempRepo();
    try {
      writeFileSync(
        join(dir, 'src/doc.md'),
        '```html\n<!-- @llmanspec:req:r999 -->\n```\n',
        'utf8',
      );
      const res = runCli(dir, ['validate', '--anchors', '--json']);
      expect(res.status).toBe(0);
      const payload = JSON.parse(res.stdout);
      expect(payload.totalAnchors).toBe(0);
      expect(payload.issues).toHaveLength(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('cross-form --map conflicts are usage errors', () => {
    const dir = makeTempRepo();
    try {
      const res = runCli(dir, [
        'spec',
        'anchor',
        'sync',
        '--since',
        'HEAD',
        '--map',
        'r1#A=X',
        '--map',
        'A=Y',
        '--dry-run',
      ]);
      expect(res.status).toBe(2);
      expect(res.stderr).toContain('指向同一旧场景');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('nested instance sync resolves repo-root paths', () => {
    const dir = makeTempRepo();
    try {
      const sub = join(dir, 'sub');
      mkdirSync(join(sub, 'llmanspec/specs'), { recursive: true });
      mkdirSync(join(sub, 'src'), { recursive: true });
      writeFileSync(
        join(sub, 'llmanspec/config.yaml'),
        'schema: spec-driven\nlocale: zh-Hans\n',
        'utf8',
      );
      writeFileSync(
        join(sub, 'llmanspec/specs/x.feature'),
        '# language: zh-CN\n# purpose: x\n\n功能: x\n\n  @req:r1\n  规则: r\n    说明。\n\n    场景: A\n      假如 a\n      当 b\n      那么 c\n',
        'utf8',
      );
      writeFileSync(join(sub, 'src/a.ts'), '// @llmanspec:req:r1#A\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['commit', '-q', '-m', 'sub'], { cwd: dir });

      writeFileSync(
        join(sub, 'llmanspec/specs/x.feature'),
        '# language: zh-CN\n# purpose: x\n\n功能: x\n\n  @req:r1\n  规则: r\n    说明。\n\n    场景: C\n      假如 a\n      当 b\n      那么 c\n',
        'utf8',
      );
      const res = runCli(sub, ['spec', 'anchor', 'sync', '--since', 'HEAD']);
      expect(res.status).toBe(0);
      expect(readFileSync(join(sub, 'src/a.ts'), 'utf8')).toContain('@llmanspec:req:r1#C');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('--all-roots --check includes enabled anchor diagnostics', () => {
    const dir = makeTempRepo('specs:\n  anchors:\n    enabled: true\n');
    try {
      writeFileSync(join(dir, 'src/bad.ts'), '// @llmanspec:req:r1#不存在场景\n', 'utf8');
      const res = runCli(dir, ['validate', '--all-roots', '--check', '--json']);
      expect(res.status).toBe(0);
      const payload = JSON.parse(res.stdout);
      expect(typeof payload.anchors).toBe('object');
      expect(Array.isArray(payload.anchors)).toBe(false);
      const entry = Object.values(payload.anchors)[0] as {
        issues: Array<{ reason: string }>;
      };
      expect(entry.issues[0]!.reason).toBe('missing_scene');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('add-scenario rejects unquotable scene before writing', () => {
    const dir = makeTempRepo();
    try {
      const res = runCli(dir, [
        'spec',
        'add-scenario',
        'demo',
        'r1',
        'A"B',
        '--when',
        'x',
        '--then',
        'y',
        '--emit-anchor',
      ]);
      expect(res.status).toBe(2);
      expect(readFileSync(join(dir, 'llmanspec/specs/demo.feature'), 'utf8')).not.toContain(
        '场景: A"B',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
