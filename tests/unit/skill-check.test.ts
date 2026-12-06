import { describe, expect, test } from 'bun:test';

import {
  SKILLS_VERSION,
  checkSkillVersions,
  parseCliRange,
  readInstalledSkillEntries,
  readSkillMeta,
  satisfiesCliRange,
  scanInstalledSkills,
} from '@llman-sdd/core';

const skillMarkdown = (version: string, requiresCli?: string): string =>
  `---\nname: llman-sdd-demo\nmetadata:\n  version: "${version}"${
    requiresCli === undefined ? '' : `\n  requires_cli: "${requiresCli}"`
  }\n---\n\nbody\n`;

describe('readSkillMeta', () => {
  test('reads metadata.version and metadata.requires_cli', () => {
    expect(readSkillMeta(skillMarkdown('1.0.0', '>=0.12.0'))).toEqual({
      version: '1.0.0',
      requiresCli: '>=0.12.0',
    });
  });

  test('missing frontmatter or metadata yields nulls', () => {
    expect(readSkillMeta('# no frontmatter\n')).toEqual({ version: null, requiresCli: null });
    expect(readSkillMeta('---\nname: x\n---\n\nbody\n')).toEqual({
      version: null,
      requiresCli: null,
    });
  });

  test('malformed YAML yields nulls instead of throwing', () => {
    expect(readSkillMeta('---\nname: [unclosed\n---\n\nbody\n')).toEqual({
      version: null,
      requiresCli: null,
    });
  });

  test('non-semver version is rejected', () => {
    expect(readSkillMeta(skillMarkdown('1.x')).version).toBeNull();
    expect(readSkillMeta(skillMarkdown('v1.2.3')).version).toBeNull();
  });

  test('a version-like string outside metadata is not mistaken for the version', () => {
    const markdown = '---\nname: x\ndescription: "version: 1.2.3"\n---\n\nbody\n';
    expect(readSkillMeta(markdown).version).toBeNull();
  });
});

describe('parseCliRange / satisfiesCliRange', () => {
  test('parses a whitespace-separated constraint list', () => {
    expect(parseCliRange('>=0.12.0 <1.0.0')).toEqual([
      { op: '>=', version: '0.12.0' },
      { op: '<', version: '1.0.0' },
    ]);
  });

  test('a bare version means equality', () => {
    expect(parseCliRange('0.12.2')).toEqual([{ op: '=', version: '0.12.2' }]);
  });

  test('unparsable ranges fail closed', () => {
    expect(parseCliRange('~1.2')).toBeNull();
    expect(satisfiesCliRange('0.12.2', '~1.2')).toBe(false);
  });

  test('empty range means no constraint', () => {
    expect(satisfiesCliRange('0.12.2', null)).toBe(true);
    expect(satisfiesCliRange('0.12.2', '  ')).toBe(true);
  });

  test('evaluates lower and upper bounds', () => {
    expect(satisfiesCliRange('0.12.2', '>=0.12.0')).toBe(true);
    expect(satisfiesCliRange('0.11.9', '>=0.12.0')).toBe(false);
    expect(satisfiesCliRange('0.13.0', '>=0.12.0 <1.0.0')).toBe(true);
    expect(satisfiesCliRange('1.0.0', '>=0.12.0 <1.0.0')).toBe(false);
  });
});

describe('checkSkillVersions', () => {
  const skills = (...versions: string[]) =>
    versions.map((version, index) => ({
      name: `llman-sdd-s${String(index)}`,
      markdown: skillMarkdown(version),
    }));

  test('missing surface fails', () => {
    expect(checkSkillVersions([], '0.12.2', SKILLS_VERSION)).toMatchObject({
      ok: false,
      state: 'missing',
    });
  });

  test('unreadable version fails', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-a', markdown: '---\nname: a\n---\n\nbody\n' }],
      '0.12.2',
      SKILLS_VERSION,
    );
    expect(result).toMatchObject({ ok: false, state: 'unreadable' });
    expect(result.message).toContain('init --update');
  });

  test('matching bundle passes', () => {
    expect(checkSkillVersions(skills(SKILLS_VERSION), '0.12.2', SKILLS_VERSION)).toMatchObject({
      ok: true,
      state: 'ok',
    });
  });

  test('older bundle is stale', () => {
    expect(checkSkillVersions(skills('0.0.1'), '0.12.2', SKILLS_VERSION)).toMatchObject({
      ok: false,
      state: 'stale',
    });
  });

  test('newer bundle is allowed', () => {
    expect(checkSkillVersions(skills('9.9.9'), '0.12.2', SKILLS_VERSION)).toMatchObject({
      ok: true,
      state: 'ahead',
    });
  });

  test('disagreeing skill versions are mixed', () => {
    expect(
      checkSkillVersions(skills(SKILLS_VERSION, '0.0.1'), '0.12.2', SKILLS_VERSION),
    ).toMatchObject({ ok: false, state: 'mixed' });
  });

  test('CLI outside requires_cli is incompatible', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-a', markdown: skillMarkdown(SKILLS_VERSION, '>=99.0.0') }],
      '0.12.2',
      SKILLS_VERSION,
    );
    expect(result).toMatchObject({ ok: false, state: 'incompatible' });
    expect(result.message).toContain('Upgrade the CLI');
  });
});

