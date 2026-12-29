/**
 * `llman-sdd studio` CLI-first bidirectional negotiation command group (studio-cli r134-r137).
 * All pure graph validation, semantic diff, revision, storage, and lossless .feature rendering
 * delegate directly to `@llman-sdd/core` — zero domain logic duplication here.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  applyDriftProposalsToStateDoc,
  applyRevisionOpsToMachine,
  buildDriftSlicePacket,
  cloneMachineDraft,
  computeMachineDiff,
  createStudioStateDoc,
  currentBranch,
  defaultBranch,
  deleteStudioState,
  discoverSpecs,
  extractStudioMachines,
  formatSemanticDiff,
  hasBlockingDiagnostics,
  hintForStudioDiagnostic,
  listStudioStates,
  parseRuntimeTraceJsonl,
  parseUnifiedDiffHunks,
  planStudioApply,
  previewFeatureUnifiedDiff,
  proposeRevision,
  readStudioState,
  reconcileRuntimeTrace,
  renderUpdatedFeatureSource,
  specIdOf,
  replyStudioComment,
  StudioSyncError,
  validateFlowAndNesting,
  validateMachineGraph,
  validateStateId,
  validateTransitionsForRule,
  usedReqIds,
  writeStudioState,
  type DriftSlicePacket,
  type MachineDiagnostic,
  type MachineDraft,
  type RevisionOp,
  type RuntimeTraceParseError,
  type RuntimeTraceReconcileResult,
  type SemanticAnchor,
  type StudioStateDoc,
  type ValidationItem,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  addSpecDirOption,
  emitCliHint,
  CliError,
  exitWith,
  formatNotFound,
  loadCliModules,
  loadRootSpecEntries,
  reRootContext,
  resolveRootSpecsDir,
  version as cliVersion,
  type CliContext,
} from '../cli-shared.ts';
import {
  defaultHubFilePath,
  formatConnectUrl,
  isLoopbackHost,
  registerWorkspaceOnLiveHub,
  removeHubInfoFile,
  resolveLiveHub,
} from '../studio-server/hub.ts';
import { isStudioWorkspaceDirectory, startStudioHub } from '../studio-server/server.ts';
import { collectDiskSyncPreview } from '../studio-server/syncDisk.ts';
import { capabilityForAnchor } from './specAnchors.ts';
import { registerStudioMcp } from './studioMcp.ts';
import {
  EMPTY_DRAFT_NEXT,
  makeNodeStudioStateIo,
  readStudioStateOrThrow,
  resolveStateIdOrThrow,
} from './studioShared.ts';

export { makeNodeStudioStateIo, resolveStateIdOrThrow };

function addJsonFlags(cmd: Command): void {
  cmd
    .option('--json', 'emit structured JSON')
    .option('--compact-json', 'emit single-line compact JSON');
}

function emitStudioOutput(
  payload: unknown,
  options: { json?: boolean; compactJson?: boolean },
  humanFn: () => string,
): void {
  if (options.compactJson === true) {
    console.log(JSON.stringify(payload));
    return;
  }
  if (options.json === true) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  console.log(humanFn());
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function assertNonEmptyString(val: unknown, field: string): string {
  if (typeof val !== 'string' || val.trim() === '') {
    throw new CliError(`invalid revision op: '${field}' must be a non-empty string`, 2);
  }
  return val;
}

function assertOptionalString(val: unknown, field: string): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== 'string') {
    throw new CliError(`invalid revision op: '${field}' must be a string`, 2);
  }
  return val;
}

function rejectLegacyGuardKey(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => rejectLegacyGuardKey(item, `${path}[${String(i)}]`));
    return;
  }
  if (!isPlainObject(value)) return;
  if (Object.hasOwn(value, 'guard')) {
    throw new CliError(`${path} uses removed key 'guard'; write 'condition'`, 2);
  }
  for (const [k, v] of Object.entries(value)) {
    if (k === 'match' || k === 'next') rejectLegacyGuardKey(v, `${path}.${k}`);
  }
}

function parseRevisionOp(raw: unknown, idx: number): RevisionOp {
  if (!isPlainObject(raw) || typeof raw.op !== 'string') {
    throw new CliError(`invalid revision op at index ${String(idx)}: expected object with 'op'`, 2);
  }
  rejectLegacyGuardKey(raw, `ops[${String(idx)}]`);
  switch (raw.op) {
    case 'add_state':
      return { op: 'add_state', name: assertNonEmptyString(raw.name, `ops[${String(idx)}].name`) };
    case 'remove_state':
      return {
        op: 'remove_state',
        stateName: assertNonEmptyString(raw.stateName, `ops[${String(idx)}].stateName`),
      };
    case 'rename_state':
      return {
        op: 'rename_state',
        from: assertNonEmptyString(raw.from, `ops[${String(idx)}].from`),
        to: assertNonEmptyString(raw.to, `ops[${String(idx)}].to`),
      };
    case 'add_transition': {
      const condition = assertOptionalString(raw.condition, `ops[${String(idx)}].condition`);
      return {
        op: 'add_transition',
        from: assertNonEmptyString(raw.from, `ops[${String(idx)}].from`),
        event: assertNonEmptyString(raw.event, `ops[${String(idx)}].event`),
        ...(condition !== undefined ? { condition } : {}),
        to: assertNonEmptyString(raw.to, `ops[${String(idx)}].to`),
      };
    }
    case 'remove_transition': {
      const condition = assertOptionalString(raw.condition, `ops[${String(idx)}].condition`);
      return {
        op: 'remove_transition',
        from: assertNonEmptyString(raw.from, `ops[${String(idx)}].from`),
        event: assertNonEmptyString(raw.event, `ops[${String(idx)}].event`),
        ...(condition !== undefined ? { condition } : {}),
        to: assertNonEmptyString(raw.to, `ops[${String(idx)}].to`),
      };
    }
    case 'update_transition': {
      if (!isPlainObject(raw.match) || !isPlainObject(raw.next)) {
        throw new CliError(
          `invalid revision op at index ${String(idx)}: update_transition requires 'match' and 'next' objects`,
          2,
        );
      }
      const matchCondition = assertOptionalString(
        raw.match.condition,
        `ops[${String(idx)}].match.condition`,
      );
      const nextFrom = assertOptionalString(raw.next.from, `ops[${String(idx)}].next.from`);
      const nextEvent = assertOptionalString(raw.next.event, `ops[${String(idx)}].next.event`);
      const nextCondition = assertOptionalString(
        raw.next.condition,
        `ops[${String(idx)}].next.condition`,
      );
      const nextTo = assertOptionalString(raw.next.to, `ops[${String(idx)}].next.to`);
      return {
        op: 'update_transition',
        match: {
          from: assertNonEmptyString(raw.match.from, `ops[${String(idx)}].match.from`),
          event: assertNonEmptyString(raw.match.event, `ops[${String(idx)}].match.event`),
          ...(matchCondition !== undefined ? { condition: matchCondition } : {}),
          to: assertNonEmptyString(raw.match.to, `ops[${String(idx)}].match.to`),
        },
        next: {
          ...(nextFrom !== undefined ? { from: nextFrom } : {}),
          ...(nextEvent !== undefined ? { event: nextEvent } : {}),
          ...(nextCondition !== undefined ? { condition: nextCondition } : {}),
          ...(nextTo !== undefined ? { to: nextTo } : {}),
        },
      };
    }
    default:
      throw new CliError(
        `invalid revision op at index ${String(idx)}: unsupported op '${raw.op}'`,
        2,
      );
  }
}

interface ParsedRevisionPayload {
  machineKey: string;
  ops: RevisionOp[];
  rationale: string;
}

function parseRevisionPayload(
  rawText: string,
  doc: StudioStateDoc,
  explicitMachineKey?: string,
  explicitRationale?: string,
): ParsedRevisionPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new CliError(
      `invalid revision JSON: ${error instanceof Error ? error.message : String(error)}`,
      2,
    );
  }

  let rawOps: unknown;
  let payloadMachineKey: string | undefined;
  let payloadRationale: string | undefined;

  if (Array.isArray(parsed)) {
    rawOps = parsed;
  } else if (isPlainObject(parsed)) {
    rawOps = parsed.ops;
    if (parsed.machineKey !== undefined) {
      if (typeof parsed.machineKey !== 'string' || parsed.machineKey.trim() === '') {
        throw new CliError("invalid revision payload: 'machineKey' must be a non-empty string", 2);
      }
      payloadMachineKey = parsed.machineKey.trim();
    }
    if (parsed.rationale !== undefined) {
      if (typeof parsed.rationale !== 'string') {
        throw new CliError("invalid revision payload: 'rationale' must be a string", 2);
      }
      payloadRationale = parsed.rationale;
    }
  } else {
    throw new CliError(
      'invalid revision payload: expected JSON array of RevisionOp or object { machineKey?, rationale?, ops }',
      2,
    );
  }

  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    throw new CliError('invalid revision payload: ops must be a non-empty array', 2);
  }

  const ops = rawOps.map((item, idx) => parseRevisionOp(item, idx));
  const machineKeys = Object.keys(doc.machines);
  let machineKey = explicitMachineKey?.trim() || payloadMachineKey;

  if (!machineKey) {
    if (machineKeys.length === 1) {
      machineKey = machineKeys[0]!;
    } else if (machineKeys.length === 0) {
      throw new CliError(`studio state '${doc.id}' contains no machines`, 1);
    } else {
      throw new CliError(
        `multiple machines in state '${doc.id}' (${machineKeys.join(', ')}); specify --machine <key> or include machineKey in JSON`,
        2,
      );
    }
  }

  if (!doc.machines[machineKey]) {
    throw new CliError(`machine not found in state '${doc.id}': ${machineKey}`, 1);
  }

  const rationale = (explicitRationale ?? payloadRationale ?? 'Agent revision proposal').trim();
  return { machineKey, ops, rationale };
}

function readInputText(cwd: string, filePath?: string): string {
  if (filePath !== undefined && filePath !== '-') {
    const abs = resolve(cwd, filePath);
    if (!existsSync(abs)) {
      throw new CliError(`input file not found: ${filePath}`, 2);
    }
    return readFileSync(abs, 'utf8');
  }
  const text = readFileSync(0, 'utf8');
  if (text.trim() === '') {
    throw new CliError('empty JSON input on stdin (pass --file <path> or pipe JSON to stdin)', 2);
  }
  return text;
}

function formatAnchor(anchor: SemanticAnchor): string {
  if (anchor.kind === 'machine') return `machine:${anchor.machineKey}`;
  if (anchor.kind === 'state') return `state:${anchor.machineKey}#${anchor.stateUid}`;
  if (anchor.kind === 'edge') return `edge:${anchor.machineKey}#${anchor.edgeUid}`;
  if (anchor.kind === 'forest') return `forest:${anchor.capability}`;
  if (anchor.kind === 'macro-edge') return `macro-edge:${anchor.edgeId}`;
  return `doc:${anchor.capability}${anchor.reqId ? `#${anchor.reqId}` : ''}`;
}

function tryCopyToClipboard(text: string): boolean {
  const candidates: Array<[string, string[]]> =
    process.platform === 'darwin'
      ? [['pbcopy', []]]
      : process.platform === 'win32'
        ? [['clip', []]]
        : [
            ['wl-copy', []],
            ['xclip', ['-selection', 'clipboard']],
            ['xsel', ['--clipboard', '--input']],
          ];

  for (const [cmd, args] of candidates) {
    const res = spawnSync(cmd, args, { input: text, encoding: 'utf8' });
    if (res.error === undefined && res.status === 0) {
      return true;
    }
  }
  return false;
}

function assertNonDefaultBranch(git: CliContext['git']): void {
  const branch = currentBranch(git);
  if (branch === null || branch === '') {
    throw new CliError(
      "refusing to write llmanspec/specs/ without a checked-out feature branch; run 'llman-sdd change start <id>' first (or pass --dry-run to preview)",
      1,
    );
  }
  let def: string | null = null;
  try {
    def = defaultBranch(git);
  } catch {
    def = null;
  }
  if (branch === def || branch === 'main' || branch === 'master') {
    throw new CliError(
      `refusing to write llmanspec/specs/ on default branch '${branch}'; run 'llman-sdd change start <id>' first (or pass --dry-run to preview)`,
      1,
    );
  }
}

interface MachineValidationSummary {
  machineKey: string;
  mode: MachineDraft['mode'];
  sourceFile: string;
  valid: boolean;
  diagnostics: MachineDiagnostic[];
}

interface GraphValidationSummary {
  capability: string;
  sourceFile: string;
  valid: boolean;
  diagnostics: ValidationItem[];
}

export function registerStudio(program: Command, ctx: CliContext): void {
  const studio = program
    .command('studio')
    .description('Studio draft negotiation and spec sync for machine, flow, and decision specs');

  const stateGroup = studio.command('state').description('Manage local Studio draft state files');

  const stateList = stateGroup
    .command('list')
    .description('List local Studio drafts under .llman-sdd/studio/states/');
  addJsonFlags(stateList);
  addSpecDirOption(stateList);
  stateList.action((options: { json?: boolean; compactJson?: boolean; directory?: string }) => {
    const rctx = reRootContext(ctx, options.directory);
    const io = makeNodeStudioStateIo(rctx.root);
    const states = listStudioStates(io);
    emitStudioOutput({ states }, options, () => {
      if (states.length === 0) return 'No studio drafts found.';
      return states
        .map(
          (s) =>
            `${s.id}\t${s.title}\t(${String(s.machineCount)} machine${s.machineCount === 1 ? '' : 's'}, updated ${s.updatedAt})`,
        )
        .join('\n');
    });
  });

  const statePrune = stateGroup
    .command('prune')
    .description('Delete one or all local Studio drafts')
    .option('--id <state-id>', 'delete a single studio draft by id')
    .option('--all', 'delete all local studio drafts');
  addSpecDirOption(statePrune);
  statePrune.action((options: { id?: string; all?: boolean; directory?: string }) => {
    const hasId = options.id !== undefined;
    const hasAll = options.all === true;
    if (hasId === hasAll) {
      throw new CliError('specify exactly one of --id <state-id> or --all', 2);
    }
    const rctx = reRootContext(ctx, options.directory);
    const io = makeNodeStudioStateIo(rctx.root);
    if (hasId) {
      const targetId = validateStateId(options.id!);
      const removed = deleteStudioState(io, targetId);
      if (!removed) {
        throw new CliError(
          formatNotFound(
            'studio state',
            targetId,
            listStudioStates(io).map((s) => s.id),
          ),
          1,
        );
      }
      console.log(`已清理 Studio 状态：${targetId}`);
      return;
    }
    const states = listStudioStates(io);
    let count = 0;
    for (const s of states) {
      if (deleteStudioState(io, s.id)) count += 1;
    }
    console.log(`已清理 ${String(count)} 个 Studio 状态。`);
  });

  const diffCmd = studio
    .command('diff')
    .description('Inspect semantic diffs, open comments, and Unified Diff preview for a draft')
    .argument('[state-id]', 'studio draft state id (auto-selected when exactly one exists)')
    .option('--no-unified', 'omit in-memory Unified Diff preview');
  addJsonFlags(diffCmd);
  addSpecDirOption(diffCmd);
  diffCmd.action(
    (
      stateIdArg: string | undefined,
      options: { unified?: boolean; json?: boolean; compactJson?: boolean; directory?: string },
    ) => {
      const rctx = reRootContext(ctx, options.directory);
      const io = makeNodeStudioStateIo(rctx.root);
      const stateId = resolveStateIdOrThrow(io, stateIdArg, EMPTY_DRAFT_NEXT.diff);
      const doc = readStudioStateOrThrow(io, stateId);
      const includeUnified = options.unified !== false;
      const plan = planStudioApply(
        doc,
        usedReqIds(rctx.io, resolveRootSpecsDir(undefined, rctx.io)),
      );

      const machineDiffs = Object.entries(doc.machines).map(([machineKey, originalDraft]) => {
        const draft = plan.doc.machines[plan.keyMap[machineKey] ?? machineKey] ?? originalDraft;
        const semanticDiff = computeMachineDiff(draft);
        const semanticSummary = formatSemanticDiff(semanticDiff, draft);
        let unifiedDiff: string | null = null;
        let unifiedDiffError: string | undefined;

        if (includeUnified && semanticDiff.hasChanges) {
          try {
            const beforeText = rctx.io.exists(draft.sourceFile)
              ? rctx.io.readText(draft.sourceFile)
              : null;
            const afterText = renderUpdatedFeatureSource(beforeText, draft, {
              existingReqIds: plan.usedReqIds,
            });
            unifiedDiff = previewFeatureUnifiedDiff(draft.sourceFile, beforeText, afterText);
          } catch (error) {
            if (error instanceof StudioSyncError) {
              unifiedDiffError = error.message;
            } else {
              throw error;
            }
          }
        }

        return {
          machineKey,
          mode: draft.mode,
          sourceFile: draft.sourceFile,
          hasChanges: semanticDiff.hasChanges,
          semanticDiff,
          semanticSummary,
          ...(includeUnified ? { unifiedDiff } : {}),
          ...(unifiedDiffError !== undefined ? { unifiedDiffError } : {}),
        };
      });

      const openComments = doc.comments.filter((c) => c.status === 'open');
      const pendingRevisions = doc.revisions.filter((r) => r.status === 'pending');
      const diskSync = collectDiskSyncPreview(rctx.root, doc);

      const payload = {
        stateId: doc.id,
        title: doc.title,
        updatedAt: doc.updatedAt,
        machines: machineDiffs,
        openComments,
        pendingRevisions,
        ...(diskSync.stale
          ? { stale: true, staleFiles: diskSync.staleFiles, syncItems: diskSync.items }
          : {}),
      };

      emitStudioOutput(payload, options, () => {
        const lines: string[] = [`# Studio 差异：${doc.id} — ${doc.title}`];
        for (const m of machineDiffs) {
          lines.push('', `## ${m.machineKey} (${m.mode}) [${m.sourceFile}]`, m.semanticSummary);
          if (includeUnified && m.unifiedDiff) {
            lines.push('', '### Diff 预览', m.unifiedDiff.trimEnd());
          } else if (m.unifiedDiffError) {
            lines.push('', `[预览不可用：${m.unifiedDiffError}]`);
          }
        }
        if (diskSync.stale) {
          lines.push('', '## 文件和画布对不上');
          for (const item of diskSync.items) {
            const left = item.labelOurs ?? '（画布没有这一条）';
            const right = item.labelTheirs ?? '（文件没有这一条）';
            lines.push(`- ${left} / ${right}`);
          }
        }
        if (openComments.length > 0) {
          lines.push('', `## 未解决评论（${String(openComments.length)}）`);
          for (const c of openComments) {
            lines.push(`- [${c.id}] (${c.author}, ${formatAnchor(c.anchor)}): ${c.body}`);
          }
        }
        if (pendingRevisions.length > 0) {
          lines.push('', `## 待处理修订（${String(pendingRevisions.length)}）`);
          for (const r of pendingRevisions) {
            lines.push(
              `- [${r.id}]（${r.machineKey}）：${r.rationale}（${String(r.ops.length)} 项操作）`,
            );
          }
        }
        return lines.join('\n');
      });
    },
  );

  const validateCmd = studio
    .command('validate')
    .description(
      'Run graph validation on a draft or on machines extracted from specs (machine/flow/decision)',
    )
    .argument('[state-id]', 'studio draft state id (auto-selected when exactly one exists)')
    .option(
      '--patch <path>',
      'JSON RevisionOp[] patch file or "-" for stdin (in-memory preview only)',
    )
    .option('--machine <key>', 'target machine key when --patch is a bare RevisionOp[] array')
    .option('--specs', 'validate machines extracted from llmanspec/specs/ (ignore drafts)');
  addJsonFlags(validateCmd);
  addSpecDirOption(validateCmd);
  validateCmd.action(
    (
      stateIdArg: string | undefined,
      options: {
        patch?: string;
        machine?: string;
        json?: boolean;
        compactJson?: boolean;
        directory?: string;
        specs?: boolean;
      },
    ) => {
      const rctx = reRootContext(ctx, options.directory);
      const io = makeNodeStudioStateIo(rctx.root);
      if (options.specs === true && options.patch !== undefined) {
        throw new CliError('--specs cannot be combined with --patch', 2);
      }
      const noDrafts = listStudioStates(io).length === 0;
      const useSpecs =
        options.specs === true ||
        (stateIdArg === undefined && noDrafts && options.patch === undefined);
      if (useSpecs) {
        const entries = loadRootSpecEntries(undefined, rctx.io);
        const extracted = extractStudioMachines(entries);
        const results: MachineValidationSummary[] = [];
        const graphResults: GraphValidationSummary[] = [];
        let errorCount = 0;
        let warningCount = 0;
        for (const item of extracted) {
          const diagnostics = validateMachineGraph(item.machine);
          for (const d of diagnostics) {
            if (d.severity === 'error') errorCount += 1;
            else if (d.severity === 'warning') warningCount += 1;
          }
          results.push({
            machineKey: item.machine.machineKey,
            mode: item.draft.mode,
            sourceFile: item.draft.sourceFile,
            valid: !hasBlockingDiagnostics(diagnostics),
            diagnostics,
          });
        }
        const machineWarningMessages = new Set(
          results.flatMap((m) =>
            m.diagnostics.filter((d) => d.severity === 'warning').map((d) => d.message),
          ),
        );

        const graphItems: ValidationItem[] = [];
        const seenGraph = new Set<string>();
        const addGraph = (item: ValidationItem): void => {
          const key = `${item.level}\0${item.id}\0${item.message}`;
          if (seenGraph.has(key)) return;
          seenGraph.add(key);
          graphItems.push(item);
        };
        for (const entry of entries) {
          const cap = specIdOf(entry);
          for (const rule of entry.doc.rules) {
            for (const item of validateTransitionsForRule(cap, rule)) addGraph(item);
          }
        }
        for (const item of validateFlowAndNesting(entries)) addGraph(item);

        const caps = entries.map((entry) => specIdOf(entry));
        const graphByCap = new Map<string, ValidationItem[]>();
        for (const item of graphItems) {
          const cap = capabilityForAnchor(item.id, caps) ?? 'unknown';
          const list = graphByCap.get(cap) ?? [];
          list.push(item);
          graphByCap.set(cap, list);
        }
        for (const item of graphItems) {
          if (item.level === 'ERROR') errorCount += 1;
          else if (item.level === 'WARNING' && !machineWarningMessages.has(item.message)) {
            warningCount += 1;
          }
        }
        for (const [cap, diagnostics] of [...graphByCap.entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        )) {
          const entry = entries.find((candidate) => specIdOf(candidate) === cap);
          graphResults.push({
            capability: cap,
            sourceFile: entry?.fileName ?? '',
            valid: diagnostics.every((d) => d.level !== 'ERROR'),
            diagnostics,
          });
        }

        const valid = errorCount === 0;
        const payload = {
          source: 'specs' as const,
          stateId: '',
          valid,
          patched: false,
          errorCount,
          warningCount,
          machines: results,
          graphs: graphResults,
        };
        emitStudioOutput(payload, options, () => {
          const lines: string[] = ['来源：规格 (specs)'];
          for (const m of results) {
            lines.push(`${m.valid ? '通过' : '失败'} ${m.machineKey}（${m.sourceFile}）`);
            for (const d of m.diagnostics) {
              const loc = d.targetId ? `${d.targetKind}:${d.targetId}` : d.targetKind;
              lines.push(`  [${d.code}/${d.severity}] (${loc}) ${d.message}`);
            }
          }
          for (const g of graphResults) {
            lines.push(`${g.valid ? '通过' : '失败'} graph ${g.capability}（${g.sourceFile}）`);
            for (const d of g.diagnostics) {
              lines.push(`  [${d.level}] (${d.id}) ${d.message}`);
            }
          }
          lines.push(
            `studio validate (specs)：${valid ? '通过' : '失败'}（${String(errorCount)} 个错误，${String(warningCount)} 条警告）`,
          );
          return lines.join('\n');
        });
        if (!valid) {
          const isJson = options.json === true || options.compactJson === true;
          if (!isJson) {
            const allDiags = results.flatMap((m) => m.diagnostics);
            const ordered = [
              ...allDiags.filter((d) => d.severity === 'error'),
              ...allDiags.filter((d) => d.severity !== 'error'),
            ];
            const firstFix = ordered
              .map((d) => hintForStudioDiagnostic(d.code))
              .find((h) => h !== null);
            const graphHasFailures = graphResults.some((g) => !g.valid);
            const fallback = graphHasFailures
              ? {
                  kind: 'fix' as const,
                  text: '修复图大纲诊断后重跑 `studio validate --specs`；`validate --specs --strict` 为权威门禁',
                }
              : null;
            emitCliHint(firstFix ?? fallback, 'human');
          }
          exitWith(1);
        }
        return;
      }
      const stateId = resolveStateIdOrThrow(io, stateIdArg);
      const doc = readStudioStateOrThrow(io, stateId);

      const workingMachines: Record<string, MachineDraft> = {};
      for (const [k, d] of Object.entries(doc.machines)) {
        workingMachines[k] = cloneMachineDraft(d);
      }

      if (options.patch !== undefined) {
        const rawText = readInputText(ctx.cwd, options.patch);
        const { machineKey, ops } = parseRevisionPayload(rawText, doc, options.machine);
        const targetDraft = workingMachines[machineKey];
        if (!targetDraft || !targetDraft.current) {
          throw new CliError(`cannot patch machine without current graph: ${machineKey}`, 1);
        }
        targetDraft.current = applyRevisionOpsToMachine(targetDraft.current, ops);
      }

      const results: MachineValidationSummary[] = [];
      let errorCount = 0;
      let warningCount = 0;

      for (const [machineKey, draft] of Object.entries(workingMachines)) {
        if (draft.mode === 'remove') {
          results.push({
            machineKey,
            mode: draft.mode,
            sourceFile: draft.sourceFile,
            valid: true,
            diagnostics: [],
          });
          continue;
        }
        const diagnostics = draft.current
          ? validateMachineGraph(draft.current)
          : [
              {
                code: 'E1',
                severity: 'error' as const,
                targetKind: 'machine' as const,
                targetId: null,
                message: 'E1 structure: machine draft has no current graph',
              },
            ];
        for (const d of diagnostics) {
          if (d.severity === 'error') errorCount += 1;
          else warningCount += 1;
        }
        results.push({
          machineKey,
          mode: draft.mode,
          sourceFile: draft.sourceFile,
          valid: !hasBlockingDiagnostics(diagnostics),
          diagnostics,
        });
      }

      const valid = errorCount === 0;
      const payload = {
        stateId: doc.id,
        valid,
        patched: options.patch !== undefined,
        errorCount,
        warningCount,
        machines: results,
      };

      emitStudioOutput(payload, options, () => {
        const lines: string[] = [];
        for (const m of results) {
          lines.push(`${m.valid ? '通过' : '失败'} ${m.machineKey}（${m.sourceFile}）`);
          for (const d of m.diagnostics) {
            const loc = d.targetId ? `${d.targetKind}:${d.targetId}` : d.targetKind;
            lines.push(`  [${d.code}/${d.severity}] (${loc}) ${d.message}`);
          }
        }
        lines.push(
          `studio validate (${doc.id})：${valid ? '通过' : '失败'}（${String(errorCount)} 个错误，${String(warningCount)} 条警告）`,
        );
        return lines.join('\n');
      });

      if (!valid) {
        const isJson = options.json === true || options.compactJson === true;
        if (!isJson) {
          const allDiags = results.flatMap((m) => m.diagnostics);
          const ordered = [
            ...allDiags.filter((d) => d.severity === 'error'),
            ...allDiags.filter((d) => d.severity !== 'error'),
          ];
          const firstFix = ordered
            .map((d) => hintForStudioDiagnostic(d.code))
            .find((h) => h !== null);
          emitCliHint(firstFix, 'human');
        }
        exitWith(1);
      }
    },
  );

  const promptCmd = studio
    .command('prompt')
    .description('Emit a structured Agent negotiation prompt for a Studio draft')
    .argument('[state-id]', 'studio draft state id (auto-selected when exactly one exists)')
    .option('--copy', 'also copy prompt text to system clipboard when available');
  addSpecDirOption(promptCmd);
  promptCmd.action(
    (stateIdArg: string | undefined, options: { copy?: boolean; directory?: string }) => {
      const rctx = reRootContext(ctx, options.directory);
      const io = makeNodeStudioStateIo(rctx.root);
      const stateId = resolveStateIdOrThrow(io, stateIdArg, EMPTY_DRAFT_NEXT.prompt);
      const doc = readStudioStateOrThrow(io, stateId);

      const lines: string[] = [
        `# Studio Negotiation Prompt: ${doc.title}`,
        '',
        `- 状态 id：\`${doc.id}\``,
        `- 更新时间：${doc.updatedAt}`,
        '',
        '## 状态机与语义差异',
      ];

      for (const [machineKey, draft] of Object.entries(doc.machines)) {
        const diff = computeMachineDiff(draft);
        const summary = formatSemanticDiff(diff, draft);
        lines.push(
          '',
          `### \`${machineKey}\` (${draft.mode}, \`${draft.sourceFile}\`)`,
          '```diff',
          summary,
          '```',
        );
        if (draft.mode !== 'remove' && draft.current) {
          const diags = validateMachineGraph(draft.current);
          if (diags.length > 0) {
            lines.push('', '诊断：');
            for (const d of diags) {
              lines.push(`- [${d.code}/${d.severity}] ${d.message}`);
            }
          }
        }
      }

      const openComments = doc.comments.filter((c) => c.status === 'open');
      if (openComments.length > 0) {
        lines.push('', '## 未解决评论');
        for (const c of openComments) {
          lines.push(`- \`${c.id}\` (${c.author}, ${formatAnchor(c.anchor)}): ${c.body}`);
        }
      }

      const pendingRevisions = doc.revisions.filter((r) => r.status === 'pending');
      if (pendingRevisions.length > 0) {
        lines.push('', '## 待处理修订');
        for (const r of pendingRevisions) {
          lines.push(
            `- \`${r.id}\`（${r.machineKey}）：${r.rationale}（${String(r.ops.length)} 项操作）`,
          );
        }
      }

      const branchHint = loadCliModules(rctx.root).changes
        ? '- 禁止在默认分支直接编辑 `llmanspec/specs/`；执行 `llman-sdd studio apply` 前请先运行 `llman-sdd change start <id>`。'
        : '- 禁止在默认分支直接编辑 `llmanspec/specs/`；执行 `llman-sdd studio apply` 前请先切至非默认特性分支（`git switch -c <branch>`）。';
      lines.push(
        '',
        '## CLI 回调命令',
        `- 查看完整差异：\`llman-sdd studio diff ${doc.id}\``,
        `- 预校验补丁：\`llman-sdd studio validate ${doc.id} --patch -\``,
        `- 回复评论：\`llman-sdd studio comment reply ${doc.id} <comment-id> --body "<reply>"\``,
        `- 提交非破坏性修订建议：\`llman-sdd studio revise ${doc.id} --file <ops.json> --rationale "<why>"\``,
        `- 预览 .feature 同步：\`llman-sdd studio apply ${doc.id} --dry-run\``,
        branchHint,
      );

      const promptText = lines.join('\n');
      console.log(promptText);

      if (options.copy === true) {
        const copied = tryCopyToClipboard(promptText);
        if (copied) {
          console.error('已将提示词复制到剪贴板。');
        } else {
          console.error('[WARNING] 剪贴板工具不可用，已将提示词输出到标准输出');
        }
      }
    },
  );

  const commentGroup = studio
    .command('comment')
    .description('Reply to anchored Studio draft comments');

  const commentReply = commentGroup
    .command('reply')
    .description('Append an Agent reply to an existing draft comment')
    .argument('<state-id>', 'studio draft state id')
    .argument('<comment-id>', 'target comment id')
    .requiredOption('--body <text>', 'reply message body')
    .option('--resolve', 'mark the target comment as resolved');
  addSpecDirOption(commentReply);
  commentReply.action(
    (
      stateIdArg: string,
      commentId: string,
      options: { body: string; resolve?: boolean; directory?: string },
    ) => {
      if (options.body.trim() === '') {
        throw new CliError('--body must not be empty', 2);
      }
      const rctx = reRootContext(ctx, options.directory);
      const io = makeNodeStudioStateIo(rctx.root);
      const stateId = validateStateId(stateIdArg);
      const doc = readStudioStateOrThrow(io, stateId);
      const nextDoc = replyStudioComment(doc, commentId, {
        author: 'agent',
        body: options.body,
        createdAt: io.now().toISOString(),
        resolve: options.resolve === true,
      });
      writeStudioState(io, nextDoc);
      const replyId = nextDoc.comments.at(-1)?.id ?? '';
      console.log(
        `已在 Studio 状态 ${doc.id} 中回复评论 ${commentId}（回复 id：${replyId}${options.resolve ? '，已解决' : ''}）`,
      );
    },
  );

  const reviseCmd = studio
    .command('revise')
    .description('Append a non-destructive Agent revision proposal from JSON stdin or --file')
    .argument('<state-id>', 'studio draft state id')
    .option(
      '--file <path>',
      'JSON file containing RevisionOp[] or { machineKey?, rationale?, ops }',
    )
    .option('--rationale <text>', 'rationale for the proposed revision')
    .option('--machine <key>', 'target machine key when input is a bare RevisionOp[] array');
  addSpecDirOption(reviseCmd);
  reviseCmd.action(
    (
      stateIdArg: string,
      options: { file?: string; rationale?: string; machine?: string; directory?: string },
    ) => {
      const rctx = reRootContext(ctx, options.directory);
      const io = makeNodeStudioStateIo(rctx.root);
      const stateId = validateStateId(stateIdArg);
      const doc = readStudioStateOrThrow(io, stateId);
      const rawText = readInputText(ctx.cwd, options.file);
      const { machineKey, ops, rationale } = parseRevisionPayload(
        rawText,
        doc,
        options.machine,
        options.rationale,
      );
      const nextDoc = proposeRevision(doc, {
        machineKey,
        rationale,
        ops,
        createdAt: io.now().toISOString(),
        source: 'agent',
      });
      writeStudioState(io, nextDoc);
      const revId = nextDoc.revisions.at(-1)?.id ?? '';
      console.log(
        `已在 Studio 状态 ${doc.id} 中为 ${machineKey} 提交修订建议 ${revId}（${String(ops.length)} 项操作，状态：pending）`,
      );
    },
  );

  const applyCmd = studio
    .command('apply')
    .description('Semantically write validated Studio drafts back into llmanspec/specs/')
    .argument('<state-id>', 'studio draft state id')
    .option('--dry-run', 'preview Unified Diff to stdout on any branch without modifying files');
  addSpecDirOption(applyCmd);
  applyCmd.action((stateIdArg: string, options: { dryRun?: boolean; directory?: string }) => {
    const rctx = reRootContext(ctx, options.directory);
    const io = makeNodeStudioStateIo(rctx.root);
    const stateId = validateStateId(stateIdArg);
    const doc = readStudioStateOrThrow(io, stateId);

    const blockingLines: string[] = [];
    for (const [machineKey, draft] of Object.entries(doc.machines)) {
      if (draft.mode === 'remove') continue;
      if (!draft.current) {
        blockingLines.push(`- ${machineKey}: E1 structure: machine draft has no current graph`);
        continue;
      }
      const diags = validateMachineGraph(draft.current).filter((d) => d.severity === 'error');
      for (const d of diags) {
        const loc = d.targetId ? `${d.targetKind}:${d.targetId}` : d.targetKind;
        blockingLines.push(`- ${machineKey} [${d.code}] (${loc}): ${d.message}`);
      }
    }
    if (blockingLines.length > 0) {
      throw new CliError(
        `cannot apply studio state '${doc.id}': blocking graph diagnostics found:\n${blockingLines.join('\n')}`,
        1,
      );
    }

    const plan = planStudioApply(doc, usedReqIds(rctx.io, resolveRootSpecsDir(undefined, rctx.io)));

    const originalByFile = new Map<string, string | null>();
    const renderedByFile = new Map<string, string>();

    for (const rawDraft of Object.values(plan.doc.machines)) {
      const diff = computeMachineDiff(rawDraft);
      if (!diff.hasChanges) continue;

      const draft = cloneMachineDraft(rawDraft);
      if (!originalByFile.has(draft.sourceFile)) {
        const orig = rctx.io.exists(draft.sourceFile) ? rctx.io.readText(draft.sourceFile) : null;
        originalByFile.set(draft.sourceFile, orig);
      }
      const baseText = renderedByFile.has(draft.sourceFile)
        ? renderedByFile.get(draft.sourceFile)!
        : originalByFile.get(draft.sourceFile)!;
      const updated = renderUpdatedFeatureSource(baseText, draft, {
        existingReqIds: plan.usedReqIds,
      });
      renderedByFile.set(draft.sourceFile, updated);
    }

    const patches: Array<{ file: string; patch: string; nextText: string }> = [];
    for (const [file, nextText] of renderedByFile.entries()) {
      const beforeText = originalByFile.get(file) ?? null;
      const patch = previewFeatureUnifiedDiff(file, beforeText, nextText);
      patches.push({ file, patch, nextText });
    }

    if (options.dryRun === true) {
      if (patches.length === 0) {
        console.log(`Studio 状态 ${doc.id} 没有需要应用的规格 (specs) 变更。`);
        return;
      }
      console.log(patches.map((p) => p.patch.trimEnd()).join('\n\n'));
      return;
    }

    assertNonDefaultBranch(rctx.git);

    if (patches.length === 0) {
      console.log(`Studio 状态 ${doc.id} 没有需要应用的规格 (specs) 变更。`);
      return;
    }

    for (const p of patches) {
      rctx.io.writeText(p.file, p.nextText);
    }

    if (plan.allocations.length > 0) {
      writeStudioState(io, {
        ...plan.doc,
        updatedAt: new Date().toISOString(),
        revision: (doc.revision ?? 0) + 1,
      });
    }

    console.log(`已将 Studio 状态 '${doc.id}' 应用到 ${String(patches.length)} 个文件：`);
    for (const p of patches) {
      console.log(`  - ${p.file}`);
    }
    for (const a of plan.allocations) {
      console.log(`  已为 ${a.machineKey} 分配 @req:${a.reqId}`);
    }
    console.log("下一步：运行 'llman-sdd validate' 并提交更新后的规格。");
  });

  const driftCmd = studio
    .command('drift')
    .description(
      '0-Token offline Runtime Trace reconciliation and @llmanspec: minimal slice packet',
    )
    .option('--trace <path>', 'cross-language JSONL runtime trace file (or "-" for stdin)')
    .option('--since <git-ref>', 'git ref to diff against for @llmanspec: minimal slice packet')
    .option(
      '--write-state',
      'write detected shadow transitions as pending drift-trace proposals into .llman-sdd/studio/states/',
    )
    .option(
      '--fail-on-shadow',
      'exit with code 1 when --trace detects shadow transitions (pure --since mode always exits 0)',
    );
  addJsonFlags(driftCmd);
  addSpecDirOption(driftCmd);
  driftCmd.action(
    (options: {
      trace?: string;
      since?: string;
      writeState?: boolean;
      failOnShadow?: boolean;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      if (options.trace === undefined && options.since === undefined) {
        throw new CliError('specify at least one of --trace <path> or --since <git-ref>', 2);
      }

      const rctx = reRootContext(ctx, options.directory);
      const specsDir = resolveRootSpecsDir(undefined, rctx.io);
      const entries = discoverSpecs(specsDir, rctx.io);
      const extracted = extractStudioMachines(entries);
      const machines = extracted.map((m) => m.machine);

      let parseErrors: RuntimeTraceParseError[] = [];
      let reconcile: RuntimeTraceReconcileResult | null = null;
      let writtenState: { stateId: string; path: string; addedProposalIds: string[] } | null = null;
      let slicePacket: DriftSlicePacket | null = null;

      if (options.trace !== undefined) {
        const rawTrace = readInputText(ctx.cwd, options.trace);
        const parsed = parseRuntimeTraceJsonl(rawTrace);
        parseErrors = parsed.errors;
        reconcile = reconcileRuntimeTrace(machines, parsed.events);

        if (options.writeState === true && reconcile.shadowTransitions.length > 0) {
          const stateIo = makeNodeStudioStateIo(rctx.root);
          const now = stateIo.now().toISOString();
          const existingStates = listStudioStates(stateIo);
          let doc: StudioStateDoc = existingStates[0]
            ? readStudioState(stateIo, existingStates[0].id)
            : createStudioStateDoc({
                id: 'workspace-draft',
                title: 'Workspace Studio Drift Draft',
                createdAt: now,
                drafts: extracted.map((e) => e.draft),
              });

          const missingMachines: Record<string, MachineDraft> = {};
          for (const sh of reconcile.shadowTransitions) {
            if (!doc.machines[sh.machineKey]) {
              const found = extracted.find((e) => e.machine.machineKey === sh.machineKey);
              if (found) missingMachines[sh.machineKey] = cloneMachineDraft(found.draft);
            }
          }
          if (Object.keys(missingMachines).length > 0) {
            doc = { ...doc, machines: { ...doc.machines, ...missingMachines } };
          }

          const applied = applyDriftProposalsToStateDoc(doc, reconcile.shadowTransitions, now);
          const nextDoc: StudioStateDoc = {
            ...applied.doc,
            revision: (applied.doc.revision ?? 0) + 1,
            updatedAt: now,
          };
          const relPath = writeStudioState(stateIo, nextDoc);
          writtenState = {
            stateId: nextDoc.id,
            path: relPath,
            addedProposalIds: applied.addedProposalIds,
          };
        }
      }

      if (options.since !== undefined) {
        let diffText: string;
        try {
          diffText = rctx.git.run(['diff', '-U3', options.since]);
        } catch (error) {
          throw new CliError(
            `git diff against '${options.since}' failed: ${error instanceof Error ? error.message : String(error)}`,
            1,
          );
        }
        const parsedDiffs = parseUnifiedDiffHunks(diffText);
        const diffFiles = parsedDiffs.map((pf) => ({
          file: pf.file,
          content: rctx.io.exists(pf.file) ? rctx.io.readText(pf.file) : '',
          hunks: pf.hunks,
        }));
        slicePacket = buildDriftSlicePacket({
          sinceRef: options.since,
          diffFiles,
          specEntries: entries,
        });
      }

      const payload = {
        mode:
          options.trace !== undefined && options.since !== undefined
            ? 'trace+since'
            : options.trace !== undefined
              ? 'trace'
              : 'since',
        parseErrors,
        reconcile,
        writtenState,
        slicePacket,
      };

      emitStudioOutput(payload, options, () => {
        const lines: string[] = ['# Studio 漂移报告（离线零 Token）'];
        if (parseErrors.length > 0) {
          lines.push('', `## 轨迹解析错误（${String(parseErrors.length)}）`);
          for (const err of parseErrors) {
            lines.push(`- L${String(err.line)}: ${err.message}`);
          }
        }
        if (reconcile) {
          lines.push(
            '',
            `## 运行时轨迹对账（共 ${String(reconcile.totalEvents)} 条事件，已匹配 ${String(reconcile.matchedEvents)} 条）`,
            `- 影子迁移：${String(reconcile.shadowTransitions.length)}`,
            `- 未覆盖规格迁移：${String(reconcile.uncoveredTransitions.length)}`,
            `- 未知状态机：${String(reconcile.unknownMachines.length)}`,
          );
          for (const sh of reconcile.shadowTransitions) {
            const g = sh.condition ? ` [${sh.condition}]` : '';
            lines.push(
              `  [SHADOW] ${sh.machineKey}: ${sh.from} --[${sh.event}${g}]--> ${sh.to} (x${String(sh.count)}, L${sh.sampleLines.join(',L')})`,
            );
          }
          for (const un of reconcile.unknownMachines) {
            lines.push(
              `  [UNKNOWN] ${un.machine} (${un.reason}, x${String(un.count)}, L${un.sampleLines.join(',L')})`,
            );
          }
        }
        if (writtenState) {
          lines.push(
            '',
            `已将漂移轨迹建议 [${writtenState.addedProposalIds.join(', ') || '无变更'}] 写入 ${writtenState.path}（状态：${writtenState.stateId}；未改动 llmanspec/specs/）。`,
          );
        }
        if (slicePacket) {
          lines.push(
            '',
            `## 最小锚点切片（--since ${slicePacket.sinceRef ?? ''}）`,
            `- 变更文件：${String(slicePacket.changedFileCount)}（已锚定 ${String(slicePacket.matchedFiles.length)}，未锚定 ${String(slicePacket.unanchoredFiles.length)}）`,
            `- 受影响规格：${String(slicePacket.impactedSpecs.length)}`,
          );
          for (const sp of slicePacket.impactedSpecs) {
            lines.push(
              `  - [${sp.kind}] ${sp.capability}${sp.reqId ? ` (@req:${sp.reqId})` : ''}: ${sp.title} (${sp.sourceFile})`,
            );
          }
        }
        return lines.join('\n');
      });

      if (parseErrors.length > 0) {
        exitWith(1);
      }
      if (
        options.failOnShadow === true &&
        options.trace !== undefined &&
        (reconcile?.shadowTransitions.length ?? 0) > 0
      ) {
        exitWith(1);
      }
    },
  );

  const openInBrowser = (targetUrl: string): void => {
    if (process.env.LLMAN_SDD_STUDIO_NO_BROWSER === '1') return;
    const cmd =
      process.platform === 'darwin'
        ? ['open', targetUrl]
        : process.platform === 'win32'
          ? ['cmd', '/c', 'start', '', targetUrl]
          : ['xdg-open', targetUrl];
    const [bin, ...args] = cmd;
    if (bin) spawnSync(bin, args, { stdio: 'ignore' });
  };

  const registerServeOpts = (cmd: Command): Command =>
    cmd
      .option('--port <port>', 'port to listen on', '4710')
      .option('--host <addr>', 'bind host address', '127.0.0.1')
      .option('--open', 'open the browser once the Hub is ready')
      .option('--demo', 'load built-in self-hosting studio-web and sample drafts')
      .option('--directory <path>', 'target project directory');

  interface ServeCliOpts {
    port?: string;
    host?: string;
    open?: boolean;
    demo?: boolean;
    directory?: string;
  }

  const parseServeBind = (options: ServeCliOpts): { host: string; port: number; dir: string } => {
    const port = Number(options.port ?? '4710');
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new CliError(`invalid --port value: ${String(options.port)}`, 2);
    }
    const host = options.host ?? '127.0.0.1';
    const dir = options.directory !== undefined ? resolve(ctx.cwd, options.directory) : ctx.cwd;
    return { host, port, dir };
  };

  const runStudioHubForeground = async (options: ServeCliOpts): Promise<void> => {
    const { host, port, dir } = parseServeBind(options);
    const live = await resolveLiveHub(defaultHubFilePath());
    if (live !== null) {
      const baseOrigin = formatConnectUrl(live.info.host, live.info.port);
      const authQuery =
        live.info.token !== undefined ? `?auth=${encodeURIComponent(live.info.token)}` : '';
      if (options.open === true) {
        if (isStudioWorkspaceDirectory(dir)) {
          const reg = await registerWorkspaceOnLiveHub(live.info, dir);
          if (!reg.ok) {
            throw new CliError(reg.error, 1);
          }
          const wsUrl = `${baseOrigin}/p/${encodeURIComponent(reg.data.workspace.wsKey)}${authQuery}`;
          console.log(`已复用运行中的 Studio Hub：${wsUrl}（工作区 ${reg.data.workspace.wsKey}）`);
          openInBrowser(wsUrl);
          return;
        }
        const homeUrl = `${baseOrigin}/${authQuery}`;
        console.log(`已复用运行中的 Studio Hub：${homeUrl}（全局工作区首页）`);
        openInBrowser(homeUrl);
        return;
      }
      const entryUrl = `${baseOrigin}/${authQuery}`;
      throw new CliError(
        `Studio Hub already running at ${entryUrl}; run \`llman-sdd studio stop\` before starting another one`,
        1,
      );
    }
    const envToken = (process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN ?? '').trim();
    const authEnabled = envToken !== '' || !isLoopbackHost(host);
    let hub: Awaited<ReturnType<typeof startStudioHub>>;
    try {
      hub = await startStudioHub({
        initialDirectory: dir,
        host,
        port,
        ...(envToken !== '' ? { authToken: envToken } : {}),
        authEnabled,
        version: cliVersion,
        demo: options.demo === true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as { code?: unknown }).code;
      if (code === 'EADDRINUSE' || message.includes('EADDRINUSE') || /in use/iu.test(message)) {
        throw new CliError(
          `port ${String(port)} is already in use; pass --port <port> to choose another one`,
          1,
        );
      }
      throw error;
    }
    const hasWorkspace = hub.activeWsKey !== null;
    const targetBase = hasWorkspace
      ? `${hub.url}/p/${encodeURIComponent(hub.activeWsKey!)}`
      : `${hub.url}/`;
    const scopeLabel = hasWorkspace ? `工作区 ${hub.activeWsKey!}` : '全局工作区首页';
    if (authEnabled && envToken === '' && hub.token !== null) {
      const entryUrl = `${targetBase}?auth=${encodeURIComponent(hub.token)}`;
      console.log(`Studio：${entryUrl}（${scopeLabel}）`);
      if (options.open === true) openInBrowser(entryUrl);
    } else {
      console.log(`Studio：${hub.url}/（${scopeLabel}）`);
      if (options.open === true) openInBrowser(targetBase);
    }
    const shutdown = (): void => {
      void hub.close().finally(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    await new Promise<void>(() => {});
  };

  registerServeOpts(
    studio
      .command('serve')
      .description(
        'Start the local Studio Web workbench server in the foreground (loopback by default; pass --open to launch the browser)',
      ),
  ).action(async (options: ServeCliOpts) => {
    await runStudioHubForeground(options);
  });

  studio
    .command('stop')
    .description('Stop the running local Studio Hub')
    .option('-d, --directory <dir>', 'Project root directory')
    .action(async () => {
      const hubFile = defaultHubFilePath();
      const live = await resolveLiveHub(hubFile);
      if (!live) {
        console.log('未发现运行中的 llman-sdd Studio Hub。');
        return;
      }
      try {
        process.kill(live.info.pid, 'SIGTERM');
      } catch {}
      removeHubInfoFile(hubFile);
      console.log(`已停止 llman-sdd Studio Hub（pid ${String(live.info.pid)}）。`);
    });

  registerStudioMcp(studio, ctx);
}
