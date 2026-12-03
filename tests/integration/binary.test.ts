import { expect, test } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { FREEZE_ARCHIVE_NAME } from '@llman-sdd/core';

/**
 * `bun build --compile` 产物冒烟:单文件二进制内 import.meta.url 指向 $bunfs
 * 虚拟路径,任何模块加载期的文件相对读取都会 ENOENT(版本读取曾在此崩溃)。
 * 模板同样无磁盘副本:build-binary.ts 把 packages/core/templates 以 define
 * 注入为 LLMAN_SDD_DEV_BUILD_EMBEDDED_TEMPLATES(in-memory 表),init 与
 * review --export-html 经同一 TemplateIo seam 解析;Studio Web 静态资产经
 * LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS 注入。产物不随仓库存在,
 * `bun run smoke:binary` 先构建再跑;CI/qa 直接跳过。
 */
const BIN = process.env.LLMAN_SDD_TEST_BIN
  ? resolve(process.env.LLMAN_SDD_TEST_BIN)
  : join(import.meta.dirname, '..', '..', 'apps', 'cli', 'dist', 'llman-sdd');

test.skipIf(!existsSync(BIN))(
  'compiled binary starts and reports version',
  () => {
    const version = spawnSync(BIN, ['--version'], { encoding: 'utf8' });
    expect(version.status).toBe(0);
    expect(version.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/u);

    const list = spawnSync(BIN, ['list'], { encoding: 'utf8' });
    expect(list.status).toBe(0);
  },
  45_000,
);

