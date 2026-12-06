import { describe, expect, test } from 'bun:test';

import {
  checkSkillVersions,
  majorMinor,
  readInstalledSkillEntries,
  readSkillMeta,
  scanInstalledSkills,
} from '@llman-sdd/core';

const skillMarkdown = (version: string): string =>
  `---\nname: llman-sdd-demo\nmetadata:\n  version: "${version}"\n---\n\nbody\n`;

describe('readSkillMeta', () => {
  test('reads metadata.version', () => {
    expect(readSkillMeta(skillMarkdown('0.12.2'))).toEqual({ version: '0.12.2' });
  });

  test('missing frontmatter or metadata yields null', () => {
    expect(readSkillMeta('# no frontmatter\n')).toEqual({ version: null });
    expect(readSkillMeta('---\nname: x\n---\n\nbody\n')).toEqual({ version: null });
  });

  test('malformed YAML yields null instead of throwing', () => {
    expect(readSkillMeta('---\nname: [unclosed\n---\n\nbody\n')).toEqual({ version: null });
  });

  test('non-semver version is rejected', () => {
    expect(readSkillMeta(skillMarkdown('1.x')).version).toBeNull();
    expect(readSkillMeta(skillMarkdown('v1.2.3')).version).toBeNull();
    expect(readSkillMeta(skillMarkdown('01.2.0')).version).toBeNull();
  });

  test('a version-like string outside metadata is not mistaken for the version', () => {
    const markdown = '---\nname: x\ndescription: "version: 1.2.3"\n---\n\nbody\n';
    expect(readSkillMeta(markdown).version).toBeNull();
  });

  test('a leading BOM is tolerated', () => {
    expect(readSkillMeta(`\uFEFF${skillMarkdown('0.12.2')}`)).toEqual({ version: '0.12.2' });
  });
});

describe('majorMinor', () => {
  test('drops the patch component', () => {
    expect(majorMinor('0.12.2')).toBe('0.12');
    expect(majorMinor('0.12')).toBe('0.12');
    expect(majorMinor('1.0.0')).toBe('1.0');
  });
});

describe('checkSkillVersions', () => {
  const skills = (...versions: string[]) =>
    versions.map((version, index) => ({
      name: `llman-sdd-s${String(index)}`,
      markdown: skillMarkdown(version),
    }));

  test('missing surface fails', () => {
    expect(checkSkillVersions([], '0.12.2')).toMatchObject({ ok: false, state: 'missing' });
  });

  test('unreadable version fails', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-a', markdown: '---\nname: a\n---\n\nbody\n' }],
      '0.12.2',
    );
    expect(result).toMatchObject({ ok: false, state: 'unreadable' });
    expect(result.message).toContain('init --update');
  });

  test('same major.minor passes despite patch drift', () => {
    expect(checkSkillVersions(skills('0.12.0'), '0.12.2')).toMatchObject({ ok: true, state: 'ok' });
  });

  test('older major.minor is stale', () => {
    expect(checkSkillVersions(skills('0.11.9'), '0.12.2')).toMatchObject({
      ok: false,
      state: 'stale',
    });
  });

  test('newer major.minor is ahead and rejected', () => {
    const result = checkSkillVersions(skills('1.0.0'), '0.12.2');
    expect(result).toMatchObject({ ok: false, state: 'ahead' });
    expect(result.message).toContain('newer than CLI');
  });

  test('disagreeing major.minor is mixed', () => {
    expect(checkSkillVersions(skills('0.12.2', '0.11.0'), '0.12.2')).toMatchObject({
      ok: false,
      state: 'mixed',
    });
  });

  test('same major.minor with different patches is not mixed', () => {
    expect(checkSkillVersions(skills('0.12.0', '0.12.2'), '0.12.2')).toMatchObject({
      ok: true,
      state: 'ok',
    });
  });

  test('a missing bundled package is incomplete', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-specs', markdown: skillMarkdown('0.12.2') }],
      '0.12.2',
      ['llman-sdd-specs', 'llman-sdd-change'],
    );
    expect(result).toMatchObject({ ok: false, state: 'incomplete' });
    expect(result.message).toContain('missing bundled skills: llman-sdd-change');
  });

  test('legacy flat .md entries match their package name', () => {
    const result = checkSkillVersions(
      [{ name: 'llman-sdd-specs.md', markdown: skillMarkdown('0.12.2') }],
      '0.12.2',
      ['llman-sdd-specs'],
    );
    expect(result.ok).toBe(true);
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
        'llman-sdd-a': skillMarkdown('0.12.2'),
        'llman-sdd-b.md': skillMarkdown('0.12.2'),
        unrelated: skillMarkdown('0.12.2'),
      }),
    );
    expect(entries.map((entry) => entry.name)).toEqual(['llman-sdd-a', 'llman-sdd-b.md']);
  });

  test('an unreadable entry is reported, not skipped silently', () => {
    const entries = readInstalledSkillEntries(
      fakeIo({ 'llman-sdd-a': null, 'llman-sdd-b': skillMarkdown('0.12.2') }),
    );
    expect(entries).toEqual([
      { name: 'llman-sdd-a', markdown: null },
      { name: 'llman-sdd-b', markdown: skillMarkdown('0.12.2') },
    ]);
  });

  test('scan reports the highest readable version and distinct minors', () => {
    const scan = scanInstalledSkills(
      fakeIo({
        'llman-sdd-a': skillMarkdown('0.12.0'),
        'llman-sdd-b': skillMarkdown('0.12.2'),
        'llman-sdd-c': '---\nname: c\n---\n',
      }),
    );
    expect(scan).toEqual({
      version: '0.12.2',
      minorVersions: ['0.12'],
      entries: 3,
      readable: 2,
    });
  });

  test('scan reports every distinct minor for mixed surfaces', () => {
    const scan = scanInstalledSkills(
      fakeIo({
        'llman-sdd-a': skillMarkdown('0.12.0'),
        'llman-sdd-b': skillMarkdown('0.11.3'),
      }),
    );
    expect(scan.minorVersions).toEqual(['0.11', '0.12']);
  });
});