describe('expected skill set', () => {
  test('a missing bundled package is incomplete', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-specs', markdown: skillMarkdown(SKILLS_VERSION) }],
      '0.12.2',
      SKILLS_VERSION,
      ['llman-sdd-specs', 'llman-sdd-change'],
    );
    expect(result).toMatchObject({ ok: false, state: 'incomplete' });
    expect(result.message).toContain('missing bundled skills: llman-sdd-change');
  });

  test('legacy flat .md entries match their package name', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-specs.md', markdown: skillMarkdown(SKILLS_VERSION) }],
      '0.12.2',
      SKILLS_VERSION,
      ['llman-sdd-specs'],
    );
    expect(result.ok).toBe(true);
  });

  test('equivalent version spellings are not mixed', () => {
    const result = checkSkillVersions(
      [
        { name: 'llman-sdd-a', markdown: skillMarkdown('1.0') },
        { name: 'llman-sdd-b', markdown: skillMarkdown('1.0.0') },
      ],
      '0.12.2',
      '1.0.0',
    );
    expect(result).toMatchObject({ ok: true, state: 'ok' });
  });

  test('ok message reports the declared range', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-a', markdown: skillMarkdown(SKILLS_VERSION, '>=0.11.0') }],
      '0.12.2',
      SKILLS_VERSION,
    );
    expect(result.message).toContain('>=0.11.0');
  });
});

describe('readSkillMeta BOM handling', () => {
  test('a leading BOM is tolerated', () => {
    expect(readSkillMeta(`\uFEFF${skillMarkdown('1.0.0')}`)).toEqual({
      version: '1.0.0',
      requiresCli: null,
    });
  });
});

describe('readInstalledSkillEntries / scanInstalledSkills', () => {
  const fakeIo = (entries: Record<string, string | null>) => ({
    listDir: () => Object.keys(entries),
    readText: (path: string) => {
      const rel = path.replace('.agents/skills/', '');
      const name = rel.endsWith('/SKILL.md') ? rel.slice(0, -'/SKILL.md'.length) : rel;
      const markdown = entries[name];
      if (markdown === null || markdown === undefined) throw new Error('unreadable');
      return markdown;
    },
  });

  test('hub directories and legacy flat files are both listed', () => {
    const entries = readInstalledSkillEntries(
      fakeIo({
        'llman-sdd-a': skillMarkdown('1.0.0'),
        'llman-sdd-b.md': skillMarkdown('1.0.0'),
        unrelated: skillMarkdown('1.0.0'),
      }),
    );
    expect(entries.map((entry) => entry.name)).toEqual(['llman-sdd-a', 'llman-sdd-b.md']);
  });

  test('an unreadable entry is reported, not skipped silently', () => {
    const entries = readInstalledSkillEntries(
      fakeIo({ 'llman-sdd-a': null, 'llman-sdd-b': skillMarkdown('1.0.0') }),
    );
    expect(entries).toEqual([
      { name: 'llman-sdd-a', markdown: null },
      { name: 'llman-sdd-b', markdown: skillMarkdown('1.0.0') },
    ]);
  });

  test('requires_cli is collected even when the version is unreadable', () => {
    const scan = scanInstalledSkills(
      fakeIo({ 'llman-sdd-a': '---\nname: a\nmetadata:\n  requires_cli: ">=99.0.0"\n---\n' }),
    );
    expect(scan).toEqual({ version: null, entries: 1, readable: 0, requiresCli: ['>=99.0.0'] });
  });
});
