import { describe, expect, test } from 'bun:test';

import {
  LLMAN_UNCOMMENT_EXCLUDES,
  LLMAN_UNCOMMENT_PRESERVE_PATTERNS,
  UNCOMMENT_CONFIG_CANDIDATES,
  findUncommentConfig,
  patchUncommentConfig,
} from '@llman-sdd/core';

const COMPLETE_CONFIG = [
  '#:schema https://example.test/uncomment.schema.json',
  '',
  '[global]',
  'remove_todos = false',
  'preserve_patterns = [',
  '  "@llmanspec:",',
  '  "LLMANSPEC:",',
  ']',
  'exclude = [',
  '  "llmanspec/**",',
  '  ".llman-sdd/**",',
  '  ".agents/skills/llman-sdd-*/**",',
  ']',
  '',
].join('\n');

function parsedGlobal(content: string): { preserve_patterns: string[]; exclude: string[] } {
  const parsed = Bun.TOML.parse(content) as {
    global?: { preserve_patterns?: string[]; exclude?: string[] };
  };
  return {
    preserve_patterns: parsed.global?.preserve_patterns ?? [],
    exclude: parsed.global?.exclude ?? [],
  };
}

describe('findUncommentConfig', () => {
  test('returns null when no candidate exists', () => {
    expect(findUncommentConfig(() => false)).toBeNull();
  });

  test('falls back to uncomment.toml only', () => {
    expect(findUncommentConfig((path) => path === 'uncomment.toml')).toBe('uncomment.toml');
  });

  test('prefers .uncommentrc.toml over uncomment.toml', () => {
    const exists = (path: string): boolean =>
      path === '.uncommentrc.toml' || path === 'uncomment.toml';
    expect(findUncommentConfig(exists)).toBe('.uncommentrc.toml');
  });

  test('prefers .uncomment.toml when every candidate exists', () => {
    expect(findUncommentConfig(() => true)).toBe('.uncomment.toml');
    expect(UNCOMMENT_CONFIG_CANDIDATES[0]).toBe('.uncomment.toml');
  });
});

