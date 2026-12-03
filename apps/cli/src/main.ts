#!/usr/bin/env bun
import { realpathSync } from 'node:fs';

import { CliError, makeCliContext } from './cli-shared.ts';
import { createProgram } from './program.ts';

function commandChain(argv: string[]): string {
  const program = createProgram(makeCliContext());
  let node = program;
  let chain = '';
  let rest = argv.slice(2);
  while (rest.length > 0) {
    let child;
    for (const cmd of node.commands) {
      if (cmd.name() === rest[0]) {
        child = cmd;
        break;
      }
    }
    if (child === undefined) break;
    chain += ` ${child.name()}`;
    node = child;
    rest = rest.slice(1);
  }
  return chain;
}

async function main(): Promise<void> {
  const program = createProgram(makeCliContext());
  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    const comErr = error as { code?: string; exitCode?: number; message?: string };
    if (
      comErr?.code === 'commander.version' ||
      comErr?.code === 'commander.help' ||
      comErr?.code === 'commander.helpDisplayed' ||
      comErr?.exitCode === 0
    ) {
      return;
    }

    const commanderMsg = String(comErr?.message ?? '');
    const stripCommanderPrefix = (text: string): string => text.replace(/^error:\s*/u, '');

    if (typeof comErr?.code === 'string' && comErr.code.startsWith('commander.')) {
      const rootExcess =
        comErr.code === 'commander.excessArguments' &&
        process.argv.length > 2 &&
        !program.commands.some((c) => c.name() === process.argv[2]);
      if (rootExcess) {
        console.error(`Error: unknown command '${process.argv[2] as string}'`);
        process.exitCode = 2;
        return;
      }
      console.error(`Error: ${stripCommanderPrefix(commanderMsg)}`);
      process.exitCode = 2;
      return;
    }

    if (comErr?.code === 'commander.unknownOption') {
      const raw = stripCommanderPrefix(commanderMsg);
      const arg = raw.replace(/^unknown option ['"]/u, '').replace(/['"]?\s*$/u, '') ?? '';
      const chain = commandChain(process.argv);
      console.error(`Error: unknown option '${arg}'`);
      console.error('');
      console.error(`Usage: llman-sdd${chain} [OPTIONS]`);
      console.error('');
      console.error("For more information, try '--help'.");
      process.exitCode = 2;
      return;
    }
    if (comErr?.code === 'commander.unknownCommand') {
      const raw = stripCommanderPrefix(commanderMsg);
      console.error(
        `Error: unknown command '${raw.replace(/^unknown command ['"]/u, '').replace(/['"]?\s*$/u, '')}'`,
      );
      process.exitCode = 2;
      return;
    }
    if (comErr instanceof CliError) {
      const message = stripCommanderPrefix(comErr.message);
      if (message !== '') {
        console.error(message.startsWith('Error: ') ? message : `Error: ${message}`);
      }
      process.exitCode = comErr.exitCode;
      return;
    }

    const message = stripCommanderPrefix(error instanceof Error ? error.message : String(error));
    console.error(message.startsWith('Error: ') ? message : `Error: ${message}`);
    process.exitCode = 1;
  }
}

/**
 * r107 execution guard with the Node 24.0/24.1 fallback: `import.meta.main`
 * is undefined there (introduced in v24.2.0), so a bare check would silently
 * skip every invocation. Compiled single-binary builds (`build-binary.ts`)
 * also define `LLMAN_SDD_DEV_BUILD_COMPILED=1` because Bun 1.4.5's
 * `Bun.build({ compile })` sets `import.meta.main` to `false` for Windows
 * targets. The fallback compares the realpath-normalized `process.argv[1]`
 * against this module's path — argv may be missing and the realpath may fail,
 * both fold to "not the entry".
 */
const isEntry =
  process.env.LLMAN_SDD_DEV_BUILD_COMPILED === '1' ||
  (import.meta.main ??
    (() => {
      try {
        const invoked = process.argv[1];
        if (invoked === undefined) return false;
        return realpathSync(invoked) === realpathSync(import.meta.filename);
      } catch {
        return false;
      }
    })());

if (isEntry) await main();
