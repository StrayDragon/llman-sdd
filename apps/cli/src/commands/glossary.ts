/**
 * CLI `glossary` command group (glossary-management r213/r214/r215):
 * list / show / check / init — no-MCP-first term alignment over
 * `llmanspec/glossary/*.yaml` with warning-only soft-anchor checks.
 */
import {
  DEFAULT_GLOSSARY_AGENTS_MD,
  DEFAULT_LOCALE,
  GLOSSARY_DIR_REL,
  GLOSSARY_SCHEMA_URL,
  SPECS_DIR,
  TEMPLATES_ROOT,
  builtinGlossaryEntries,
  discoverFeatureFiles,
  discoverGlossaryFiles,
  findBuiltinGlossaryTerm,
  findGlossaryTerm,
  findManagedSubdirAgent,
  hintForGlossaryCheckFailure,
  hintForGlossaryNotFound,
  normalizeLocale,
  normalizeGlossaryTermKey,
  parseCapability,
  renderGlossaryIndexTable,
  renderGlossaryStarterYaml,
  renderGlossaryTermDetail,
  syncManagedSubdirAgent,
  updateFileWithMarkers,
  upsertGlossarySchemaHeader,
  validateGlossarySet,
  type GlossaryEntry,
  type GlossarySourceFile,
  type GlossaryValidationResult,
  type SddConfig,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  CliError,
  addReportOutputOptions,
  addSpecDirOption,
  assertCompactJsonPairing,
  assertModuleEnabledForWrite,
  noteDisabledModuleRead,
  emitCliHint,
  emitCliNote,
  emitReport,
  exitWith,
  loadCliConfig,
  reRootContext,
  resolveOutMode,
  templateIo,
  version,
  type CliContext,
} from '../cli-shared.ts';

function loadGlossarySources(ctx: CliContext): {
  dirExists: boolean;
  files: GlossarySourceFile[];
} {
  if (!ctx.io.exists(GLOSSARY_DIR_REL) || !ctx.io.isDirectory(GLOSSARY_DIR_REL)) {
    return { dirExists: false, files: [] };
  }
  const relPaths = discoverGlossaryFiles(GLOSSARY_DIR_REL, ctx.io);
  const files: GlossarySourceFile[] = relPaths.map((filePath) => ({
    filePath,
    content: ctx.io.readText(filePath),
  }));
  return { dirExists: true, files };
}

function buildInstanceReqLookup(
  ctx: CliContext,
): (reqId: string, scenarioName: string | null) => boolean {
  let index: Map<string, Set<string>> | null = null;
  const ensureIndex = (): Map<string, Set<string>> => {
    if (index !== null) return index;
    index = new Map<string, Set<string>>();
    for (const filePath of discoverFeatureFiles(SPECS_DIR, ctx.io)) {
      try {
        const doc = parseCapability(ctx.io.readText(filePath), filePath);
        for (const rule of doc.rules) {
          if (rule.reqId === '') continue;
          let scenarios = index.get(rule.reqId);
          if (scenarios === undefined) {
            scenarios = new Set<string>();
            index.set(rule.reqId, scenarios);
          }
          for (const scenario of rule.scenarios) {
            scenarios.add(scenario.name);
          }
        }
      } catch {
        continue;
      }
    }
    return index;
  };
  return (reqId, scenarioName) => {
    const scenarios = ensureIndex().get(reqId);
    if (scenarios === undefined) return false;
    if (scenarioName === null) return true;
    return scenarios.has(scenarioName);
  };
}

/** Run glossary structural + uniqueness + soft-anchor validation for one instance root. */
export function runGlossaryCheck(ctx: CliContext): GlossaryValidationResult & {
  dirExists: boolean;
  fileCount: number;
} {
  const { dirExists, files } = loadGlossarySources(ctx);
  if (!dirExists || files.length === 0) {
    return { dirExists, fileCount: 0, ok: true, entries: [], issues: [] };
  }
  const specsModuleDisabled = loadCliConfig(ctx.root)?.modules?.specs === false;
  const result = validateGlossarySet(files, {
    anchorExists: (relPath) => ctx.io.exists(relPath),
    ...(specsModuleDisabled ? {} : { reqExists: buildInstanceReqLookup(ctx) }),
  });
  return { dirExists, fileCount: files.length, ...result };
}

function normalizedEntryKeys(entry: GlossaryEntry): string[] {
  return [entry.name, ...(entry.aliases ?? [])].map((literal) => normalizeGlossaryTermKey(literal));
}

/** A project term shadows a builtin term when it shares an id, name, or alias. */
function isEntryShadowed(entry: GlossaryEntry, projectEntries: readonly GlossaryEntry[]): boolean {
  if (projectEntries.some((project) => project.id === entry.id)) return true;
  const projectKeys = new Set(projectEntries.flatMap((project) => normalizedEntryKeys(project)));
  return normalizedEntryKeys(entry).some((key) => projectKeys.has(key));
}

