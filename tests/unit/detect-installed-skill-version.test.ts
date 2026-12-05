import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { detectInstalledSkillVersion } from '@llman-sdd/core';

import { makeNodeIo } from '../helpers/nodeIo.ts';

function hub(io: ReturnType<typeof makeNodeIo>, name: string, version: string | null): void {
  const dir = `.agents/skills/${name}`;
  io.mkdirp(dir);
  const versionLine = version === null ? '' : `  version: "${version}"\n`;
  io.writeText(`${dir}/SKILL.md`, `---\nname: ${name}\nmetadata:\n${versionLine}---\n\nbody\n`);
}

describe('detectInstalledSkillVersion (drift source)', () => {
  test('reads the version from hub skill directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-drift-'));
    const io = makeNodeIo(root);
    hub(io, 'llman-sdd-change', '0.11.0');
    hub(io, 'llman-sdd-specs', '0.11.2');
    expect(detectInstalledSkillVersion(io)).toBe('0.11.2');
  });

  test('reads legacy flat llman-sdd-*.md files', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-drift-'));
    const io = makeNodeIo(root);
    io.mkdirp('.agents/skills');
    io.writeText(
      '.agents/skills/llman-sdd-apply.md',
      `---\nname: "llman-sdd-apply"\nmetadata:\n  version: "0.9.1"\n---\n\nbody\n`,
    );
    expect(detectInstalledSkillVersion(io)).toBe('0.9.1');
  });

  test('mixes hubs and flat files, keeps the highest version', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-drift-'));
    const io = makeNodeIo(root);
    hub(io, 'llman-sdd-change', '0.12.0');
    io.mkdirp('.agents/skills');
    io.writeText(
      '.agents/skills/llman-sdd-verify.md',
      `---\nmetadata:\n  version: "0.10.3"\n---\n`,
    );
    expect(detectInstalledSkillVersion(io)).toBe('0.12.0');
  });

  test('null when no skills directory, no llman-sdd entries, or no readable version', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-drift-'));
    const io = makeNodeIo(root);
    expect(detectInstalledSkillVersion(io)).toBeNull();
    io.mkdirp('.agents/skills/unrelated');
    expect(detectInstalledSkillVersion(io)).toBeNull();
    hub(io, 'llman-sdd-change', null);
    expect(detectInstalledSkillVersion(io)).toBeNull();
  });

  test('unreadable hub (missing SKILL.md) is skipped, not fatal', () => {
    const root = mkdtempSync(join(tmpdir(), 'llman-drift-'));
    const io = makeNodeIo(root);
    io.mkdirp('.agents/skills/llman-sdd-empty');
    hub(io, 'llman-sdd-review', '0.11.1');
    expect(detectInstalledSkillVersion(io)).toBe('0.11.1');
  });
});
