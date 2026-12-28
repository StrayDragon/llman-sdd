/**
 * T17 program factory (cli r107): builds the full command tree WITHOUT
 * parsing argv or running any action. Importing this module (or calling
 * `createProgram`) must never execute a command — `main.ts` is the only
 * assembly+run entry.
 *
 * Assembly order is load-bearing: commander children copy _exitCallback at
 * creation time, so exitOverride/configureOutput must run before any
 * `registerXxx` call, and the register calls below must keep the original
 * top-level command order (help text renders in registration order).
 */
import { Command } from 'commander';

import {
  CliError,
  loadCliModules,
  resolveCommandRoot,
  versionDisplay,
  type CliContext,
} from './cli-shared.ts';
import { registerChange } from './commands/change.ts';
import { registerConfig } from './commands/config.ts';
import { registerGlossary } from './commands/glossary.ts';
import { registerGraph } from './commands/graph.ts';
import { registerInit } from './commands/init.ts';
import { registerList } from './commands/list.ts';
import { registerProject } from './commands/project.ts';
import { registerReview } from './commands/review.ts';
import { registerSelf } from './commands/self.ts';
import { registerShow } from './commands/show.ts';
import { registerSpec } from './commands/spec.ts';
import { registerStudio } from './commands/studio.ts';
import { registerTheorem } from './commands/theorem.ts';
import { registerValidate } from './commands/validate.ts';

export function createProgram(ctx: CliContext): Command {
  const program = new Command();

  program.exitOverride();
  program.configureOutput({ outputError: () => {} });

  program
    .name('llman-sdd')
    .description('Spec-driven development workflow')
    .version(versionDisplay());
  program.option(
    '--max-scan-depth <n>',
    'max depth when scanning llmanspec/changes/ for proposal.md (min 1, default 8)',
    '8',
  );
  program.action(() => {
    program.help();
  });

  registerInit(program, ctx);
  registerValidate(program, ctx);
  registerChange(program, ctx);
  registerList(program, ctx);
  registerShow(program, ctx);
  registerGraph(program, ctx);
  registerSpec(program, ctx);
  registerProject(program, ctx);
  registerReview(program, ctx);
  registerConfig(program, ctx);
  registerSelf(program, ctx);
  registerStudio(program, ctx);
  registerTheorem(program, ctx);
  registerGlossary(program, ctx);

  program.hook('preAction', (_thisCommand, actionCommand) => {
    if (actionCommand.commands.length > 0) return;
    let cursor: Command | null = actionCommand;
    let underStudio = false;
    while (cursor !== null) {
      if (cursor.name() === 'studio') underStudio = true;
      cursor = cursor.parent;
    }
    if (!underStudio) return;
    const opts = actionCommand.optsWithGlobals() as { directory?: string };
    let root: string;
    try {
      root = resolveCommandRoot(ctx, opts.directory);
    } catch {
      return;
    }
    let specsEnabled = true;
    try {
      specsEnabled = loadCliModules(root).specs;
    } catch {
      return;
    }
    if (!specsEnabled) {
      throw new CliError(
        '规格 (specs) 可选模块配置已关闭，Studio 工作台整组不可用；如需使用请先在 llmanspec/config.yaml 的 modules 段启用 specs（改为 true 或删除该键）',
        1,
      );
    }
  });

  const attachPureParentUsage = (group: Command): void => {
    group.action(() => {
      group.outputHelp({ error: true });
      throw new CliError('', 2);
    });
  };
  for (const name of ['change', 'spec', 'project', 'self', 'studio', 'theorem', 'glossary']) {
    const group = program.commands.find((c) => c.name() === name);
    if (group === undefined) continue;
    attachPureParentUsage(group);
    if (name === 'studio') {
      for (const subName of ['state', 'comment']) {
        const subGroup = group.commands.find((c) => c.name() === subName);
        if (subGroup !== undefined) attachPureParentUsage(subGroup);
      }
    }
  }

  return program;
}