/** Builtin entries not shadowed by a project term (same id, name, or alias). */
function unshadowedBuiltinEntries(projectEntries: readonly GlossaryEntry[]): GlossaryEntry[] {
  return builtinGlossaryEntries().filter((entry) => !isEntryShadowed(entry, projectEntries));
}

function syncGlossaryAgentsDoc(ctx: CliContext): 'created' | 'updated' | 'unchanged' {
  const loaded = loadCliConfig(ctx.root);
  const config: SddConfig = loaded ?? {
    schema: 'spec-driven',
    locale: normalizeLocale(DEFAULT_LOCALE),
  };
  const spec = findManagedSubdirAgent('glossary');
  try {
    const outcome = syncManagedSubdirAgent(
      ctx.io,
      templateIo,
      TEMPLATES_ROOT,
      config,
      version,
      spec,
      {
        forceCreate: true,
      },
    );
    if (outcome.status === 'created' || outcome.status === 'updated') return outcome.status;
    return 'unchanged';
  } catch {
    ctx.io.mkdirp(spec.dirRel);
    const existed = ctx.io.exists(spec.agentsPathRel);
    const before = existed ? ctx.io.readText(spec.agentsPathRel) : '';
    const next = updateFileWithMarkers(before, DEFAULT_GLOSSARY_AGENTS_MD.trimEnd());
    if (existed && next === before) return 'unchanged';
    ctx.io.writeText(spec.agentsPathRel, next);
    return existed ? 'updated' : 'created';
  }
}

