import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkFile } from '../../scripts/check-file-hygiene.ts';

function tempFile(name: string, content: string | Buffer): { root: string; file: string } {
  const root = mkdtempSync(join(tmpdir(), 'llman-sdd-hygiene-'));
  const file = join(root, name);
  writeFileSync(file, content);
  return { root, file };
}

describe('check-file-hygiene', () => {
  test('trims trailing whitespace and adds the final newline', () => {
    const { root, file } = tempFile('a.txt', 'one   \ntwo\t');
    try {
      const result = checkFile(file, { write: true });
      expect(result.errors).toEqual([]);
      expect(result.changed).toBe(true);
      expect(readFileSync(file, 'utf8')).toBe('one\ntwo\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('keeps markdown hard line breaks', () => {
    const { root, file } = tempFile('a.md', 'line  \nnext\n');
    try {
      const result = checkFile(file, { write: true });
      expect(result.changed).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe('line  \nnext\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('leaves an empty file unchanged', () => {
    const { root, file } = tempFile('empty.txt', '');
    try {
      const result = checkFile(file, { write: true });
      expect(result.errors).toEqual([]);
      expect(result.changed).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe('');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('skips binary files', () => {
    const { root, file } = tempFile('a.bin', Buffer.from([0, 1, 2]));
    try {
      const result = checkFile(file, { write: true });
      expect(result.errors).toEqual([]);
      expect(result.changed).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('rejects files above 1000KB', () => {
    const { root, file } = tempFile('big.txt', Buffer.alloc(1000 * 1024 + 1, 97));
    try {
      const result = checkFile(file, { write: true });
      expect(result.errors.length).toBe(1);
      expect(result.errors[0]).toContain('exceeds');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('passes empty YAML but rejects multi-document YAML', () => {
    const empty = tempFile('empty.yaml', '');
    const multi = tempFile('multi.yaml', 'a: 1\n---\nb: 2\n');
    try {
      expect(checkFile(empty.file, { write: false }).errors).toEqual([]);
      const result = checkFile(multi.file, { write: false });
      expect(result.errors.length).toBe(1);
      expect(result.errors[0]).toContain('expected single YAML document');
    } finally {
      rmSync(empty.root, { recursive: true, force: true });
      rmSync(multi.root, { recursive: true, force: true });
    }
  });

  test('rejects invalid YAML', () => {
    const { root, file } = tempFile('bad.yaml', 'a: [\n');
    try {
      const result = checkFile(file, { write: false });
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]).toContain('YAML parse error');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('--check mode reports changes without writing', () => {
    const { root, file } = tempFile('a.txt', 'one   ');
    try {
      const result = checkFile(file, { write: false });
      expect(result.changed).toBe(true);
      expect(readFileSync(file, 'utf8')).toBe('one   ');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
