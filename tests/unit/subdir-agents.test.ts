import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  TEMPLATES_ROOT,
  findLegacyTheoremFiles,
  refreshSubRootBlocks,
  runInit,
  type InitIo,
  type TemplateIo,
} from '@llman-sdd/core';

const CLI_MAIN = join(import.meta.dirname, '..', '..', 'apps', 'cli', 'src', 'main.ts');

const realTemplates: TemplateIo = {
  exists: (p) => existsSync(p),
  readText: (p) => readFileSync(p, 'utf8'),
};

function makeMemIo(
  initialFiles: Record<string, string> = {},
  initialDirs: readonly string[] = [],
  opts: { denyWritePaths?: ReadonlySet<string> } = {},
): { io: InitIo; files: Map<string, string>; dirs: Set<string> } {
  const files = new Map<string, string>(Object.entries(initialFiles));
  const dirs = new Set<string>(initialDirs);
  for (const path of files.keys()) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
  }

  const io: InitIo = {
    exists: (p) => files.has(p) || dirs.has(p),
    isDirectory: (p) => dirs.has(p),
    readText: (p) => {
      const value = files.get(p);
      if (value === undefined) throw new Error(`ENOENT: ${p}`);
      return value;
    },
    writeText: (p, content) => {
      if (opts.denyWritePaths?.has(p)) {
        const err = new Error(`EACCES: permission denied, open '${p}'`) as Error & { code: string };
        err.code = 'EACCES';
        throw err;
      }
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
      files.set(p, content);
    },
    mkdirp: (p) => {
      const parts = p.split('/');
      for (let i = 1; i <= parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
    },
    listDir: (p) => {
      const prefix = p === '' ? '' : `${p}/`;
      const names = new Set<string>();
      for (const k of [...files.keys(), ...dirs]) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest === '') continue;
        names.add(rest.split('/')[0]!);
      }
      return [...names].toSorted();
    },
    removeDir: (p) => {
      const prefix = `${p}/`;
      dirs.delete(p);
      for (const k of Array.from(files.keys())) if (k.startsWith(prefix)) files.delete(k);
      for (const d of Array.from(dirs)) if (d.startsWith(prefix)) dirs.delete(d);
    },
    remove: (p) => {
      files.delete(p);
    },
  };
  return { io, files, dirs };
}

