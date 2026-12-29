import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  SKILL_PACKAGES,
  checkSkillVersions,
  skillCandidates,
  discoverRoots,
  hintForInitNext,
  isValidRoot,
  readInstalledSkillEntries,
  refreshSubRootBlocks,
  resolveInstanceRoot,
  runInit,
  scanInstalledSkills,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  CliError,
  emitCliHint,
  loadCliConfig,
  loadCliModules,
  skillSurfaceRoot,
  templateIo,
  version,
  type CliContext,
} from '../cli-shared.ts';
import { makeCliGit, makeIo } from '../io.ts';
import { progressNote } from '../progress.ts';

/**
 * r93: the repo-root instance (git toplevel, or outside any repo) carries the
 * agent skill surface; a sub-root init defaults to blocks-only. `--skills`
 * opts a sub-root in.
 */
function isRepoRootInstance(root: string): boolean {
  const toplevel = makeCliGit(root).runOpt(['rev-parse', '--show-toplevel']);
  return toplevel === null || resolve(toplevel) === root;
}

export function registerInit(program: Command, _ctx: CliContext): void {
  program
    .command('init')
    .description('Initialize llmanspec in your project (--update to refresh existing)')
    .argument('[path]', 'target directory (created when missing; defaults to cwd)')
    .option('--update', 'refresh an existing installation')
    .option(
      '--skills',
      'inject .agents/skills at a sub-root instance (repo-root instances always inject)',
    )
    .option(
      '--locale <locale>',
      'locale for generated templates (explicit config.yaml locale wins; fills a missing key; built-in default zh-Hans)',
    )
    .option('--lang <locale>', 'alias of --locale')
    .option('--check', 'check installed llman-sdd skill versions against this CLI (no writes)')
    .action(
      (
        path: string | undefined,
        options: {
          update?: boolean;
          skills?: boolean;
          locale?: string;
          lang?: string;
          check?: boolean;
        },
      ) => {
        if (options.locale !== undefined && options.lang !== undefined) {
          throw new CliError('--locale and --lang are mutually exclusive (they are aliases)');
        }
        if (options.check === true && options.update === true) {
          throw new CliError('--check and --update are mutually exclusive');
        }
        let root = process.cwd();
        if (path !== undefined) {
          root = resolve(path);
          if (options.check !== true) mkdirSync(root, { recursive: true });
        }
        if (options.check === true) {
          const surfaceRoot = skillSurfaceRoot(root);
          const scanRoot =
            scanInstalledSkills(makeIo(surfaceRoot)).readable === 0 && surfaceRoot !== root
              ? root
              : surfaceRoot;
          const skills = readInstalledSkillEntries(makeIo(scanRoot)).map((entry) => ({
            name: entry.name,
            markdown: entry.markdown ?? '',
          }));
          const cliConfig = loadCliConfig(scanRoot);
          const result = checkSkillVersions(
            skills,
            version,
            cliConfig ? skillCandidates(cliConfig) : SKILL_PACKAGES.map((pkg) => pkg.name),
          );
          if (!result.ok) throw new CliError(result.message, 1);
          console.log(result.message);
          return;
        }
        const io = makeIo(root);
        const warn = (message: string): void => {
          console.error(message);
        };
        if (!isValidRoot(join(root, 'llmanspec'), io)) {
          const ancestor = resolveInstanceRoot(root, io);
          if (ancestor !== null) {
            warn(
              `[WARNING] ${root} 尚未存在 llman-sdd 实例，将新建独立实例（最近既有实例：${ancestor}）`,
            );
          }
        }
        const repoRootInstance = isRepoRootInstance(root);
        progressNote('init.generate', root);
        const result = runInit(io, templateIo, {
          update: options.update ?? false,
          locale: options.locale ?? options.lang,
          skills: options.skills === true || repoRootInstance,
          version,
          uncomment: repoRootInstance,
          onWarning: warn,
        });
        let swept = '';
        if (options.update ?? false) {
          const toplevel = makeCliGit(root).runOpt(['rev-parse', '--show-toplevel']);
          const sweepStart = toplevel !== null ? resolve(toplevel) : root;
          const subRoots = discoverRoots(sweepStart, makeIo(sweepStart)).filter(
            (r) => r.rootDir !== root,
          );
          const refreshed: string[] = [];
          for (const sub of subRoots) {
            if (refreshSubRootBlocks(makeIo(sub.rootDir), templateIo, version, warn)) {
              refreshed.push(sub.rootDir);
            }
          }
          if (refreshed.length > 0) swept = `，已刷新受管块：${refreshed.join(', ')}`;
        }
        const removed = result.removed.length > 0 ? `，已移除：${result.removed.join(', ')}` : '';
        const uncommentNote =
          result.uncomment?.changed === true
            ? `，已更新 ${result.uncomment.path}（+${String(result.uncomment.addedPreserve.length)} preserve，+${String(result.uncomment.addedExclude.length)} exclude）`
            : '';
        console.log(
          `已初始化 llmanspec（${String(result.skills.length)} 个技能${removed}${swept}${uncommentNote}）`,
        );
        if (options.update !== true) {
          emitCliHint(hintForInitNext({ specsEnabled: loadCliModules(root).specs }), 'human');
        }
      },
    );
}
