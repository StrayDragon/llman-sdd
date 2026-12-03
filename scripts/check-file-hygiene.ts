/**
 * Auto-fix trailing whitespace and missing EOF newlines, reject large files and multi-document YAML.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';

import { parseAllDocuments } from 'yaml';

export interface HygieneResult {
  file: string;
  changed: boolean;
  errors: string[];
}

const MAX_BYTES = 1000 * 1024;

function isMarkdown(file: string): boolean {
  return /\.md$/i.test(file);
}

function isYaml(file: string): boolean {
  return /\.ya?ml$/i.test(file);
}

function isBinary(buffer: Buffer): boolean {
  const limit = Math.min(buffer.length, 8000);
  for (let index = 0; index < limit; index += 1) {
    if (buffer[index] === 0) return true;
  }
  return false;
}

function normalizeText(content: string, file: string): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const markdown = isMarkdown(file);
  const fixed = lines.map((line) => {
    if (markdown && / {2}$/.test(line)) return line;
    return line.replace(/[ \t]+$/, '');
  });
  let result = fixed.join(eol);
  if (content.length > 0 && !result.endsWith('\n')) result += eol;
  return result;
}

export function checkFile(file: string, options: { write: boolean }): HygieneResult {
  const errors: string[] = [];
  if (!existsSync(file)) return { file, changed: false, errors };
  const size = statSync(file).size;
  if (size > MAX_BYTES) {
    errors.push('[' + file + '] file exceeds ' + MAX_BYTES + ' bytes');
    return { file, changed: false, errors };
  }
  const buffer = readFileSync(file);
  if (isBinary(buffer)) return { file, changed: false, errors };
  const content = buffer.toString('utf8');
  if (isYaml(file)) {
    const documents = parseAllDocuments(content);
    if (documents.length > 1) {
      errors.push('[' + file + '] expected single YAML document, got ' + documents.length);
    } else {
      const document = documents[0];
      if (document !== undefined) {
        for (const error of document.errors) {
          errors.push('[' + file + '] YAML parse error: ' + error.message);
        }
      }
    }
  }
  const fixed = normalizeText(content, file);
  const changed = fixed !== content;
  if (changed && options.write) writeFileSync(file, fixed);
  return { file, changed, errors };
}

function collectAllFiles(): string[] {
  const result = spawnSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      encoding: 'utf8',
    },
  );
  if (result.status !== 0 || result.stdout.length === 0) return [];
  return result.stdout.split('\0').filter((file) => file !== '');
}

function main(): void {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const all = args.includes('--all');
  const explicit = args.filter((arg) => !arg.startsWith('--'));
  const files = (all || explicit.length === 0 ? collectAllFiles() : explicit).filter(
    (file) => !file.includes('.agents/skills/'),
  );
  let failed = false;
  for (const file of files) {
    if (!existsSync(file)) continue;
    const result = checkFile(file, { write: !check });
    for (const error of result.errors) {
      console.error(error);
      failed = true;
    }
    if (result.changed) {
      if (check) {
        console.error('[hygiene] ' + file + ': needs whitespace/EOF fix');
        failed = true;
      } else {
        console.error('[hygiene] fixed ' + relative(process.cwd(), file));
      }
    }
  }
  if (failed) process.exit(1);
}

if (import.meta.main) main();
