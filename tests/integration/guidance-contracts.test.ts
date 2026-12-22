import { afterEach, describe, expect, test } from 'bun:test';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeNodeStudioStateIo } from '../../apps/cli/src/commands/studioShared.ts';
import { CLI, runCli } from '../helpers/spawn.ts';

const cleanupDirs: string[] = [];

function makeTempGitRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'llman-guidance-contract-'));
  cleanupDirs.push(root);
  execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: root, stdio: 'ignore' });
  mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(root, 'llmanspec', 'changes'), { recursive: true });
  writeFileSync(join(root, 'llmanspec', 'config.yaml'), 'schema: spec-driven\nlocale: zh-Hans\n');
  writeFileSync(
    join(root, 'llmanspec', 'specs', 'demo.feature'),
    '# language: zh-CN\n# purpose: demo spec\n\n功能: demo\n\n  @req:r1\n  规则: 规则一\n    系统 MUST 正常\n',
  );
  execFileSync('git', ['add', '.'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: root, stdio: 'ignore' });
  return root;
}

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop();
    if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  }
});

describe('validate --check without specs harness', () => {
  test('emits an explicit human note while still exiting by structure/aux gates', () => {
    const root = makeTempGitRepo();
    const proc = runCli(['validate', '--specs', '--check'], root);
    expect(proc.status).toBe(0);
    expect(proc.stderr).toContain('[NOTE] 未配置 specs.check_command');
    expect(proc.stderr).toContain('不执行测试 harness');
    expect(proc.stderr).toContain('结构门');
  });

  test('emits a per-root note for --all-roots --check and stays silent in JSON mode', () => {
    const root = makeTempGitRepo();
    mkdirSync(join(root, 'sub', 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(
      join(root, 'sub', 'llmanspec', 'config.yaml'),
      'schema: spec-driven\nlocale: zh-Hans\n',
    );
    writeFileSync(
      join(root, 'sub', 'llmanspec', 'specs', 'sub.feature'),
      '# language: zh-CN\n# purpose: sub spec\n\n功能: sub\n\n  @req:r1\n  规则: 子规则\n    系统 MUST 正常\n',
    );

    const human = runCli(['validate', '--specs', '--all-roots', '--check'], root);
    expect(human.status).toBe(0);
    expect(human.stderr).toContain('[NOTE] 实例根 sub 未配置 specs.check_command');
    expect(human.stderr).toContain('不执行测试 harness');

    const machine = runCli(['validate', '--specs', '--all-roots', '--check', '--json'], root);
    expect(machine.status).toBe(0);
    expect(machine.stderr).not.toContain('[NOTE]');
  });
});

describe('guidance CLI contract regressions (fix-guidance-cli-contract-gaps)', () => {
  test('studio serve refuses a second Hub and points at studio stop', async () => {
    const root = makeTempGitRepo();
    const fakeHome = mkdtempSync(join(tmpdir(), 'llman-studio-home-'));
    cleanupDirs.push(fakeHome);
    const env = { HOME: fakeHome, LLMAN_SDD_STUDIO_AUTH_TOKEN: '' };
    let hubStdout = '';
    const hubProc = spawn('bun', [CLI, 'studio', 'serve', '--port', '0', '--directory', root], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    hubProc.stdout?.on('data', (chunk: Buffer) => {
      hubStdout += chunk.toString('utf8');
    });
    try {
      const hubFile = join(fakeHome, '.llman-sdd', 'studio-hub.json');
      const fileDeadline = Date.now() + 15_000;
      while (!existsSync(hubFile) && Date.now() < fileDeadline) {
        await new Promise<void>((r) => setTimeout(r, 100));
      }
      const hubPort = (JSON.parse(readFileSync(hubFile, 'utf8')) as { port: number }).port;
      let healthy = false;
      const healthDeadline = Date.now() + 15_000;
      while (!healthy && Date.now() < healthDeadline) {
        try {
          const res = await fetch(`http://127.0.0.1:${String(hubPort)}/api/health`);
          healthy = res.ok;
        } catch {
          healthy = false;
        }
        if (!healthy) await new Promise<void>((r) => setTimeout(r, 100));
      }
      expect(healthy).toBe(true);
      const studioLineDeadline = Date.now() + 15_000;
      while (
        !/^Studio：http:\/\/127\.0\.0\.1:\d+\/（工作区 .+）$/mu.test(hubStdout) &&
        Date.now() < studioLineDeadline
      ) {
        await new Promise<void>((r) => setTimeout(r, 100));
      }
      expect(hubStdout).toMatch(/^Studio：http:\/\/127\.0\.0\.1:\d+\/（工作区 .+）$/mu);
      const serveProc = runCli(['studio', 'serve', '--directory', root], root, env);
      expect(serveProc.status).toBe(1);
      expect(serveProc.stderr).toContain('already running');
      expect(serveProc.stderr).toContain('studio stop');
      expect(serveProc.stderr).toContain(`127.0.0.1:${String(hubPort)}`);
    } finally {
      runCli(['studio', 'stop'], root, env);
      hubProc.kill();
    }
  });

  test('validate <change-id> --check runs specs.check_command when needs_specs_change !== false', () => {
    const root = makeTempGitRepo();
    const markerFile = join(root, 'harness.ran');
    const markerScript = join(root, 'marker.mjs');
    writeFileSync(
      markerScript,
      `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(markerFile)}, 'hit\\n');\n`,
    );
    writeFileSync(
      join(root, 'llmanspec', 'config.yaml'),
      `schema: spec-driven\nlocale: zh-Hans\nspecs:\n  check_command: "node marker.mjs"\n`,
    );
    mkdirSync(join(root, 'llmanspec', 'changes', 'c-with-specs'), { recursive: true });
    writeFileSync(
      join(root, 'llmanspec', 'changes', 'c-with-specs', 'proposal.md'),
      '---\ntitle: 含规格检查\ndepends_on: []\nneeds_specs_change: true\n---\n\n自由正文\n',
    );
    mkdirSync(join(root, 'llmanspec', 'changes', 'c-no-specs'), { recursive: true });
    writeFileSync(
      join(root, 'llmanspec', 'changes', 'c-no-specs', 'proposal.md'),
      '---\ntitle: 无规格改动\ndepends_on: []\nneeds_specs_change: false\n---\n\n自由正文\n',
    );

    const skipped = runCli(['validate', 'c-no-specs', '--check'], root, {
      LLMAN_SDD_HARNESS_ACTIVE: '',
      TEST_MARKER: markerFile,
    });
    expect(skipped.status).toBe(0);
    expect(existsSync(markerFile)).toBe(false);

    const ran = runCli(['validate', 'c-with-specs', '--check'], root, {
      LLMAN_SDD_HARNESS_ACTIVE: '',
      TEST_MARKER: markerFile,
    });
    expect(ran.status).toBe(0);
    expect(readFileSync(markerFile, 'utf8')).toContain('hit');

    writeFileSync(
      join(root, 'llmanspec', 'config.yaml'),
      `schema: spec-driven\nlocale: zh-Hans\nspecs:\n  check_command: "node -e \\"process.exit(1)\\""\n`,
    );
    const failed = runCli(['validate', 'c-with-specs', '--check'], root, {
      LLMAN_SDD_HARNESS_ACTIVE: '',
    });
    expect(failed.status).toBe(1);
  });

  test('validate --check runs active theorem verify.command and emits [hint] fix on violation', () => {
    const root = makeTempGitRepo();
    mkdirSync(join(root, 'llmanspec', 'theorems'), { recursive: true });
    writeFileSync(
      join(root, 'llmanspec', 'theorems', 'always-fail.yaml'),
      [
        'id: always-fail',
        'title: 始终失败定理',
        'statement: 测试用硬定理 MUST 通过 verify',
        'rationale: 验证 validate --check 触发 runVerify',
        'severity: hard',
        'status: active',
        'verify:',
        '  command: "node -e \\"process.exit(1)\\""',
        '  timeout_sec: 10',
        '',
      ].join('\n'),
    );

    const proc = runCli(['validate', '--specs', '--check'], root, {
      LLMAN_SDD_HARNESS_ACTIVE: '',
    });
    expect(proc.status).toBe(1);
    expect(proc.stderr).toContain('verify failed');
    expect(proc.stderr).toContain('[hint] fix:');
  });

  test('makeNodeStudioStateIo lazily creates .llman-sdd/.gitignore so git status stays clean', () => {
    const root = makeTempGitRepo();
    const io = makeNodeStudioStateIo(root);
    expect(existsSync(join(root, '.llman-sdd'))).toBe(false);

    io.mkdirp('.llman-sdd/studio/states');
    io.writeText('.llman-sdd/studio/states/sample.json', '{}\n');
    expect(readFileSync(join(root, '.llman-sdd', '.gitignore'), 'utf8')).toBe('*\n');

    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(status.trim()).toBe('');
  });
});
