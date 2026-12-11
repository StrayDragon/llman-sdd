/**
 * Generate builtin glossary terms from the repository glossary SSOT.
 *
 * Reads the tag terms from `llmanspec/glossary/sdd.yaml`, selects the builtin
 * term ids, and writes a static `BUILTIN_TERMS` module for `packages/core`
 * (zero-IO distribution). `--check` exits non-zero on drift; `--target` points
 * the check at another file for drift tests.
 * Run: bun run gen:builtin-glossary [-- --check [--target <path>]]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GlossaryDocumentSchema, type GlossaryTerm } from '@llman-sdd/core';
import { parse } from 'yaml';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = join(REPO_ROOT, 'llmanspec/glossary/sdd.yaml');
const DEFAULT_TARGET = join(REPO_ROOT, 'packages/core/src/glossary/builtin-terms.generated.ts');

const BUILTIN_TERM_IDS = ['spec-tag', 'graph-tag', 'anchor-tag'] as const;

function renderTerms(terms: readonly GlossaryTerm[]): string {
  return `import type { GlossaryTerm } from './schema.ts';\n\nexport const BUILTIN_TERMS: readonly GlossaryTerm[] = ${JSON.stringify(terms, null, 2)};\n`;
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const targetIndex = args.indexOf('--target');
const target = targetIndex === -1 ? DEFAULT_TARGET : args[targetIndex + 1];

if (target === undefined) {
  console.error('--target requires a path');
  process.exit(2);
}

const document = GlossaryDocumentSchema.parse(parse(readFileSync(SOURCE, 'utf8')));
const byId = new Map(document.terms.map((term) => [term.id, term]));
const terms = BUILTIN_TERM_IDS.map((id) => {
  const term = byId.get(id);
  if (term === undefined) throw new Error(`missing term ${id} in ${relative(REPO_ROOT, SOURCE)}`);
  return term;
});
const expected = renderTerms(terms);

if (check) {
  const actual = existsSync(target) ? readFileSync(target, 'utf8') : null;
  if (actual !== expected) {
    console.error(`[drift] ${relative(REPO_ROOT, target)}`);
    console.error('rerun: bun scripts/gen-builtin-glossary.ts');
    process.exit(1);
  }
  console.log('builtin glossary terms up to date');
} else {
  writeFileSync(target, expected);
  console.log(`wrote builtin glossary terms to ${relative(REPO_ROOT, target)}`);
}
