import { GRAPH_OUTPUT_MODES, graphCycles, graphHuman, graphMermaid } from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  cliMaxScanDepth,
  CliError,
  noteDisabledModuleRead,
  type CliContext,
  addSpecDirOption,
  resolveCommandRoot,
} from '../cli-shared.ts';

export function registerGraph(program: Command, ctx: CliContext): void {
  const graph = program
    .command('graph')
    .description('Generate a change dependency graph (mermaid code or human terminal art)')
    .argument('[change]', 'seed change id (BFS over depends_on)')
    .option('--format <format>', 'output format', 'mermaid')
    .option(
      '--output <mode>',
      'output mode: code (default, raw mermaid) | human (terminal art)',
      'code',
    )
    .option(
      '--scope <scope>',
      'scope: active (default) | deferred | all (comma-separated)',
      'active',
    )
    .option(
      '--depth <n>',
      'expansion depth: 0 = scope only, 1 = direct deps (default), N = recursive',
    )
    .option('--check', 'check for depends_on dependency cycles and exit non-zero if found', false);
  addSpecDirOption(graph);
  graph.action(
    (
      change: string | undefined,
      options: {
        format: string;
        output: string;
        scope?: string;
        depth?: string;
        check?: boolean;
        directory?: string;
      },
    ) => {
      if (options.format !== 'mermaid') {
        throw new CliError(`unsupported --format: ${options.format} (mermaid only)`, 2);
      }
      if (!GRAPH_OUTPUT_MODES.includes(options.output as (typeof GRAPH_OUTPUT_MODES)[number])) {
        throw new CliError(`unsupported --output: ${options.output} (code or human only)`, 2);
      }
      const depth = options.depth !== undefined ? Number(options.depth) : undefined;
      if (depth !== undefined && (!Number.isInteger(depth) || depth < 0)) {
        throw new CliError(`invalid --depth: ${options.depth}`, 2);
      }
      const graphOpts = {
        scope: options.scope,
        depth: depth ?? 1,
        seed: change,
        maxScanDepth: cliMaxScanDepth(program),
      };
      const root = resolveCommandRoot(ctx, options.directory);
      noteDisabledModuleRead(root, 'changes');
      const cycles = graphCycles(ctx.io, root, graphOpts);
      if (options.check && cycles.length > 0) {
        const paths = cycles.map((c) => c.join(' -> ')).join('\n');
        throw new CliError(`检测到 depends_on 依赖环：\n${paths}`, 1);
      }
      if (!options.check && cycles.length > 0) {
        const paths = cycles.map((c) => c.join(' -> ')).join('; ');
        console.error(`[WARNING] 检测到 depends_on 依赖环：${paths}`);
      }
      if (options.output === 'human') {
        console.log(graphHuman(ctx.io, root, graphOpts));
        return;
      }
      console.log(graphMermaid(ctx.io, root, graphOpts).join('\n'));
    },
  );
}