describe('patchUncommentConfig', () => {
  test('creates a [global] table from empty content', () => {
    const result = patchUncommentConfig('');
    expect(result.changed).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(result.addedPreserve).toEqual([...LLMAN_UNCOMMENT_PRESERVE_PATTERNS]);
    expect(result.addedExclude).toEqual([...LLMAN_UNCOMMENT_EXCLUDES]);
    const global = parsedGlobal(result.content);
    for (const item of LLMAN_UNCOMMENT_PRESERVE_PATTERNS)
      expect(global.preserve_patterns).toContain(item);
    for (const item of LLMAN_UNCOMMENT_EXCLUDES) expect(global.exclude).toContain(item);
  });

  test('appends a [global] table after existing tables with a blank line', () => {
    const raw = '[lint]\nrequire_issue_key = true\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('[lint]\nrequire_issue_key = true\n\n[global]\n');
    const global = parsedGlobal(result.content);
    for (const item of LLMAN_UNCOMMENT_EXCLUDES) expect(global.exclude).toContain(item);
  });

  test('preserves the schema directive, user comments and other tables', () => {
    const raw = [
      '#:schema https://example.test/uncomment.schema.json',
      '# keep this comment',
      '',
      '[global]',
      'remove_todos = false',
      'preserve_patterns = ["@llmanspec:"]',
      '',
      '[lint]',
      'require_issue_key = true',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('#:schema https://example.test/uncomment.schema.json');
    expect(result.content).toContain('# keep this comment');
    expect(result.content).toContain('[lint]\nrequire_issue_key = true');
    expect(result.content).toContain('preserve_patterns = ["@llmanspec:", "LLMANSPEC:"]');
    expect(result.addedPreserve).toEqual(['LLMANSPEC:']);
    expect(result.addedExclude).toEqual([...LLMAN_UNCOMMENT_EXCLUDES]);
  });

  test('is a no-op when every required entry is present', () => {
    const result = patchUncommentConfig(COMPLETE_CONFIG);
    expect(result.changed).toBe(false);
    expect(result.content).toBe(COMPLETE_CONFIG);
    expect(result.addedPreserve).toEqual([]);
    expect(result.addedExclude).toEqual([]);
    expect(result.warning).toBeUndefined();
  });

  test('is byte-stable across repeated patches', () => {
    const first = patchUncommentConfig('[global]\npreserve_patterns = ["@llmanspec:"]\n');
    expect(first.changed).toBe(true);
    const second = patchUncommentConfig(first.content);
    expect(second.changed).toBe(false);
    expect(second.content).toBe(first.content);
  });

  test('keeps a single-line array on one line', () => {
    const raw = '[global]\nexclude = ["llmanspec/**", ".llman-sdd/**"]\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain(
      'exclude = ["llmanspec/**", ".llman-sdd/**", ".agents/skills/llman-sdd-*/**"]',
    );
    expect(parsedGlobal(result.content).exclude).toContain('.agents/skills/llman-sdd-*/**');
  });

  test('keeps a multi-line array layout and trailing comma', () => {
    const raw = [
      '[global]',
      'exclude = [',
      '  "llmanspec/**",',
      '  ".llman-sdd/**",',
      ']',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('  ".agents/skills/llman-sdd-*/**",\n]');
    expect(parsedGlobal(result.content).exclude).toContain('.agents/skills/llman-sdd-*/**');
  });

  test('does not duplicate entries that already exist', () => {
    const raw = [
      '[global]',
      'preserve_patterns = ["@llmanspec:", "LLMANSPEC:"]',
      'exclude = [',
      '  "llmanspec/**",',
      '  ".llman-sdd/**",',
      '  ".agents/skills/llman-sdd-*/**",',
      ']',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(false);
    expect(result.content).toBe(raw);
  });

  test('refuses to overwrite broken TOML and warns', () => {
    const raw = '[global\npreserve_patterns = [\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(false);
    expect(result.content).toBe(raw);
    expect(result.warning).toContain('not valid TOML');
  });

  test('refuses to overwrite a non-array preserve_patterns', () => {
    const raw = '[global]\npreserve_patterns = "@llmanspec:"\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(false);
    expect(result.content).toBe(raw);
    expect(result.warning).toContain('preserve_patterns');
  });

  test('refuses to overwrite a non-array exclude', () => {
    const raw = '[global]\nexclude = 1\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(false);
    expect(result.content).toBe(raw);
    expect(result.warning).toContain('exclude');
  });

  test('refuses to overwrite when global is not a table', () => {
    const raw = 'global = 1\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(false);
    expect(result.content).toBe(raw);
    expect(result.warning).toContain('global');
  });

  test('preserves CRLF line endings', () => {
    const raw = '[global]\r\nexclude = ["llmanspec/**"]\r\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content.includes('\r\n')).toBe(true);
    expect(result.content.includes('\n\r')).toBe(false);
    expect(parsedGlobal(result.content).exclude).toContain('.llman-sdd/**');
  });
});

describe('patchUncommentConfig array layouts', () => {
  test('adds a comma when the last multi-line element has none', () => {
    const raw = ['[global]', 'exclude = [', '  "llmanspec/**",', '  ".llman-sdd/**"', ']', ''].join(
      '\n',
    );
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('  ".llman-sdd/**",\n');
    expect(result.content).toContain('  ".agents/skills/llman-sdd-*/**",\n]');
    expect(parsedGlobal(result.content).exclude).toEqual([
      'llmanspec/**',
      '.llman-sdd/**',
      '.agents/skills/llman-sdd-*/**',
    ]);
  });

  test('adds the missing comma before a trailing element comment', () => {
    const raw = ['[global]', 'exclude = [', '  "llmanspec/**" # keep specs', ']', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('  "llmanspec/**", # keep specs');
    expect(parsedGlobal(result.content).exclude).toContain('.llman-sdd/**');
  });

  test('keeps a comment-only line before the closing bracket', () => {
    const raw = ['[global]', 'exclude = [', '  "llmanspec/**",', '  # user comment', ']', ''].join(
      '\n',
    );
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('# user comment');
    expect(result.content).toContain(
      '  ".llman-sdd/**",\n  ".agents/skills/llman-sdd-*/**",\n  # user comment',
    );
    expect(parsedGlobal(result.content).exclude).toContain('.llman-sdd/**');
  });

  test('handles a multi-line empty array', () => {
    const raw = ['[global]', 'exclude = [', ']', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('exclude = [\n  "llmanspec/**",\n');
    expect(parsedGlobal(result.content).exclude).toEqual([
      'llmanspec/**',
      '.llman-sdd/**',
      '.agents/skills/llman-sdd-*/**',
    ]);
  });

  test('handles a first element on the opening line', () => {
    const raw = ['[global]', 'exclude = ["llmanspec/**"', ']', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('exclude = ["llmanspec/**",\n  ".llman-sdd/**",\n');
    expect(parsedGlobal(result.content).exclude).toContain('.llman-sdd/**');
  });

  test('inserts several missing entries with separators', () => {
    const raw = ['[global]', 'exclude = [', '  "llmanspec/**"', ']', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('  "llmanspec/**",\n');
    expect(result.content).toContain('  ".llman-sdd/**",\n');
    expect(result.content).toContain('  ".agents/skills/llman-sdd-*/**",\n]');
    expect(parsedGlobal(result.content).exclude).toHaveLength(3);
  });

  test('handles closing bracket on the same line as the last element', () => {
    const raw = ['[global]', 'exclude = [', '  "llmanspec/**"]', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(parsedGlobal(result.content).exclude).toEqual([
      'llmanspec/**',
      '.llman-sdd/**',
      '.agents/skills/llman-sdd-*/**',
    ]);
  });

  test('handles comma on a separate line after the last element', () => {
    const raw = ['[global]', 'exclude = [', '  "llmanspec/**"', '  ,', ']', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(parsedGlobal(result.content).exclude).toEqual([
      'llmanspec/**',
      '.llman-sdd/**',
      '.agents/skills/llman-sdd-*/**',
    ]);
  });

  test('handles TOML 1.0 four- and five-quote multiline string closings', () => {
    const raw = [
      '[global]',
      'preserve_patterns = ["""foo"""" , "LLMANSPEC:"]',
      "exclude = ['''bar''''', \"llmanspec/**\"]",
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.warning).toBeUndefined();
    const global = parsedGlobal(result.content);
    expect(global.preserve_patterns).toContain('@llmanspec:');
    expect(global.exclude).toContain('.llman-sdd/**');
  });

  test('does not mistake nested multi-line array brackets for table headers', () => {
    const raw = ['[global]', 'matrix = [', '  [1, 2],', ']', 'exclude = ["llmanspec/**"]', ''].join(
      '\n',
    );
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.warning).toBeUndefined();
    const global = parsedGlobal(result.content);
    expect(global.exclude).toEqual([
      'llmanspec/**',
      '.llman-sdd/**',
      '.agents/skills/llman-sdd-*/**',
    ]);
  });
});

describe('patchUncommentConfig table boundaries', () => {
  test('stops the [global] block at an array-of-tables header', () => {
    const raw = [
      '[global]',
      'remove_todos = false',
      '',
      '[[rules]]',
      'name = "x"',
      'exclude = ["other"]',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('[[rules]]\nname = "x"\nexclude = ["other"]');
    const parsed = Bun.TOML.parse(result.content) as {
      global: { exclude: string[] };
      rules: { exclude: string[] }[];
    };
    expect(parsed.rules[0]?.exclude).toEqual(['other']);
    for (const item of LLMAN_UNCOMMENT_EXCLUDES) expect(parsed.global.exclude).toContain(item);
  });

  test('stops the [global] block at a quoted table header containing brackets', () => {
    const raw = [
      '[global]',
      'exclude = ["llmanspec/**"]',
      '',
      '[patterns."foo[bar]"]',
      'value = 1',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('[patterns."foo[bar]"]\nvalue = 1');
    const parsed = Bun.TOML.parse(result.content) as {
      global: { exclude: string[] };
      patterns: Record<string, { value: number }>;
    };
    expect(parsed.patterns['foo[bar]']?.value).toBe(1);
    expect(parsed.global.exclude).toContain('.llman-sdd/**');
  });

  test('accepts quoted table and key names', () => {
    const raw = ['["global"]', "'exclude' = [", '  "llmanspec/**",', ']', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('\'exclude\' = [\n  "llmanspec/**",\n');
    const parsed = Bun.TOML.parse(result.content) as { global: { exclude: string[] } };
    expect(parsed.global.exclude).toContain('.agents/skills/llman-sdd-*/**');
  });
});

describe('patchUncommentConfig multi-line strings', () => {
  test('ignores a [global] header inside a multi-line string', () => {
    const raw = ['[meta]', 'desc = """', '[global]', '"""', ''].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('desc = """\n[global]\n"""');
    const parsed = Bun.TOML.parse(result.content) as {
      meta: { desc: string };
      global: { exclude: string[] };
    };
    expect(parsed.meta.desc).toContain('[global]');
    expect(parsed.global.exclude).toContain('.llman-sdd/**');
  });

  test('does not treat array text inside a multi-line string as the array end', () => {
    const raw = [
      '[global]',
      'exclude = [',
      '  "llmanspec/**",',
      '  """',
      '  weird ] " quote',
      '  """,',
      ']',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content).toContain('  """,\n  ".llman-sdd/**",');
    const parsed = Bun.TOML.parse(result.content) as { global: { exclude: string[] } };
    expect(parsed.global.exclude.some((item) => item.includes('weird ] " quote'))).toBe(true);
    expect(parsed.global.exclude).toContain('.agents/skills/llman-sdd-*/**');
  });

  test('skips a key assignment inside a multi-line string', () => {
    const raw = [
      '[global]',
      'desc = """',
      'exclude = ["fake"]',
      '"""',
      'exclude = ["llmanspec/**"]',
      '',
    ].join('\n');
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    const parsed = Bun.TOML.parse(result.content) as {
      global: { desc: string; exclude: string[] };
    };
    expect(parsed.global.desc).toContain('exclude = ["fake"]');
    expect(parsed.global.exclude).not.toContain('fake');
    expect(parsed.global.exclude).toContain('.llman-sdd/**');
  });
});

describe('patchUncommentConfig line endings', () => {
  test('normalizes mixed line endings to the dominant style', () => {
    const raw = '[global]\r\nexclude = ["llmanspec/**"]\r\n# note\n';
    const result = patchUncommentConfig(raw);
    expect(result.changed).toBe(true);
    expect(result.content.replaceAll('\r\n', '').includes('\n')).toBe(false);
    expect(result.content).toContain('# note');
    expect(parsedGlobal(result.content).exclude).toContain('.llman-sdd/**');
  });
});
