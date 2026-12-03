import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  collectChanges,
  collectSpecs,
  morphologyOf,
  renderMachine,
  showChangeJson,
  specIdOf,
  discoverSpecs,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  addReportOutputOptions,
  addSpecDirOption,
  CliError,
  cliMaxScanDepth,
  formatNotFound,
  loadRootSpecEntries,
  reRootContext,
  specsPrefixFor,
  resolveCommandRoot,
  resolveChangeIdOrExit,
  resolveRootSpecsDirTolerant,
  type CliContext,
} from '../cli-shared.ts';

function hasSection(proposal: string, heading: string): boolean {
  return (
    new RegExp(`^## ${heading.replace(/[/\\]/u, '')}\\s*$`, 'mu').test(proposal) ||
    proposal.includes(`## ${heading}`)
  );
}

function renderSpecJson(
  entries: ReturnType<typeof loadRootSpecEntries>,
  item: string,
  opts: { metaOnly: boolean; noScenarios: boolean },
): Record<string, unknown> {
  const entry = entries.find((e) => specIdOf(e) === item);
  const doc = entry?.doc as
    | {
        header: { capability: string | null; purpose: string | null };
        rules: {
          reqId: string;
          title: string;
          description: string;
          scenarios: {
            name: string;
            steps: { kind: string; text: string }[];
          }[];
        }[];
        orphans: { name: string; steps: { kind: string; text: string }[] }[];
      }
    | undefined;
  const cap = entry ? specIdOf(entry) : item;
  const purpose = doc?.header.purpose ?? '';
  const rules = doc?.rules ?? [];
  const morphology = morphologyOf(entry?.doc as never);
  if (opts.metaOnly) {
    return {
      id: item,
      featureId: cap,
      title: cap,
      purpose,
      overview: purpose,
      requirementCount: rules.length,
      morphology,
    };
  }
  const requirements = rules.map((rule) => ({
    reqId: rule.reqId,
    title: rule.title,
    text: rule.description,
    scenarios: opts.noScenarios
      ? []
      : rule.scenarios.map((a) => ({
          id: a.name,
          rawText: `GIVEN: ${a.steps
            .filter((s) => s.kind === 'given')
            .map((s) => s.text)
            .join('\n')}\nWHEN: ${a.steps
            .filter((s) => s.kind === 'when')
            .map((s) => s.text)
            .join('\n')}\nTHEN: ${a.steps
            .filter((s) => s.kind === 'then')
            .map((s) => s.text)
            .join('\n')}`,
          source: 'acceptance',
          reqIds: [rule.reqId],
        })),
  }));
  return {
    id: item,
    title: cap,
    purpose,
    overview: purpose,
    requirementCount: rules.length,
    requirements,
    morphology,
  };
}

