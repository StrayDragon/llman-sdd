import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  DEFAULT_LOCALE,
  addReq,
  addScenario,
  buildUnboundFeed,
  nextReqId,
  resolveReq,
  scaffoldSpec,
  TRANSITIONS_INTROSPECTION,
  type UnboundFeed,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  addReportOutputOptions,
  addSpecDirOption,
  CliError,
  loadCliConfig,
  loadRootSpecEntries,
  emitReport,
  resolveCommandRoot,
  resolveRootSpecsDir,
  type CliContext,
} from '../cli-shared.ts';

export function registerSpec(program: Command, ctx: CliContext): void {
  const spec = program.command('spec').description('Spec authoring helpers');

  const skeleton = spec
    .command('new')
    .description('Generate a single-track spec skeleton for a capability')
    .argument('<capability>')
    .option('--force', 'overwrite an existing spec file');
  addSpecDirOption(skeleton);
  skeleton.action((capability: string, options: { force?: boolean; directory?: string }) => {
    // r109/r115: locale 属命中实例根的配置,`--directory` 指向子根时不得读启动根
    const locale =
      loadCliConfig(resolveCommandRoot(ctx, options.directory))?.locale ?? DEFAULT_LOCALE;
    const specsDir = resolveRootSpecsDir(options.directory, ctx.io);
    const path = join(specsDir, `${capability}.feature`);
    if (!options.force && existsSync(path)) {
      throw new CliError(`spec already exists: ${path} (use --force to overwrite)`);
    }
    const written = scaffoldSpec(ctx.io, specsDir, capability, locale, {
      force: options.force,
    });
    console.log(`wrote ${written}`);
  });

  const nextReq = spec
    .command('next-req-id')
    .description('Allocate the next global req id (max in use + 1, rN)');
  addReportOutputOptions(nextReq, { outputHint: 'json {reqId}; toon default' });
  addSpecDirOption(nextReq);
  nextReq.action(
    (options: { json?: boolean; output?: string; compactJson?: boolean; directory?: string }) => {
      const reqId = nextReqId(ctx.io, resolveRootSpecsDir(options.directory, ctx.io));
      emitReport({ reqId }, options, () => reqId);
    },
  );

  const addReqCmd = spec
    .command('add-req')
    .alias('add-requirement')
    .description('Append a 规则: block (with @req handle) to a capability spec')
    .argument('<capability>')
    .argument('<req_id>')
    .requiredOption('--title <title>', 'rule title')
    .requiredOption(
      '--statement <statement>',
      'rule statement (free text; multiple lines via \\n)',
    );
  addSpecDirOption(addReqCmd);
  addReqCmd.action(
    (
      capability: string,
      reqId: string,
      options: { title: string; statement: string; directory?: string },
    ) => {
      const io = ctx.io;
      const path = addReq(
        io,
        resolveRootSpecsDir(options.directory, ctx.io),
        loadRootSpecEntries(options.directory, ctx.io),
        {
          capability,
          reqId,
          title: options.title,
          statement: options.statement,
        },
      );
      console.log(path);
    },
  );

  const addScenarioCmd = spec
    .command('add-scenario')
    .description('Insert a nested 场景: under the named rule in a spec')
    .argument('<capability>')
    .argument('<req_id>')
    .argument('<scenario_id>')
    .option('--given <given>', 'Given step (optional)')
    .requiredOption('--when <when>', 'When step')
    .requiredOption('--then <then>', 'Then step');
  addSpecDirOption(addScenarioCmd);
  addScenarioCmd.action(
    (
      capability: string,
      reqId: string,
      scenarioId: string,
      options: { given?: string; when: string; then: string; directory?: string },
    ) => {
      const io = ctx.io;
      const path = addScenario(
        io,
        resolveRootSpecsDir(options.directory, ctx.io),
        loadRootSpecEntries(options.directory, ctx.io),
        {
          capability,
          reqId,
          scenarioId,
          given: options.given,
          when: options.when,
          thenText: options.then,
        },
      );
      console.log(path);
    },
  );

  const resolveReqCmd = spec
    .command('resolve-req')
    .description('Resolve an rN to its capability and statement')
    .argument('<req_id>');
  addSpecDirOption(resolveReqCmd);
  resolveReqCmd.action((reqId: string, options: { directory?: string }) => {
    const resolved = resolveReq(loadRootSpecEntries(options.directory, ctx.io), reqId);
    if (resolved === null) {
      throw new CliError(`req id not found: ${reqId}`);
    }
    console.log(`reqId: ${resolved.reqId}`);
    console.log(`capability: ${resolved.capability}`);
    console.log(`title: ${resolved.title}`);
    console.log(`statement: ${resolved.statement.replaceAll('\n', ' ')}`);
    console.log('harness:');
    for (const h of resolved.harness) console.log(`  - ${h}`);
  });

  const transitions = spec
    .command('transitions')
    .description('Show transition-table validation rules: alias families, tags, gates');
  addSpecDirOption(transitions);
  transitions.action((options: { directory?: string }) => {
    // r109: 本命令输出为静态内省,无实例根语义;仍按「豁免外全部命令声明并接受
    // --directory」声明该选项,并仅在显式给出时经同一根发现算子校验(无实例报域错误)。
    if (options.directory !== undefined) resolveCommandRoot(ctx, options.directory);
    const info = TRANSITIONS_INTROSPECTION;
    console.log(info.note);
    console.log('columns:');
    for (const [role, fam] of Object.entries(info.columnFamilies)) {
      console.log(`  ${role}: ${fam.required.join(' | ')}`);
      if (fam.optional.length > 0) console.log(`    optional: ${fam.optional.join(' | ')}`);
    }
    console.log(`discovery: ${info.discovery}`);
    console.log('tags:');
    for (const t of info.tags) console.log(`  ${t.tag} — ${t.semantics}`);
    console.log('gates:');
    for (const g of info.gates) console.log(`  - ${g}`);
  });

  const unbound = spec
    .command('unbound')
    .description('List unbound requirements (no runnable nested scenario) for implementation')
    .option('--limit <N>', 'max entries to return (default 1; 0 = all)');
  addReportOutputOptions(unbound);
  addSpecDirOption(unbound);
  unbound.action(
    (options: {
      limit?: string;
      output?: string;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      const raw = options.limit ?? '1';
      if (!/^\d+$/u.test(raw)) {
        throw new CliError(`invalid --limit: ${raw} (non-negative integer)`, 2);
      }
      const limit = Number(raw);
      const feed: UnboundFeed = buildUnboundFeed(
        loadRootSpecEntries(options.directory, ctx.io),
        limit,
      );
      emitReport(feed, options, () => {
        const lines = [`spec unbound: ${feed.returned} shown of ${feed.total} total`];
        for (const r of feed.requirements) {
          lines.push(`  - [${r.reqId}] ${r.featurePath} :: ${r.title}`);
          for (const line of r.statement.split('\n')) lines.push(`      ${line}`);
        }
        if (feed.hint !== '') lines.push(feed.hint);
        return lines.join('\n');
      });
    },
  );
}
