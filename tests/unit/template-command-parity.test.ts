import { expect, test } from 'bun:test';
// Template↔CLI command-parity gate (monorepo-structure r67).
//
// Scans every literal `llman-sdd <path> ... --<flag>` reference in the
// template sources (packages/core/templates/**) and verifies it against the
// real CLI surface. Catches drift like a template teaching `show --json` when
// the command only accepts `--output json`.
// Rendered artifacts (.agents/skills, golden baselines) are downstream of the
// templates — the source being clean implies they are.
//
// The surface is read from the SAME factory main.ts assembles (createProgram,
// cli r107) instead of probing `<path> --help` in a child process: a subprocess
// probe costs one bun spawn per distinct command path (~32 here), which pushed
// this gate past bun's 5s default timeout under CI load. Reading the command
// tree also makes the unknown-path branch real — `bun <cli> <typo> --help`
// exits 0 with root help, so the probe could never fail a typo'd command.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { makeCliContext } from '../../apps/cli/src/cli-shared.ts';
import { createProgram } from '../../apps/cli/src/program.ts';
import { REPO_ROOT } from '../helpers/spawn.ts';

const TEMPLATES_DIR = join(REPO_ROOT, 'packages', 'core', 'templates');

function collectMarkdown(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectMarkdown(full));
    } else if (entry.endsWith('.md')) {
      out.push(full);
    }
  }
  return out.toSorted();
}

interface CommandRef {
  file: string;
  /** Command path words after `llman-sdd`, e.g. ["change", "finalize"]. */
  path: string[];
  /** Long flags referenced on the same line, e.g. ["--output", "--type"]. */
  flags: string[];
}

// A reference is a literal invocation, so `llman-sdd` must OPEN it: at line
// start (after optional list/quote indentation) or right after a backtick.
// Prose that merely mentions the binary — e.g. the version-drift notice
// `[NOTE] ... scaffolded with llman-sdd X; installed CLI is Y` — is not a
// reference, and its surrounding words must not be read as a command path.
const REF_PATTERN = /llman-sdd\s+([^`|\n>—（]+)/gu;
const INVOCATION_START = /^\s*(?:[-*+]\s+|\d+\.\s+)?$/u;
const PATH_WORD = /^[a-z][a-z0-9-]*$/u;

function extractRefs(file: string, text: string): CommandRef[] {
  const refs: CommandRef[] = [];
  for (const line of text.split('\n')) {
    for (const m of line.matchAll(REF_PATTERN)) {
      const raw = m[1];
      if (raw === undefined) continue;
      const head = line.slice(0, m.index);
      if (!INVOCATION_START.test(head) && !head.endsWith('`')) continue;
      const tokens = raw
        .trim()
        .split(/\s+/u)
        .filter((t) => t !== '');
      const path: string[] = [];
      const flags: string[] = [];
      for (const token of tokens) {
        if (token.startsWith('--')) {
          // `--flag=value` registers the bare long name.
          flags.push(token.split('=')[0] as string);
          continue;
        }
        // A word only continues the command path while no flag has been seen
        // (`graph c50 --depth 2` → path stays ["graph"]); whether it really is
        // a subcommand or a positional is settled against the tree below.
        if (flags.length === 0 && path.length < 2 && PATH_WORD.test(token)) {
          path.push(token);
        }
      }
      if (path.length > 0) refs.push({ file, path, flags });
    }
  }
  return refs;
}

type Command = ReturnType<typeof createProgram>;

/** Long flags registered on one command node (its own, not inherited). */
function ownLongFlags(cmd: Command): string[] {
  return cmd.options.flatMap((o) => (typeof o.long === 'string' ? [o.long] : []));
}

/** Declared positional arguments of a command node. */
function positionalArgs(cmd: Command): string[] {
  return cmd.registeredArguments.map((a) => a.name());
}

/**
 * Resolve `path` against the tree. The first word MUST be a registered
 * subcommand of the root (a typo'd command is drift, not prose). Each further
 * word descends only when a child of that name exists; when it does not it is
 * a positional VALUE, which is only legal if the current command declares a
 * positional argument — `graph c50` is a change id, `change bogus` is drift.
 */
function resolvePath(
  root: Command,
  path: readonly string[],
): { ok: true; node: Command } | { ok: false; reason: string } {
  const [first, ...rest] = path;
  const start = root.commands.find((c) => c.name() === first);
  if (start === undefined) {
    return { ok: false, reason: `unknown command "${String(first)}"` };
  }
  let node: Command = start;
  for (const word of rest) {
    const child = node.commands.find((c) => c.name() === word);
    if (child !== undefined) {
      node = child;
      continue;
    }
    if (positionalArgs(node).length === 0 && node.commands.length > 0) {
      return { ok: false, reason: `unknown subcommand "${word}" of "${node.name()}"` };
    }
    break;
  }
  return { ok: true, node };
}

test('template command references match the CLI surface (r67)', () => {
  const files = collectMarkdown(TEMPLATES_DIR);
  const refs: CommandRef[] = [];
  for (const file of files) {
    refs.push(...extractRefs(file, readFileSync(file, 'utf8')));
  }
  expect(refs.length).toBeGreaterThan(0);

  const program = createProgram(makeCliContext(REPO_ROOT));
  // Program-level flags (e.g. --max-scan-depth) are accepted by every
  // subcommand at runtime via commander's global-option propagation, even
  // though they only appear in the top-level help.
  const globalFlags = new Set(ownLongFlags(program));

  const violations: string[] = [];
  const seenFlagsPerPath = new Map<string, Set<string>>();

  for (const ref of refs) {
    const key = ref.path.join(' ');
    const resolved = resolvePath(program, ref.path);
    if (!resolved.ok) {
      violations.push(`[${ref.file}] llman-sdd ${key} → ${resolved.reason}`);
      continue;
    }
    let checked = seenFlagsPerPath.get(key);
    if (!checked) {
      checked = new Set<string>();
      seenFlagsPerPath.set(key, checked);
    }
    const known = new Set([...ownLongFlags(resolved.node), ...globalFlags]);
    for (const flag of ref.flags) {
      if (checked.has(flag)) continue;
      checked.add(flag);
      if (!known.has(flag)) {
        violations.push(`[${ref.file}] llman-sdd ${key} ${flag} → flag not registered on command`);
      }
    }
  }

  expect(violations).toEqual([]);
});
