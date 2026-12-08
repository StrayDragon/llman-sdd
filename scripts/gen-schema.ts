/**
 * Generate schema artifacts from the zod SSOT and gate drift.
 *
 * Targets:
 *   artifacts/schema/configs/en/llmanspec-config.schema.json  (SddConfig, config-schema r6)
 *   artifacts/schema/theorems/llmanspec-theorem.schema.json   (TheoremDocument, r188)
 *   artifacts/schema/glossary/llmanspec-glossary.schema.json  (GlossaryDocument, r213)
 *
 * `--check [artifactPath]` exits non-zero on drift instead of writing (lefthook/CI
 * gate); an explicit artifact path compares against that copy only — the repo
 * file is never touched (r6/r188 executable acceptance: copy -> check 0 ->
 * tamper -> check != 0).
 * Run: bun run gen:schema [-- --check [artifactPath]]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

import { GlossaryDocumentSchema, TheoremDocumentSchema, sddConfigSchema } from '@llman-sdd/core';
import { z } from 'zod';

import { isVerbose } from './qa-verbose.ts';

interface SchemaTarget {
  rel: string;
  fileUrl: URL;
  title: string;
  description: string;
  schema: z.ZodType;
  io: 'input' | 'output';
}

const TARGETS: readonly SchemaTarget[] = [
  {
    rel: 'artifacts/schema/configs/en/llmanspec-config.schema.json',
    fileUrl: new URL(
      '../artifacts/schema/configs/en/llmanspec-config.schema.json',
      import.meta.url,
    ),
    title: 'SddConfig',
    description: 'SDD project configuration for llmanspec.',
    schema: sddConfigSchema,
    io: 'input',
  },
  {
    rel: 'artifacts/schema/theorems/llmanspec-theorem.schema.json',
    fileUrl: new URL('../artifacts/schema/theorems/llmanspec-theorem.schema.json', import.meta.url),
    title: 'TheoremDocument',
    description: 'One Human Theorem document (llmanspec/theorems/**/<id>.yaml).',
    schema: TheoremDocumentSchema,
    io: 'output',
  },
  {
    rel: 'artifacts/schema/glossary/llmanspec-glossary.schema.json',
    fileUrl: new URL(
      '../artifacts/schema/glossary/llmanspec-glossary.schema.json',
      import.meta.url,
    ),
    title: 'GlossaryDocument',
    description: 'One Project Glossary domain file (llmanspec/glossary/**/<domain>.yaml).',
    schema: GlossaryDocumentSchema,
    io: 'output',
  },
];

function render(target: SchemaTarget): string {
  const generated: Record<string, unknown> = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: target.title,
    description: target.description,
    ...z.toJSONSchema(target.schema, { target: 'draft-7', io: target.io }),
  };
  return `${JSON.stringify(generated, null, 2)}\n`;
}

function firstDiffLine(a: string, b: string): number {
  const left = a.split('\n');
  const right = b.split('\n');
  let line = 0;
  while (line < left.length && line < right.length && left[line] === right[line]) line += 1;
  return line + 1;
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const artifactPath = args.find((arg) => !arg.startsWith('--'));

let failed = false;
let matchedArtifact = false;
for (const target of TARGETS) {
  const serialized = render(target);
  const path = target.fileUrl.pathname;
  if (check) {
    const sameFile = artifactPath !== undefined && basename(artifactPath) === basename(path);
    if (sameFile) matchedArtifact = true;
    const comparePath = sameFile ? (artifactPath as string) : path;
    const existing = readFileSync(comparePath, 'utf8');
    if (existing !== serialized) {
      console.error(
        `schema artifact drift at ${comparePath} (first diff at line ${String(firstDiffLine(existing, serialized))}) — run \`bun run gen:schema\` to refresh`,
      );
      failed = true;
    }
    continue;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serialized);
  console.log(`wrote ${target.rel}`);
}

if (check) {
  if (artifactPath !== undefined && !matchedArtifact) {
    console.error(`unknown schema artifact target: ${artifactPath}`);
    process.exit(1);
  }
  if (failed) process.exit(1);
  if (isVerbose()) console.log('schema artifacts up to date');
}