test.skipIf(!existsSync(BIN))(
  'compiled binary init renders skills from the embedded table',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-init-'));
    try {
      const init = spawnSync(BIN, ['init'], { cwd: dir, encoding: 'utf8' });
      expect(init.status).toBe(0);

      expect(existsSync(join(dir, 'llmanspec', 'config.yaml'))).toBe(true);
      expect(existsSync(join(dir, 'llmanspec', 'specs', '.gitkeep'))).toBe(true);
      expect(existsSync(join(dir, 'llmanspec', 'changes', 'archive', '.gitkeep'))).toBe(true);

      expect(existsSync(join(dir, 'llmanspec', 'AGENTS.md'))).toBe(true);
      expect(readFileSync(join(dir, 'llmanspec', 'AGENTS.md'), 'utf8')).toContain(
        'LLMANSPEC:START',
      );

      const expectedSkillFiles = [
        'llman-sdd-change/SKILL.md',
        'llman-sdd-change/playbooks/draft.md',
        'llman-sdd-change/playbooks/archive.md',
        'llman-sdd-review/SKILL.md',
        'llman-sdd-specs/SKILL.md',
        'llman-sdd-specs/references/graph-dsl.md',
        'llman-sdd-specs/playbooks/doctor.md',
        'llman-sdd-specs/playbooks/compact.md',
        'llman-sdd-studio/SKILL.md',
        'llman-sdd-studio/playbooks/onboard.md',
        'llman-sdd-studio/playbooks/collab.md',
        'llman-sdd-studio/playbooks/drift.md',
        'llman-sdd-autopilot/SKILL.md',
      ];
      for (const rel of expectedSkillFiles) {
        expect(existsSync(join(dir, '.agents', 'skills', rel))).toBe(true);
      }
      expect(existsSync(join(dir, '.agents', 'skills', 'llman-sdd-explore', 'SKILL.md'))).toBe(
        false,
      );
      expect(
        readFileSync(join(dir, '.agents', 'skills', 'llman-sdd-change', 'SKILL.md'), 'utf8'),
      ).toContain('ethics.risk_level');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  45_000,
);

test.skipIf(!existsSync(BIN))(
  'compiled binary review --export-html reads the embedded template',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-review-'));
    try {
      const init = spawnSync(BIN, ['init'], { cwd: dir, encoding: 'utf8' });
      expect(init.status).toBe(0);
      writeFileSync(
        join(dir, 'llmanspec', 'specs', 'seed.feature'),
        [
          '# language: zh-CN',
          '# purpose: binary smoke fixture',
          '',
          '功能: seed',
          '  @req:r1',
          '  规则: 基线',
          '    占位 MUST 存在',
          '',
        ].join('\n'),
      );

      const review = spawnSync(BIN, ['review', '--export-html', 'report.html'], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(review.status).toBe(0);
      const html = readFileSync(join(dir, 'report.html'), 'utf8');
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('<title>llman-sdd review');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  45_000,
);

test.skipIf(!existsSync(BIN))(
  'compiled binary theorem check and validate --specs smoke',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-theorem-'));
    try {
      const init = spawnSync(BIN, ['init'], { cwd: dir, encoding: 'utf8' });
      expect(init.status).toBe(0);

      writeFileSync(
        join(dir, 'llmanspec', 'specs', 'smoke-flow.feature'),
        [
          '# language: zh-CN',
          '# purpose: binary validate and graph smoke fixture',
          '',
          '功能: smoke-flow',
          '  @req:r1',
          '  规则: 状态流转',
          '    测试状态机。',
          '',
          '    @state',
          '    场景大纲: 开关',
          '      例子:',
          '        | 当前 | 触发 | 目标 |',
          '        | 关   | 打开 | 开   |',
          '        | 开   | 关闭 | 关   |',
          '',
        ].join('\n'),
      );

      const validateRes = spawnSync(BIN, ['validate', '--specs', '--strict'], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(validateRes.status).toBe(0);

      const theoremRes = spawnSync(BIN, ['theorem', 'check', '--json'], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(theoremRes.status).toBe(0);
      const parsed = JSON.parse(theoremRes.stdout) as { ok: boolean; stateCode: string };
      expect(parsed.ok).toBe(true);
      expect(parsed.stateCode).toBe('S0_ABSENT');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  45_000,
);

test.skipIf(!existsSync(BIN))(
  'compiled binary freeze/thaw roundtrip (embedded wasm)',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-7z-'));
    try {
      spawnSync(BIN, ['init'], { cwd: dir, encoding: 'utf8' });
      const old = join(dir, 'llmanspec', 'changes', 'archive', '2026-01-01-old');
      mkdirSync(old, { recursive: true });
      writeFileSync(join(old, 'proposal.md'), '---\ndepends_on: []\n---\n\n# old\n');

      const freeze = spawnSync(BIN, ['freeze'], { cwd: dir, encoding: 'utf8' });
      expect(freeze.status).toBe(0);
      expect(existsSync(join(dir, 'llmanspec', 'changes', 'archive', FREEZE_ARCHIVE_NAME))).toBe(
        true,
      );
      expect(existsSync(old)).toBe(false);

      const list = spawnSync(BIN, ['freeze', '--list'], { cwd: dir, encoding: 'utf8' });
      expect(list.status).toBe(0);
      expect(list.stdout).toContain('2026-01-01-old');

      const thaw = spawnSync(BIN, ['thaw', '--change', '2026-01-01-old'], {
        cwd: dir,
        encoding: 'utf8',
      });
      expect(thaw.status).toBe(0);
      expect(existsSync(join(old, 'proposal.md'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  45_000,
);

test.skipIf(!existsSync(BIN))(
  'compiled binary studio serve serves embedded Studio Web assets',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-studio-bin-'));
    const init = spawnSync(BIN, ['init'], { cwd: dir, encoding: 'utf8' });
    expect(init.status).toBe(0);

    const child = spawn(BIN, ['studio', 'serve', '--port', '0', '--no-open'], {
      cwd: dir,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    try {
      const baseUrl = await new Promise<string>((resolveUrl, rejectUrl) => {
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          rejectUrl(new Error(`studio serve timed out. stdout=${stdout} stderr=${stderr}`));
        }, 20_000);
        child.stdout?.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf8');
          const match = /Studio:\s*(http:\/\/127\.0\.0\.1:\d+)\//u.exec(stdout);
          if (match?.[1]) {
            clearTimeout(timer);
            resolveUrl(match[1]);
          }
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf8');
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          rejectUrl(new Error(`studio serve exited early (${String(code)}). stderr=${stderr}`));
        });
      });

      const indexRes = await fetch(`${baseUrl}/`, { headers: { accept: 'text/html' } });
      expect(indexRes.status).toBe(200);
      const html = await indexRes.text();
      expect(html).toContain('<div id="root">');
      expect(html).toContain('id="studio-focus-context"');
      expect(html).not.toContain('data-studio-fallback="missing-assets"');

      const jsMatches = [...html.matchAll(/src="([^"]+\.js)"/gu)].map((m) => m[1]!);
      const cssMatches = [...html.matchAll(/href="([^"]+\.css)"/gu)].map((m) => m[1]!);
      expect(jsMatches.length).toBeGreaterThan(0);
      expect(cssMatches.length).toBeGreaterThan(0);

      for (const assetPath of [...jsMatches, ...cssMatches]) {
        const assetUrl = assetPath.startsWith('http')
          ? assetPath
          : `${baseUrl}${assetPath.startsWith('/') ? '' : '/'}${assetPath}`;
        const assetRes = await fetch(assetUrl);
        expect(assetRes.status).toBe(200);
        const body = await assetRes.text();
        expect(body.length).toBeGreaterThan(0);
      }
    } finally {
      if (child.exitCode === null) {
        child.kill();
        await new Promise<void>((resolveExit) => {
          if (child.exitCode !== null) {
            resolveExit();
            return;
          }
          const timer = setTimeout(resolveExit, 1000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolveExit();
          });
        });
      }
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  },
  45_000,
);
