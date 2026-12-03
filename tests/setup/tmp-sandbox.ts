import { afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sandbox = mkdtempSync(join(tmpdir(), 'llman-sdd-test-run-'));
process.env.TMPDIR = sandbox;
afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true });
});