export function registerShow(program: Command, ctx: CliContext): void {
  const show = program
    .command('show')
    .description('Show a change or spec')
    .argument('<item>')
    .option('--type <type>', 'force disambiguation: change | spec')
    .option('-r, --requirement <n>', 'spec only: show a specific requirement by 1-based index');
  addSpecDirOption(show);
  addReportOutputOptions(show, {
    outputHint: 'json | compact-json | toon | human | {json,meta-only|no-scenarios|reqs-only}',
  });
  show.action(
    (
      item: string,
      options: {
        output?: string;
        type?: string;
        requirement?: string;
        json?: boolean;
        compactJson?: boolean;
        directory?: string;
      },
    ) => {
      const outTokens = new Set(
        [
          ...(options.output ?? '').split(','),
          ...(options.json === true ? ['json'] : []),
          ...(options.compactJson === true ? ['compact-json'] : []),
        ]
          .map((t) => t.trim())
          .filter((t) => t !== ''),
      );
      const VALID_TOKENS = new Set([
        'json',
        'toon',
        'human',
        'compact-json',
        'compact',
        'meta-only',
        'no-scenarios',
        'reqs-only',
      ]);
      for (const token of outTokens) {
        if (!VALID_TOKENS.has(token)) {
          throw new CliError(
            `invalid --output token: ${token} (json | toon | human | compact-json | compact | meta-only | no-scenarios | reqs-only)`,
            2,
          );
        }
      }
      const asCompact = outTokens.has('compact') || outTokens.has('compact-json');
      const metaOnly = outTokens.has('meta-only');
      const noScenarios = outTokens.has('no-scenarios');
      const reqsOnly = outTokens.has('reqs-only');
      const wantsMachine = outTokens.has('json') || outTokens.has('toon') || asCompact;
      const isHuman = options.output !== undefined && (outTokens.has('human') || !wantsMachine);
      const asJson = !isHuman;
      const showMode: 'json' | 'compact-json' | 'toon' = asCompact
        ? 'compact-json'
        : outTokens.has('json')
          ? 'json'
          : 'toon';
      type SpecEntries = ReturnType<typeof loadRootSpecEntries>;
      let entriesCache: SpecEntries | null = null;
      const specEntries = (): SpecEntries =>
        (entriesCache ??= loadRootSpecEntries(undefined, ctx.io));
      let specEntry: SpecEntries[number] | undefined;
      let specRoot = ctx.root;
      try {
        specRoot = resolveCommandRoot(ctx, options.directory);
        entriesCache ??= discoverSpecs(join(specRoot, 'llmanspec', 'specs'), ctx.io);
        specEntry = entriesCache?.find((e) => specIdOf(e) === item);
      } catch {
        specEntry = undefined;
      }
      const flatSpecPath = join(specRoot, 'llmanspec', 'specs', `${item}.feature`);
      const isSpec = options.type === 'spec' || existsSync(flatSpecPath) || specEntry !== undefined;

      if (isSpec) {
        const specPath =
          specEntry !== undefined && !existsSync(flatSpecPath) ? specEntry.fileName : flatSpecPath;
        if (!existsSync(specPath)) {
          throw new CliError(
            formatNotFound(
              'spec',
              item,
              specEntries().map((e) => specIdOf(e)),
            ),
          );
        }
        if (asJson) {
          console.log(
            renderMachine(
              renderSpecJson(specEntries(), item, {
                metaOnly,
                noScenarios: noScenarios || reqsOnly,
              }),
              showMode,
            ),
          );
          return;
        }
        const raw = readFileSync(specPath, 'utf8').trimEnd();
        const summary = collectSpecs(specEntries()).find((x) => x.id === item);
        const morphology = summary
          ? `\n\n## Morphology\nrequirements=${summary.requirementCount} bound=${summary.morphology.requirementBoundCount} unbound=${summary.morphology.requirementUnboundCount} acceptanceCount=${summary.morphology.acceptanceCount}`
          : '';
        console.log(`## Spec\n${raw}${morphology}`);
        return;
      }

      let rctx = ctx;
      try {
        rctx = reRootContext(ctx, options.directory);
      } catch (error) {
        if (options.directory !== undefined) throw error;
      }
      const resolved = resolveChangeIdOrExit(rctx, program, item, { suppressHint: asJson });
      const changeId = resolved.id;
      const viaPrefix = resolved.viaPrefix;
      const proposal = readFileSync(
        join(rctx.root, 'llmanspec', 'changes', changeId, 'proposal.md'),
        'utf8',
      );
      const deps = {
        io: rctx.io,
        git: rctx.git,
        root: rctx.root,
        specsDir: resolveRootSpecsDirTolerant(rctx),
        specsPrefix: specsPrefixFor(rctx),
      };
      if (asJson) {
        if (!hasSection(proposal, 'Why')) {
          throw new CliError('Change must have a Why section');
        }
        if (!hasSection(proposal, 'What Changes')) {
          throw new CliError('Change must have a What Changes section');
        }
        const result = showChangeJson(deps, changeId, { matchedViaPrefix: viaPrefix });
        console.log(renderMachine(result, showMode));
        return;
      }
      const changes = collectChanges(rctx.io, rctx.root, new Date(), {
        maxScanDepth: cliMaxScanDepth(program),
      });
      const change = changes.find((c) => c.name === changeId);
      console.log(`Stage: ${change?.stage ?? 'draft'}`);
      console.log(`path: ${changeId}`);
      process.stdout.write(proposal);
      if (!proposal.endsWith('\n')) console.log();
      const gates = showChangeJson(deps, changeId).gateChecks as {
        name: string;
        pass: boolean;
        hint: string;
      }[];
      const passCount = gates.filter((g) => g.pass).length;
      console.log(`Gates: ${passCount}/${gates.length} pass`);
      for (const g of gates.filter((g) => !g.pass)) console.log(`✗ ${g.name}: ${g.hint}`);
    },
  );
}