describe('managed subdir AGENTS.md registry & init integration (r216)', () => {
  test('init writes specs & changes AGENTS.md with managed markers and creates enabled glossary/theorems dirs (r236)', () => {
    const { io, files, dirs } = makeMemIo();
    runInit(io, realTemplates, { update: false, skills: false, version: '0.13.0' });

    expect(files.get('llmanspec/specs/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(files.get('llmanspec/specs/AGENTS.md')).toContain('<!-- LLMANSPEC:END -->');
    expect(files.get('llmanspec/changes/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(dirs.has('llmanspec/changes_deferred')).toBe(false);
    expect(dirs.has('llmanspec/glossary')).toBe(true);
    expect(dirs.has('llmanspec/theorems')).toBe(true);
    expect(files.has('llmanspec/changes_deferred/AGENTS.md')).toBe(false);
    expect(files.get('llmanspec/glossary/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(files.get('llmanspec/theorems/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(files.get('AGENTS.md')).toContain('已启用的可选模块配置');
  });

  test('init --update and refreshSubRootBlocks sync existing optional dirs while preserving user text outside markers', () => {
    const { io, files } = makeMemIo(
      {
        'llmanspec/config.yaml': 'schema: spec-driven\nlocale: zh-Hans\n',
        'llmanspec/specs/AGENTS.md':
          '<!-- LLMANSPEC:START -->\n\nold\n<!-- LLMANSPEC:END -->\n\n## 团队补充\n保留我\n',
        'llmanspec/glossary/core.yaml': 'domain: core\nterms: []\n',
        'llmanspec/theorems/arch.yaml': 'id: arch\n',
        'llmanspec/changes_deferred/some-later-idea/proposal.md': '---\ntitle: later\n---\n',
      },
      [
        'llmanspec/specs',
        'llmanspec/changes',
        'llmanspec/changes_deferred',
        'llmanspec/glossary',
        'llmanspec/theorems',
      ],
    );

    const warnings: string[] = [];
    runInit(io, realTemplates, {
      update: true,
      skills: false,
      version: '0.13.0',
      onWarning: (w) => warnings.push(w),
    });

    expect(warnings).toEqual([]);
    expect(files.get('llmanspec/specs/AGENTS.md')).toContain('## 团队补充\n保留我');
    expect(files.get('llmanspec/specs/AGENTS.md')).not.toContain('\nold\n');
    expect(files.get('llmanspec/changes_deferred/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(files.get('llmanspec/changes_deferred/AGENTS.md')).toContain('只移目录，不改原稿');
    expect(files.get('llmanspec/glossary/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(files.get('llmanspec/theorems/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');

    const snapshot = files.get('llmanspec/theorems/AGENTS.md');
    expect(refreshSubRootBlocks(io, realTemplates, '0.13.0')).toBe(true);
    expect(files.get('llmanspec/theorems/AGENTS.md')).toBe(snapshot);
  });

  test('read-only or locked theorems dir emits WARNING and skips gracefully without blocking other subdirs', () => {
    const { io, files } = makeMemIo(
      {
        'llmanspec/config.yaml': 'schema: spec-driven\nlocale: zh-Hans\n',
        'llmanspec/theorems/arch.yaml': 'id: arch\n',
      },
      ['llmanspec/theorems'],
      { denyWritePaths: new Set(['llmanspec/theorems/AGENTS.md']) },
    );

    const warnings: string[] = [];
    runInit(io, realTemplates, {
      update: true,
      skills: false,
      version: '0.13.0',
      onWarning: (w) => warnings.push(w),
    });

    expect(warnings.some((w) => w.includes('llmanspec/theorems/AGENTS.md'))).toBe(true);
    expect(files.has('llmanspec/theorems/AGENTS.md')).toBe(false);
    expect(files.get('llmanspec/theorems/arch.yaml')).toBe('id: arch\n');
    expect(files.get('llmanspec/specs/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
    expect(files.get('llmanspec/changes/AGENTS.md')).toContain('<!-- LLMANSPEC:START -->');
  });

  test('findLegacyTheoremFiles exempts root theorems/AGENTS.md but still flags other *.md files (r161)', () => {
    const { io } = makeMemIo(
      {
        'llmanspec/theorems/AGENTS.md': '# managed',
        'llmanspec/theorems/arch.yaml': 'id: arch\n',
        'llmanspec/theorems/legacy.md': '# old',
        'llmanspec/theorems/sub/AGENTS.md': '# nested md',
      },
      ['llmanspec/theorems', 'llmanspec/theorems/sub'],
    );
    const legacy = findLegacyTheoremFiles('llmanspec/theorems', {
      exists: (p) => io.exists(p),
      isDirectory: (p) => io.isDirectory?.(p) ?? false,
      listDir: (p) => io.listDir(p),
    });
    expect(legacy).toEqual(['llmanspec/theorems/legacy.md', 'llmanspec/theorems/sub/AGENTS.md']);
  });

  test('CLI glossary init refreshes managed block idempotently while keeping custom notes (r215)', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-sdd-subdir-agents-'));
    try {
      mkdirSync(join(root, 'llmanspec'), { recursive: true });
      writeFileSync(
        join(root, 'llmanspec', 'config.yaml'),
        'schema: spec-driven\nlocale: zh-Hans\n',
      );
      execFileSync(process.execPath, [CLI_MAIN, 'glossary', 'init'], { cwd: root });
      const agentsPath = join(root, 'llmanspec', 'glossary', 'AGENTS.md');
      const first = readFileSync(agentsPath, 'utf8');
      expect(first).toContain('<!-- LLMANSPEC:START -->');
      expect(first).toContain('<!-- LLMANSPEC:END -->');

      writeFileSync(agentsPath, `${first}\n## 自定义术语约定\n保留此段\n`);
      execFileSync(process.execPath, [CLI_MAIN, 'glossary', 'init'], { cwd: root });
      const second = readFileSync(agentsPath, 'utf8');
      expect(second).toContain('## 自定义术语约定\n保留此段');
      expect(TEMPLATES_ROOT).toContain('templates');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
