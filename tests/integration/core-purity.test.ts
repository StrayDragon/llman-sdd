import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const script = resolve(import.meta.dirname, '../bdd/assert/core-purity.ts');

describe('core-purity gate', () => {
  test('detects double-quoted side-effect imports', () => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-purity-'));
    try {
      writeFileSync(
        join(dir, '.oxlintrc.json'),
        JSON.stringify({
          ignorePatterns: ['.agents/skills/', 'packages/core/templates/', 'dist/'],
        }),
        'utf8',
      );
      mkdirSync(join(dir, 'packages/core/src'), { recursive: true });
      mkdirSync(join(dir, 'packages/studio/src'), { recursive: true });
      mkdirSync(join(dir, 'apps/cli/src'), { recursive: true });
      writeFileSync(
        join(dir, 'packages/core/src/x.ts'),
        'import { connect } from "node:net";\nexport const x = connect;\n',
        'utf8',
      );
      writeFileSync(join(dir, 'apps/cli/src/main.ts'), 'export {};\n', 'utf8');
      writeFileSync(join(dir, 'packages/studio/src/y.ts'), 'export {};\n', 'utf8');
      let status = 0;
      let stderr = '';
      try {
        execFileSync('bun', [script], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        const e = err as { status?: number; stderr?: Buffer };
        status = e.status ?? 1;
        stderr = String(e.stderr ?? '');
      }
      expect(status).toBe(1);
      expect(stderr).toContain('node:net');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