export function registerGlossary(program: Command, ctx: CliContext): void {
  const glossary = program
    .command('glossary')
    .description('Project Glossary: list / show / check / init (no-MCP-first term alignment)');

  const listCmd = glossary
    .command('list')
    .description('List project glossary terms as a compact L0 index')
    .option('--domain <domain>', 'filter terms by domain')
    .option('--include-builtin', 'append llman-sdd builtin terms not shadowed by project terms');
  addReportOutputOptions(listCmd, { outputHint: 'toon | json | compact-json | human' });
  addSpecDirOption(listCmd);
  listCmd.action(
    (options: {
      domain?: string;
      includeBuiltin?: boolean;
      json?: boolean;
      output?: string;
      compactJson?: boolean;
      directory?: string;
    }) => {
      assertCompactJsonPairing(options);
      const rctx = reRootContext(ctx, options.directory);
      const result = runGlossaryCheck(rctx);
      const filtered =
        options.domain !== undefined
          ? result.entries.filter((entry) => entry.domain === options.domain)
          : result.entries;
      const builtin =
        options.includeBuiltin === true
          ? unshadowedBuiltinEntries(result.entries).filter(
              (entry) => options.domain === undefined || entry.domain === options.domain,
            )
          : [];
      const combined = [...filtered, ...builtin];
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      noteDisabledModuleRead(rctx.root, 'glossary', mode);
      if (result.entries.length === 0 && options.includeBuiltin !== true) {
        emitCliHint(
          {
            kind: 'fix',
            text: '未发现项目术语；可用 `llman-sdd glossary list --include-builtin` 查看 llman-sdd 内置术语；项目术语用 `llman-sdd glossary init` 初始化',
          },
          mode,
        );
      }
      const items = combined.map((entry) => ({
        id: entry.id,
        name: entry.name,
        ...(entry.aliases && entry.aliases.length > 0 ? { aliases: entry.aliases } : {}),
        domain: entry.domain,
        summary: entry.summary,
        filePath: entry.filePath,
      }));
      const payload = { total: items.length, items };
      emitReport(payload, options, () => renderGlossaryIndexTable(combined));
    },
  );

  const showCmd = glossary
    .command('show')
    .description('Show full details for one glossary term by id, [[name]], or alias')
    .argument('<query>', 'term id, [[name]], bare name, [[alias]], or bare alias');
  addReportOutputOptions(showCmd, { outputHint: 'toon | json | compact-json | human' });
  addSpecDirOption(showCmd);
  showCmd.action(
    (
      query: string,
      options: {
        json?: boolean;
        output?: string;
        compactJson?: boolean;
        directory?: string;
      },
    ) => {
      assertCompactJsonPairing(options);
      const rctx = reRootContext(ctx, options.directory);
      const result = runGlossaryCheck(rctx);
      const found = findGlossaryTerm(result.entries, query);
      const builtinCandidate = found === null ? findBuiltinGlossaryTerm(query) : null;
      const builtin =
        builtinCandidate !== null && !isEntryShadowed(builtinCandidate, result.entries)
          ? builtinCandidate
          : null;
      const entry = found ?? builtin;
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      if (entry === null) {
        emitCliHint(hintForGlossaryNotFound(query), mode);
        throw new CliError(`glossary term not found: ${query}`);
      }
      if (found === null && builtin !== null) {
        emitCliNote('命中 llman-sdd 内置术语（未写入 llmanspec/glossary/）', mode);
      }
      if (found !== null) noteDisabledModuleRead(rctx.root, 'glossary', mode);
      emitReport(entry, options, () => renderGlossaryTermDetail(entry));
    },
  );

  const checkCmd = glossary
    .command('check')
    .description('Validate llmanspec/glossary/ YAML schema, uniqueness, and warning-only anchors');
  addReportOutputOptions(checkCmd, { outputHint: 'toon | json | compact-json | human' });
  addSpecDirOption(checkCmd);
  checkCmd.action(
    (options: { json?: boolean; output?: string; compactJson?: boolean; directory?: string }) => {
      assertCompactJsonPairing(options);
      const rctx = reRootContext(ctx, options.directory);
      const result = runGlossaryCheck(rctx);
      const errors = result.issues.filter((issue) => issue.level === 'ERROR');
      const warnings = result.issues.filter((issue) => issue.level === 'WARNING');
      const payload = {
        ok: result.ok,
        dirExists: result.dirExists,
        fileCount: result.fileCount,
        termCount: result.entries.length,
        errorCount: errors.length,
        warningCount: warnings.length,
        issues: result.issues,
      };
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      noteDisabledModuleRead(rctx.root, 'glossary', mode);
      emitReport(payload, options, () => {
        if (!result.dirExists || result.fileCount === 0) {
          return '术语表 (glossary) 检查：通过（llmanspec/glossary/ 下无术语表文件）';
        }
        const lines: string[] = [
          `术语表 (glossary) 检查：${result.ok ? '通过' : '失败'}（${result.fileCount} 个文件，${result.entries.length} 条术语，${errors.length} 个错误，${warnings.length} 条警告）`,
        ];
        for (const issue of result.issues) {
          const scope =
            issue.termId !== undefined ? `${issue.filePath}#${issue.termId}` : issue.filePath;
          lines.push(`  [${issue.level}] ${scope}: ${issue.message}`);
        }
        return lines.join('\n');
      });
      if (!result.ok) {
        emitCliHint(hintForGlossaryCheckFailure(), mode);
        exitWith(1);
      }
    },
  );

  const initCmd = glossary
    .command('init')
    .description(
      'Initialize llmanspec/glossary/ AGENTS.md & starter YAML, or refresh $schema headers',
    )
    .option(
      '--refresh-schema',
      'idempotently add or refresh the `# yaml-language-server: $schema=...` header on all glossary YAML files',
    )
    .option('--schema <ref>', 'custom schema URL or relative path to write in $schema header');
  addSpecDirOption(initCmd);
  initCmd.action((options: { refreshSchema?: boolean; schema?: string; directory?: string }) => {
    const rctx = reRootContext(ctx, options.directory);
    assertModuleEnabledForWrite(rctx.root, 'glossary');
    const schemaRef = options.schema ?? GLOSSARY_SCHEMA_URL;
    const agentsPath = `${GLOSSARY_DIR_REL}/AGENTS.md`;
    const created: string[] = [];
    const updated: string[] = [];

    const agentsStatus = syncGlossaryAgentsDoc(rctx);
    if (agentsStatus === 'created') created.push(agentsPath);
    else if (agentsStatus === 'updated') updated.push(agentsPath);

    const existingYaml = discoverGlossaryFiles(GLOSSARY_DIR_REL, rctx.io);
    if (existingYaml.length === 0 && options.refreshSchema !== true) {
      const starterPath = `${GLOSSARY_DIR_REL}/core.yaml`;
      rctx.io.writeText(starterPath, renderGlossaryStarterYaml({ schemaRef, domain: 'core' }));
      created.push(starterPath);
    }

    if (options.refreshSchema === true) {
      for (const relPath of discoverGlossaryFiles(GLOSSARY_DIR_REL, rctx.io)) {
        const before = rctx.io.readText(relPath);
        const next = upsertGlossarySchemaHeader(before, schemaRef);
        if (next.changed) {
          rctx.io.writeText(relPath, next.content);
          updated.push(relPath);
        }
      }
    }

    if (created.length === 0 && updated.length === 0) {
      console.log('术语表 (glossary) 已是最新');
      return;
    }
    for (const file of created) console.log(`已创建 ./${file}`);
    for (const file of updated) {
      if (file === agentsPath) console.log(`已更新 ./${file}`);
      else console.log(`已刷新 $schema 头：./${file}`);
    }
  });
}
