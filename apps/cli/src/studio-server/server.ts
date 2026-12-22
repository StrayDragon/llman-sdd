/**
 * Hono + @hono/node-server local Studio Hub (studio-web r144, r145, r147).
 * - Pure Web Standard Request/Response + node:* (zero Bun.* APIs, dual-runtime compliant)
 * - Shared Zod v4 contracts from @llman-sdd/core
 * - Loopback security, lazy spec loading, optimistic revision locking, SSE with .git/HEAD & echo filter
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from 'node:fs';
import type { AddressInfo } from 'node:net';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { serve, type ServerType } from '@hono/node-server';
import {
  acceptRevisionProposal,
  applyDocSyncPicks,
  applySyncPicks,
  mergeDemoDraftsWithExtracted,
  buildForestGraph,
  buildProposalDraft,
  buildWorkspaceSearchDocuments,
  computeMachineDiff,
  computeProjectId,
  createStudioStateDoc,
  currentBranch,
  defaultBranch,
  detectConvertibleStructure,
  discoverRoots,
  discoverSpecs,
  exportProposalRequestSchema,
  extractDecisionTables,
  extractProjectName,
  extractStudioMachines,
  fillMissingExtractedMachines,
  formatSemanticDiff,
  graphMermaid,
  listStudioStates,
  makeSpawnGit,
  previewFeatureUnifiedDiff,
  projectTargetsResponseSchema,
  pruneStudioTimelines,
  putLayoutRequestSchema,
  putStateRequestSchema,
  putViewsRequestSchema,
  readStudioState,
  readStudioViews,
  registerWorkspaceRequestSchema,
  registerWorkspaceResponseSchema,
  removeRecentWorkspace,
  upsertRecentWorkspace,
  workspacesResponseSchema,
  planStudioApply,
  rejectRevisionProposal,
  renderUpdatedFeatureSource,
  resolveInstanceRoot,
  ruleHasRunnableScenario,
  closeSyncSnapshot,
  searchWorkspaceBm25,
  snapshotBeforeSync,
  specIdOf,
  SPECS_DIR,
  studioSearchRequestSchema,
  syncApplyRequestSchema,
  syncApplyResponseSchema,
  syncPreviewResponseSchema,
  usedReqIds,
  validateStateId,
  worktreeList,
  writeStudioState,
  writeStudioViews,
  type BootstrapResponse,
  type HealthResponse,
  type SpecDetailResponse,
  type StudioSearchResponse,
  type SpecEntry,
  type SpecIndexEdge,
  type SpecIndexItem,
  formatStudioFocusToken,
  formatStudioNestToken,
  parseStudioDeepLink,
  studioDeepLinkJsonSchema,
  type RecentWorkspaceEntry,
  type StudioFocusContext,
  type StudioProjectSummary,
  type StudioSseEvent,
  type StudioStateDoc,
  type StudioTheoremDto,
  type TheoremEntry,
  type TheoremProtectionSummary,
  type WorkspaceItem,
} from '@llman-sdd/core';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';

import { ensureLocalStateGitignore, makeNodeStudioStateIo } from '../commands/studioShared.ts';
import { makeIo } from '../io.ts';
import { currentPlatform, makeCommandRunner } from '../theorems/runner.ts';
import { loadTheoremWorkspace } from '../theorems/workspace.ts';
import { computeWorkspaceChangeScope } from './changeScope.ts';
import {
  canonicalizeFsPath,
  defaultHubFilePath,
  defaultRecentWorkspacesFilePath,
  formatConnectUrl,
  readRecentWorkspacesFile,
  removeHubInfoFile,
  writeHubInfoFile,
  writeRecentWorkspacesFile,
} from './hub.ts';
import { renderNegotiatedMarkdown, resolveNegotiatedFormat } from './negotiate.ts';
import { createLoopbackSecurityMiddleware, generateStudioToken } from './security.ts';
import { loadStudioAsset, renderSpaHtmlWithFocus } from './static.ts';
import { collectDiskSyncPreview, fileDomainMatchesDisk } from './syncDisk.ts';

function pruneStateDocBeforeWrite(doc: StudioStateDoc): StudioStateDoc {
  const nowIso = new Date().toISOString();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return pruneStudioTimelines(doc, nowIso, timeZone, 30);
}

function loadStudioTheorems(instanceRoot: string): {
  theorems: StudioTheoremDto[];
  entries: TheoremEntry[];
  summary: TheoremProtectionSummary;
} {
  const workspace = loadTheoremWorkspace({
    io: makeIo(instanceRoot),
    root: instanceRoot,
    run: makeCommandRunner({ cwd: instanceRoot }),
    platform: currentPlatform(),
  });
  const theorems: StudioTheoremDto[] = workspace.theorems.map((theorem) => ({
    id: theorem.id,
    title: theorem.title,
    statement: theorem.statement,
    rationale: theorem.rationale,
    severity: theorem.severity,
    status: theorem.status,
    ...(theorem.scope !== undefined ? { scope: theorem.scope } : {}),
    ...(theorem.tags.length > 0 ? { tags: theorem.tags } : {}),
    ...(theorem.verify !== undefined ? { verify: theorem.verify } : {}),
    filePath: theorem.filePath,
    lockStrength: workspace.lockStrengthByFile[theorem.filePath] ?? 'none',
  }));
  const strong = theorems.filter((theorem) => theorem.lockStrength === 'strong').length;
  const weak = theorems.filter((theorem) => theorem.lockStrength === 'weak').length;
  return {
    theorems,
    entries: workspace.theorems,
    summary: {
      stateCode: workspace.diagnosis.code,
      total: theorems.length,
      strongLocked: strong,
      weakLocked: weak,
      unlocked: theorems.length - strong - weak,
    },
  };
}
export interface StudioHubOptions {
  initialDirectory?: string;
  host?: string;
  port?: number;
  authEnabled?: boolean;
  authToken?: string;
  demo?: boolean;
  version?: string;
  hubFilePath?: string;
  writeHubFile?: boolean;
  recentWorkspacesFilePath?: string;
  persistRecentWorkspaces?: boolean;
  studioDistDir?: string;
}

export interface RunningStudioHub {
  app: Hono;
  host: string;
  port: number;
  url: string;
  token: string | null;
  activeWsKey: string | null;
  registerWorkspace: (directory: string) => WorkspaceItem;
  broadcastEvent: (event: StudioSseEvent) => void;
  close: () => Promise<void>;
}

interface WorkspaceRecord {
  item: WorkspaceItem;
  repoRoot: string;
  demoMode: boolean;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

let atomicWriteSeq = 0;

function makeWsKey(repoRoot: string, repo: string, branch: string, instanceRel: string): string {
  const projectKey = computeProjectId(canonicalizeFsPath(repoRoot));
  const safeBranch = branch.replaceAll(/[^\w.-]+/gu, '-').replace(/\.+$/u, '') || 'branch';
  const safeRel =
    instanceRel === '' || instanceRel === '.'
      ? 'root'
      : instanceRel.replaceAll('\\', '/').replaceAll('/', '_').replace(/\.+$/u, '') || 'root';
  return `${repo}@${projectKey}@${safeBranch}@${safeRel}`;
}

function resolveGitDir(worktreePath: string): string | null {
  const dotGit = join(worktreePath, '.git');
  if (!existsSync(dotGit)) return null;
  try {
    const st = statSync(dotGit);
    if (st.isDirectory()) return dotGit;
    if (st.isFile()) {
      const content = readFileSync(dotGit, 'utf8').trim();
      const m = /^gitdir:\s*(.+)$/mu.exec(content);
      if (m?.[1]) return resolve(dirname(dotGit), m[1].trim());
    }
  } catch {
    return null;
  }
  return null;
}

function isProtectedBranchName(branch: string, defBranch: string): boolean {
  return branch === defBranch || branch === 'main' || branch === 'master';
}

export function detectWorkspaceRoots(directory: string): string[] {
  const absDir = canonicalizeFsPath(directory);
  if (!existsSync(absDir)) return [];
  const io = makeIo(absDir);
  const discovered = discoverRoots(absDir, io);
  if (discovered.length > 0) {
    return discovered.map((r) => canonicalizeFsPath(r.rootDir));
  }
  const enclosing = resolveInstanceRoot(absDir, io);
  if (enclosing !== null) {
    return [canonicalizeFsPath(enclosing)];
  }
  return [];
}

export function isStudioWorkspaceDirectory(directory: string): boolean {
  return detectWorkspaceRoots(directory).length > 0;
}

function discoverWorkspaceRecord(directory: string, demoMode: boolean): WorkspaceRecord {
  const absDir = canonicalizeFsPath(directory);
  const io = makeIo(absDir);
  const instanceRoot = canonicalizeFsPath(resolveInstanceRoot(absDir, io) ?? absDir);
  const git = makeSpawnGit(instanceRoot);
  let branch = 'main';
  let defBranch = 'main';
  let repoRoot = instanceRoot;
  let worktreePath = instanceRoot;
  try {
    branch = currentBranch(git) || 'main';
    defBranch = defaultBranch(git) || 'main';
    const wts = worktreeList(git);
    if (wts[0]?.path) repoRoot = canonicalizeFsPath(wts[0].path);
    let bestLen = -1;
    for (const wt of wts) {
      const wtPath = canonicalizeFsPath(wt.path);
      if (
        (instanceRoot === wtPath || instanceRoot.startsWith(`${wtPath}${sep}`)) &&
        wtPath.length > bestLen
      ) {
        bestLen = wtPath.length;
        worktreePath = wtPath;
        if (wt.branch) branch = wt.branch;
      }
    }
  } catch {}
  const repo = basename(repoRoot) || 'workspace';
  const relRaw = relative(worktreePath, instanceRoot).replaceAll('\\', '/');
  const instanceRel = relRaw === '' || relRaw.startsWith('..') ? '.' : relRaw;
  const specIo = makeIo(instanceRoot);
  const entries = discoverSpecs('llmanspec/specs', specIo);
  const wsKey = makeWsKey(repoRoot, repo, branch, instanceRel);
  return {
    item: {
      wsKey,
      repo,
      branch,
      worktreePath,
      instanceRoot,
      instanceRel,
      protected: isProtectedBranchName(branch, defBranch),
      specCount: entries.length,
    },
    repoRoot,
    demoMode,
  };
}

function discoverProjectTargets(
  repoRootOrDir: string,
  demoMode: boolean,
): { repoRoot: string; name: string; missing: boolean; targets: WorkspaceItem[] } {
  const canonical = canonicalizeFsPath(repoRootOrDir);
  if (!existsSync(canonical)) {
    return {
      repoRoot: canonical,
      name: extractProjectName(canonical),
      missing: true,
      targets: [],
    };
  }
  const seen = new Map<string, WorkspaceItem>();
  try {
    const git = makeSpawnGit(canonical);
    const wts = worktreeList(git);
    if (wts.length > 0) {
      const mainRoot = canonicalizeFsPath(wts[0]!.path);
      const repo = basename(mainRoot) || extractProjectName(mainRoot);
      const defBranch = defaultBranch(makeSpawnGit(mainRoot)) || 'main';
      for (const wt of wts) {
        const wtPath = canonicalizeFsPath(wt.path);
        if (!existsSync(wtPath)) continue;
        const roots = discoverRoots(wtPath, makeIo(wtPath));
        for (const r of roots) {
          const instRoot = canonicalizeFsPath(r.rootDir);
          const relRaw = relative(wtPath, instRoot).replaceAll('\\', '/');
          const instanceRel = relRaw === '' || relRaw.startsWith('..') ? '.' : relRaw;
          const br = wt.branch || 'detached';
          const entries = discoverSpecs('llmanspec/specs', makeIo(instRoot));
          const wsKey = makeWsKey(mainRoot, repo, br, instanceRel);
          if (!seen.has(wsKey)) {
            seen.set(wsKey, {
              wsKey,
              repo,
              branch: br,
              worktreePath: wtPath,
              instanceRoot: instRoot,
              instanceRel,
              protected: isProtectedBranchName(br, defBranch),
              specCount: entries.length,
            });
          }
        }
      }
      return {
        repoRoot: mainRoot,
        name: repo,
        missing: false,
        targets: [...seen.values()],
      };
    }
  } catch {}
  const roots = detectWorkspaceRoots(canonical);
  for (const rootDir of roots) {
    const rec = discoverWorkspaceRecord(rootDir, demoMode);
    if (!seen.has(rec.item.wsKey)) {
      seen.set(rec.item.wsKey, rec.item);
    }
  }
  return {
    repoRoot: canonical,
    name: extractProjectName(canonical),
    missing: false,
    targets: [...seen.values()],
  };
}

function discoverPeerWorktrees(ws: WorkspaceItem): WorkspaceItem[] {
  const peers: WorkspaceItem[] = [];
  try {
    const git = makeSpawnGit(ws.instanceRoot);
    const defBranch = defaultBranch(git) || 'main';
    const wts = worktreeList(git);
    const mainRoot = canonicalizeFsPath(wts[0]?.path ?? ws.worktreePath);
    for (const wt of wts) {
      if (resolve(wt.path) === resolve(ws.worktreePath)) continue;
      const targetRoot = ws.instanceRel === '.' ? wt.path : join(wt.path, ws.instanceRel);
      if (!existsSync(targetRoot)) continue;
      const br = wt.branch || 'detached';
      const entries = discoverSpecs('llmanspec/specs', makeIo(targetRoot));
      peers.push({
        wsKey: makeWsKey(mainRoot, ws.repo, br, ws.instanceRel),
        repo: ws.repo,
        branch: br,
        worktreePath: wt.path,
        instanceRoot: targetRoot,
        instanceRel: ws.instanceRel,
        protected: isProtectedBranchName(br, defBranch),
        specCount: entries.length,
      });
    }
  } catch {}
  return peers;
}

function readSpecSource(instanceRoot: string, fileName: string): string {
  const abs = resolve(instanceRoot, fileName);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

function buildSpecIndex(
  instanceRoot: string,
  entries: readonly SpecEntry[],
  stateDoc: StudioStateDoc,
): {
  specs: SpecIndexItem[];
  edges: SpecIndexEdge[];
  staleFiles: string[];
} {
  const forest = buildForestGraph(entries);
  const staleFiles: string[] = [];

  const specs: SpecIndexItem[] = forest.nodes.map((node) => {
    const rawSource = readSpecSource(instanceRoot, node.file);
    const expectedHash = stateDoc.baseHashes?.[node.file];
    const stale = expectedHash !== undefined && expectedHash !== sha256Hex(rawSource);
    if (stale) staleFiles.push(node.file);
    return {
      id: node.id,
      title: node.title,
      file: node.file,
      kind: node.kind,
      hardness: node.hardness,
      ruleCount: node.ruleCount,
      scenarioCount: node.scenarioCount,
      decisionTableCount: node.decisionTableCount,
      machineKeys: node.machineKeys,
      ...(node.graphItems ? { graphItems: node.graphItems } : {}),
      ...(node.kindCounts ? { kindCounts: node.kindCounts } : {}),
      summary: node.summary,
      reqPreview: node.reqPreview,
      tags: node.tags,
      stale,
    };
  });

  const edges: SpecIndexEdge[] = forest.edges.map((e) => ({
    id: e.id,
    from: e.from,
    to: e.to,
    label: e.label,
    kind: e.kind,
    evidence: e.evidence,
  }));

  return { specs, edges, staleFiles };
}

function mergeColdLayouts(instanceRoot: string, doc: StudioStateDoc): StudioStateDoc {
  const dir = join(instanceRoot, '.llman-sdd', 'studio', 'layouts');
  if (!existsSync(dir)) return doc;
  const layouts: StudioStateDoc['layouts'] = { ...doc.layouts };
  const edgeBends: NonNullable<StudioStateDoc['edgeBends']> = { ...doc.edgeBends };
  let changed = false;
  try {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json') || file.startsWith('.')) continue;
      try {
        const parsed = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
          machineKey?: string;
          positions?: Record<string, { x: number; y: number }>;
          edgeBends?: Record<string, { dx: number; dy: number }>;
        };
        if (typeof parsed.machineKey !== 'string' || parsed.machineKey === '') continue;
        if (parsed.positions && typeof parsed.positions === 'object') {
          layouts[parsed.machineKey] = {
            ...layouts[parsed.machineKey],
            ...parsed.positions,
          };
          changed = true;
        }
        if (parsed.edgeBends && typeof parsed.edgeBends === 'object') {
          edgeBends[parsed.machineKey] = {
            ...edgeBends[parsed.machineKey],
            ...parsed.edgeBends,
          };
          changed = true;
        }
      } catch {}
    }
  } catch {
    return doc;
  }
  return changed ? { ...doc, layouts, edgeBends } : doc;
}

function fillLeftoverFromDisk(instanceRoot: string, doc: StudioStateDoc): StudioStateDoc {
  const entries = discoverSpecs('llmanspec/specs', makeIo(instanceRoot));
  return fillMissingExtractedMachines(doc, extractStudioMachines(entries));
}

function loadOrCreateActiveStateDoc(
  instanceRoot: string,
  entries: readonly SpecEntry[],
  demoMode: boolean,
): StudioStateDoc {
  const stateIo = makeNodeStudioStateIo(instanceRoot);
  const existing = listStudioStates(stateIo);
  if (existing[0]) {
    const leftover = mergeColdLayouts(instanceRoot, readStudioState(stateIo, existing[0].id));
    return fillMissingExtractedMachines(leftover, extractStudioMachines(entries));
  }
  const extracted = extractStudioMachines(entries).map((m) => m.draft);
  const drafts = demoMode ? mergeDemoDraftsWithExtracted(extracted) : extracted;
  const baseHashes: Record<string, string> = {};
  for (const e of entries) {
    baseHashes[e.fileName] = sha256Hex(readSpecSource(instanceRoot, e.fileName));
  }
  const now = new Date().toISOString();
  const doc = createStudioStateDoc({
    id: 'workspace-draft',
    title: `${basename(instanceRoot)} Studio Draft`,
    createdAt: now,
    drafts,
  });
  return mergeColdLayouts(instanceRoot, { ...doc, revision: 0, baseHashes });
}

function buildSpecDetail(
  instanceRoot: string,
  entry: SpecEntry,
  machineKeys: string[],
): SpecDetailResponse {
  const rawText = readSpecSource(instanceRoot, entry.fileName);
  const decisionTables = extractDecisionTables(entry.doc);
  const kind: SpecDetailResponse['kind'] =
    machineKeys.length > 0 ? 'machine' : decisionTables.length > 0 ? 'decision' : 'doc';
  const rules = entry.doc.rules.map((r) => ({
    reqId: r.reqId || null,
    title: r.title,
    description: r.description,
    hardness: (ruleHasRunnableScenario(r) ? 'tested' : 'doc') as 'tested' | 'doc',
    scenarioCount: r.scenarios.length,
    scenarios: r.scenarios.map((sc) => ({
      name: sc.name,
      steps: sc.steps.map((st) => `${st.kind}: ${st.text}`),
    })),
  }));
  return {
    id: specIdOf(entry),
    file: entry.fileName,
    purpose: entry.doc.header.purpose ?? '',
    kind,
    baseHash: sha256Hex(rawText),
    rawText,
    rules,
    decisionTables,
    machineKeys,
    convertibleHint: detectConvertibleStructure(
      entry.doc,
      machineKeys.length > 0,
      decisionTables.length > 0,
    ),
  };
}

export interface CreatedStudioHubApp {
  app: Hono;
  host: string;
  token: string | null;
  activeWsKey: string | null;
  registerWorkspace: (directory: string) => WorkspaceItem;
  broadcastEvent: (event: StudioSseEvent) => void;
  setBoundPort: (port: number) => void;
  cleanup: () => void;
}

export function createStudioHubApp(options: StudioHubOptions): CreatedStudioHubApp {
  const host = options.host ?? '127.0.0.1';
  const version = options.version ?? '0.12.0';
  // ~keep 传入 authToken 即隐含启用检查，防止库级调用方漏传 authEnabled 时静默丢弃固定令牌
  const authEnabled = options.authEnabled === true || options.authToken !== undefined;
  const token = authEnabled ? (options.authToken ?? generateStudioToken()) : null;
  const demoDefault = options.demo === true;
  let boundPort = options.port ?? 4710;
  const recentFilePath = options.recentWorkspacesFilePath ?? defaultRecentWorkspacesFilePath();
  const persistRecent =
    options.persistRecentWorkspaces ?? options.recentWorkspacesFilePath !== undefined;

  let recentEntries: RecentWorkspaceEntry[] = persistRecent
    ? readRecentWorkspacesFile(recentFilePath).recent
    : [];

  const syncRecentFromDisk = (): RecentWorkspaceEntry[] => {
    if (!persistRecent) return recentEntries;
    const disk = readRecentWorkspacesFile(recentFilePath).recent;
    recentEntries = disk;
    return recentEntries;
  };

  const recordProject = (repoRoot: string): void => {
    const canonical = canonicalizeFsPath(repoRoot);
    const base = persistRecent ? readRecentWorkspacesFile(recentFilePath).recent : recentEntries;
    recentEntries = upsertRecentWorkspace(base, canonical, new Date().toISOString());
    if (persistRecent) {
      writeRecentWorkspacesFile(recentFilePath, { recent: recentEntries });
    }
  };

  const workspaces = new Map<string, WorkspaceRecord>();
  const registerWorkspace = (dir: string, recordInRecent = true): WorkspaceItem => {
    const absDir = canonicalizeFsPath(dir);
    const detected = detectWorkspaceRoots(absDir);
    const roots = detected.length > 0 ? detected : [absDir];
    let firstRec: WorkspaceRecord | null = null;
    for (const rootDir of roots) {
      const rec = discoverWorkspaceRecord(rootDir, demoDefault);
      workspaces.set(rec.item.wsKey, rec);
      if (!firstRec) firstRec = rec;
    }
    const chosen = firstRec ?? discoverWorkspaceRecord(absDir, demoDefault);
    if (recordInRecent && detected.length > 0) {
      recordProject(chosen.repoRoot);
    }
    return chosen.item;
  };

  let primaryWs: WorkspaceItem | null = null;
  if (options.initialDirectory !== undefined && options.initialDirectory.trim() !== '') {
    const initialRoots = detectWorkspaceRoots(options.initialDirectory);
    if (initialRoots.length > 0) {
      primaryWs = registerWorkspace(options.initialDirectory, true);
    } else if (demoDefault) {
      primaryWs = registerWorkspace(options.initialDirectory, false);
    }
  }
  let activeWsKey: string | null = primaryWs?.wsKey ?? null;

  const subscribers = new Set<(event: StudioSseEvent) => void>();
  const sseClosers = new Set<() => void>();
  const broadcastEvent = (event: StudioSseEvent): void => {
    for (const fn of subscribers) {
      try {
        fn(event);
      } catch {}
    }
  };

  const watchers: FSWatcher[] = [];
  const watchedWsKeys = new Set<string>();
  const watchTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let lastSelfStateWriteAt = 0;
  const attachWatchers = (ws: WorkspaceItem): void => {
    if (watchedWsKeys.has(ws.wsKey)) return;
    watchedWsKeys.add(ws.wsKey);
    const gitDir = resolveGitDir(ws.worktreePath);
    const watchTargets: Array<{ dir: string; kind: 'specs' | 'git' | 'states' }> = [
      { dir: join(ws.instanceRoot, 'llmanspec', 'specs'), kind: 'specs' },
      { dir: join(ws.instanceRoot, 'llmanspec', 'changes'), kind: 'specs' },
      { dir: join(ws.instanceRoot, '.llman-sdd', 'studio', 'states'), kind: 'states' },
      ...(gitDir ? [{ dir: gitDir, kind: 'git' as const }] : []),
    ];
    for (const { dir: target, kind } of watchTargets) {
      if (!existsSync(target)) continue;
      const timerKey = `${ws.wsKey}:${kind}:${target}`;
      try {
        const w = watch(target, { persistent: false }, (_evType, fileName) => {
          if (kind === 'git' && (!fileName || !String(fileName).includes('HEAD'))) return;
          if (kind === 'states') {
            if (Date.now() - lastSelfStateWriteAt < 600) return;
            if (
              fileName &&
              (!String(fileName).endsWith('.json') || String(fileName).startsWith('.'))
            )
              return;
          }
          const prev = watchTimers.get(timerKey);
          if (prev) clearTimeout(prev);
          watchTimers.set(
            timerKey,
            setTimeout(() => {
              watchTimers.delete(timerKey);
              if (kind === 'git') {
                const refreshed = discoverWorkspaceRecord(ws.instanceRoot, demoDefault);
                workspaces.set(ws.wsKey, {
                  ...refreshed,
                  item: { ...refreshed.item, wsKey: ws.wsKey },
                });
                broadcastEvent({
                  type: 'git-head-changed',
                  wsKey: ws.wsKey,
                  branch: refreshed.item.branch,
                  protected: refreshed.item.protected,
                });
              } else if (kind === 'states') {
                const stateId = fileName
                  ? String(fileName).replace(/\.json$/u, '')
                  : 'workspace-draft';
                broadcastEvent({
                  type: 'state-updated',
                  wsKey: ws.wsKey,
                  stateId,
                  revision: 0,
                  originClientId: null,
                });
              } else {
                broadcastEvent({
                  type: 'specs-changed',
                  wsKey: ws.wsKey,
                  changedFiles: fileName ? [String(fileName)] : [],
                });
              }
            }, 150),
          );
        });
        watchers.push(w);
      } catch {}
    }
  };
  if (primaryWs) {
    attachWatchers(primaryWs);
  }

  const findProjectRepoRoot = (projectId: string): string | null => {
    const entries = syncRecentFromDisk();
    for (const entry of entries) {
      const canonical = canonicalizeFsPath(entry.path);
      if (computeProjectId(canonical) === projectId) return canonical;
    }
    for (const rec of workspaces.values()) {
      if (computeProjectId(rec.repoRoot) === projectId) return rec.repoRoot;
    }
    return null;
  };

  const buildProjectSummaries = (): StudioProjectSummary[] => {
    const entries = syncRecentFromDisk();
    const byRoot = new Map<string, { repoRoot: string; lastOpenedAt: string }>();
    for (const entry of entries) {
      const canonical = canonicalizeFsPath(entry.path);
      if (!byRoot.has(canonical)) {
        byRoot.set(canonical, { repoRoot: canonical, lastOpenedAt: entry.lastOpenedAt });
      }
    }
    const summaries: StudioProjectSummary[] = [];
    for (const { repoRoot, lastOpenedAt } of byRoot.values()) {
      const projectId = computeProjectId(repoRoot);
      const name = extractProjectName(repoRoot);
      const missing = !existsSync(repoRoot);
      const mounted = [...workspaces.values()]
        .filter((w) => w.repoRoot === repoRoot)
        .map((w) => w.item);
      const active = activeWsKey !== null && mounted.some((w) => w.wsKey === activeWsKey);
      let targets: WorkspaceItem[] | undefined;
      if (active && !missing) {
        const discovered = discoverProjectTargets(repoRoot, demoDefault);
        const merged = new Map<string, WorkspaceItem>();
        for (const t of discovered.targets) merged.set(t.wsKey, t);
        for (const m of mounted) if (!merged.has(m.wsKey)) merged.set(m.wsKey, m);
        targets = [...merged.values()];
      }
      summaries.push({
        projectId,
        name,
        repoRoot,
        lastOpenedAt,
        missing,
        active,
        ...(targets !== undefined ? { targets } : {}),
      });
    }
    summaries.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      const cmp = b.lastOpenedAt.localeCompare(a.lastOpenedAt);
      if (cmp !== 0) return cmp;
      return a.name.localeCompare(b.name);
    });
    return summaries;
  };

  const resolveWs = (wsKeyParam?: string): WorkspaceRecord | null => {
    if (!wsKeyParam || wsKeyParam === 'default') {
      if (activeWsKey === null) return null;
      return workspaces.get(activeWsKey) ?? workspaces.values().next().value ?? null;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(wsKeyParam);
    } catch {
      return null;
    }
    const direct = workspaces.get(decoded);
    if (direct) return direct;
    const normalized = decoded.endsWith('@.')
      ? `${decoded.slice(0, -1)}root`
      : decoded.endsWith('@')
        ? `${decoded}root`
        : decoded;
    const hit = workspaces.get(normalized);
    if (hit) return hit;

    const repoHint = normalized.split('@')[0] ?? '';
    for (const entry of syncRecentFromDisk()) {
      if (!existsSync(entry.path)) continue;
      if (repoHint !== '' && extractProjectName(entry.path) !== repoHint) continue;
      const discovered = discoverProjectTargets(entry.path, demoDefault);
      const matched = discovered.targets.find((t) => t.wsKey === normalized);
      if (matched) {
        const mounted = registerWorkspace(matched.instanceRoot, true);
        const record = workspaces.get(normalized) ?? workspaces.get(mounted.wsKey);
        if (!record) continue;
        attachWatchers(record.item);
        activeWsKey = record.item.wsKey;
        broadcastEvent({ type: 'workspaces-updated' });
        return record;
      }
    }
    return null;
  };

  const app = new Hono();
  app.use(
    '*',
    createLoopbackSecurityMiddleware({
      authEnabled,
      expectedToken: token ?? '',
      boundHost: host,
    }),
  );

  app.get('/api/health', (c) => {
    const payload: HealthResponse = {
      ok: true,
      service: 'llman-sdd-studio',
      version,
      pid: process.pid,
      workspaceCount: workspaces.size,
    };
    return c.json(payload);
  });

  app.get('/api/workspaces', (c) => {
    return c.json(
      workspacesResponseSchema.parse({
        activeWsKey,
        workspaces: [...workspaces.values()].map((w) => w.item),
        projects: buildProjectSummaries(),
      }),
    );
  });

  app.get('/api/projects/:projectId/targets', (c) => {
    const projectId = decodeURIComponent(c.req.param('projectId'));
    const repoRoot = findProjectRepoRoot(projectId);
    if (!repoRoot) {
      return c.json({ error: `未找到项目：${projectId}` }, 404);
    }
    const discovered = discoverProjectTargets(repoRoot, demoDefault);
    const merged = new Map<string, WorkspaceItem>();
    for (const t of discovered.targets) merged.set(t.wsKey, t);
    for (const rec of workspaces.values()) {
      if (rec.repoRoot === repoRoot && !merged.has(rec.item.wsKey)) {
        merged.set(rec.item.wsKey, rec.item);
      }
    }
    return c.json(
      projectTargetsResponseSchema.parse({
        projectId,
        name: discovered.name,
        repoRoot: discovered.repoRoot,
        missing: discovered.missing,
        targets: [...merged.values()],
      }),
    );
  });

  app.delete('/api/projects/:projectId', (c) => {
    const projectId = decodeURIComponent(c.req.param('projectId'));
    const repoRoot = findProjectRepoRoot(projectId);
    const base = persistRecent ? readRecentWorkspacesFile(recentFilePath).recent : recentEntries;
    recentEntries = removeRecentWorkspace(base, repoRoot ?? projectId);
    if (persistRecent) {
      writeRecentWorkspacesFile(recentFilePath, { recent: recentEntries });
    }
    if (repoRoot && activeWsKey !== null) {
      const activeRec = workspaces.get(activeWsKey);
      if (activeRec?.repoRoot === repoRoot) activeWsKey = null;
    }
    broadcastEvent({ type: 'workspaces-updated' });
    return c.json({ ok: true, projectId });
  });

  app.post('/api/workspaces', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const parsed = registerWorkspaceRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: '请求体无效', issues: parsed.error.issues }, 400);
    }
    if (!existsSync(parsed.data.directory)) {
      return c.json({ error: `目录不存在：${parsed.data.directory}` }, 400);
    }
    if (!demoDefault && !isStudioWorkspaceDirectory(parsed.data.directory)) {
      return c.json(
        {
          error: `目录不是有效的 llman-sdd 工作区（缺少 llmanspec/）：${parsed.data.directory}`,
        },
        400,
      );
    }
    const item = registerWorkspace(parsed.data.directory, true);
    activeWsKey = item.wsKey;
    attachWatchers(item);
    broadcastEvent({ type: 'workspaces-updated' });
    return c.json(
      registerWorkspaceResponseSchema.parse({ activeWsKey: item.wsKey, workspace: item }),
      201,
    );
  });

  const handleBootstrap = (wsKeyParam?: string): BootstrapResponse | null => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return null;
    const selectedExplicitly =
      wsKeyParam !== undefined && wsKeyParam !== '' && wsKeyParam !== 'default';
    if (selectedExplicitly && activeWsKey !== rec.item.wsKey) {
      activeWsKey = rec.item.wsKey;
      broadcastEvent({ type: 'workspaces-updated' });
    }
    const io = makeIo(rec.item.instanceRoot);
    const entries = discoverSpecs('llmanspec/specs', io);
    const stateDoc = loadOrCreateActiveStateDoc(rec.item.instanceRoot, entries, rec.demoMode);
    const { specs, edges, staleFiles } = buildSpecIndex(rec.item.instanceRoot, entries, stateDoc);
    let mermaid = 'flowchart TD\n';
    try {
      mermaid = graphMermaid(io, rec.item.instanceRoot).join('\n');
    } catch {}
    const peerWorktrees = discoverPeerWorktrees(rec.item);
    for (const peer of peerWorktrees) {
      if (!workspaces.has(peer.wsKey)) {
        workspaces.set(peer.wsKey, { item: peer, repoRoot: rec.repoRoot, demoMode: rec.demoMode });
      }
    }
    const theoremView = loadStudioTheorems(rec.item.instanceRoot);
    return {
      workspace: { ...rec.item, specCount: specs.length },
      demoMode: rec.demoMode,
      ...(token !== null ? { token } : {}),
      activeStateId: stateDoc.id,
      stateDoc,
      specs,
      edges,
      staleFiles,
      peerWorktrees,
      graphMermaid: mermaid,
      theorems: theoremView.theorems,
      theoremProtectionSummary: theoremView.summary,
      changeScope: computeWorkspaceChangeScope(rec.item.instanceRoot),
    };
  };

  app.get('/api/bootstrap', (c) => {
    const data = handleBootstrap(c.req.query('wsKey'));
    if (!data) return c.json({ error: 'workspace not found' }, 404);
    return c.json(data);
  });

  app.get('/api/p/:wsKey/bootstrap', (c) => {
    const data = handleBootstrap(c.req.param('wsKey'));
    if (!data) return c.json({ error: 'workspace not found' }, 404);
    return c.json(data);
  });

  const handleSpecDetail = (capId: string, wsKeyParam?: string): SpecDetailResponse | null => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return null;
    const entries = discoverSpecs('llmanspec/specs', makeIo(rec.item.instanceRoot));
    const entry = entries.find((e) => specIdOf(e) === capId);
    if (!entry) return null;
    const extracted = extractStudioMachines([entry]).map((m) => m.machine.machineKey);
    return buildSpecDetail(rec.item.instanceRoot, entry, extracted);
  };

  app.get('/api/specs/:capId', (c) => {
    const detail = handleSpecDetail(c.req.param('capId'), c.req.query('wsKey'));
    if (!detail) return c.json({ error: 'spec not found' }, 404);
    return c.json(detail);
  });

  app.get('/api/p/:wsKey/specs/:capId', (c) => {
    const detail = handleSpecDetail(c.req.param('capId'), c.req.param('wsKey'));
    if (!detail) return c.json({ error: 'spec not found' }, 404);
    return c.json(detail);
  });

  const handleGetState = (stateId: string, wsKeyParam?: string) => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };
    try {
      const id = validateStateId(stateId);
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      const doc = fillLeftoverFromDisk(
        rec.item.instanceRoot,
        mergeColdLayouts(rec.item.instanceRoot, readStudioState(stateIo, id)),
      );
      return { status: 200 as const, body: doc };
    } catch (error) {
      return {
        status: 404 as const,
        body: { error: error instanceof Error ? error.message : String(error) },
      };
    }
  };

  app.get('/api/states/:id', (c) => {
    const res = handleGetState(c.req.param('id'), c.req.query('wsKey'));
    return c.json(res.body, res.status);
  });

  app.get('/api/p/:wsKey/states/:id', (c) => {
    const res = handleGetState(c.req.param('id'), c.req.param('wsKey'));
    return c.json(res.body, res.status);
  });

  const handlePutState = async (
    stateId: string,
    wsKeyParam: string | undefined,
    rawBody: unknown,
    ifMatchHeader: string | undefined,
    clientIdHeader: string | undefined,
  ) => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };

    const parsed = putStateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400 as const,
        body: { error: 'invalid StudioStateDoc payload', issues: parsed.error.issues },
      };
    }
    let id: string;
    try {
      id = validateStateId(stateId);
    } catch (error) {
      return {
        status: 400 as const,
        body: { error: error instanceof Error ? error.message : 'invalid state id' },
      };
    }
    if (parsed.data.doc.id !== id) {
      return {
        status: 400 as const,
        body: { error: `state id mismatch: url=${id} body=${parsed.data.doc.id}` },
      };
    }

    const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
    let currentRevision = 0;
    let existingDoc: StudioStateDoc | null = null;
    try {
      existingDoc = readStudioState(stateIo, id);
      currentRevision = existingDoc.revision ?? 0;
    } catch {
      existingDoc = null;
    }

    let headerRev: number | undefined;
    if (ifMatchHeader !== undefined) {
      const cleaned = ifMatchHeader.replaceAll('"', '').trim();
      if (!/^\d+$/u.test(cleaned)) {
        return {
          status: 400 as const,
          body: { error: `malformed If-Match revision header: ${ifMatchHeader}` },
        };
      }
      headerRev = Number(cleaned);
    }
    const expectedRev = parsed.data.expectedRevision ?? headerRev;

    if (existingDoc !== null && expectedRev !== undefined && expectedRev !== currentRevision) {
      return {
        status: 409 as const,
        body: {
          error: 'revision conflict: state document was updated by another tab or Agent',
          userMessage: '另一扇窗口刚保存了这份草稿',
          conflictKind: 'revision',
          currentRevision,
          latestDoc: existingDoc,
        },
      };
    }

    const nextRevision = currentRevision + 1;
    const now = new Date().toISOString();
    const nextDoc: StudioStateDoc = {
      ...parsed.data.doc,
      revision: nextRevision,
      updatedAt: now,
    };
    lastSelfStateWriteAt = Date.now();
    writeStudioState(stateIo, pruneStateDocBeforeWrite(nextDoc));
    broadcastEvent({
      type: 'state-updated',
      wsKey: rec.item.wsKey,
      stateId: id,
      revision: nextRevision,
      originClientId: clientIdHeader ?? null,
    });
    return {
      status: 200 as const,
      body: { ok: true as const, revision: nextRevision, updatedAt: now },
    };
  };

  app.put('/api/states/:id', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = await handlePutState(
      c.req.param('id'),
      c.req.query('wsKey'),
      raw,
      c.req.header('if-match'),
      c.req.header('x-studio-client-id'),
    );
    return c.json(res.body, res.status);
  });

  app.put('/api/p/:wsKey/states/:id', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = await handlePutState(
      c.req.param('id'),
      c.req.param('wsKey'),
      raw,
      c.req.header('if-match'),
      c.req.header('x-studio-client-id'),
    );
    return c.json(res.body, res.status);
  });

  app.get('/api/layouts/:machineKey', (c) => {
    const rec = resolveWs(c.req.query('wsKey'));
    if (!rec) return c.json({ error: 'workspace not found' }, 404);
    let key: string;
    try {
      key = decodeURIComponent(c.req.param('machineKey'));
    } catch {
      return c.json({ error: 'invalid machineKey encoding' }, 400);
    }
    const safeName = sha256Hex(key).slice(0, 16);
    const target = join(
      rec.item.instanceRoot,
      '.llman-sdd',
      'studio',
      'layouts',
      `${safeName}.json`,
    );
    if (!existsSync(target)) {
      return c.json({ machineKey: key, positions: {}, edgeBends: {} });
    }
    try {
      return c.json(JSON.parse(readFileSync(target, 'utf8')));
    } catch {
      return c.json({ machineKey: key, positions: {}, edgeBends: {} });
    }
  });

  app.put('/api/layouts/:machineKey', async (c) => {
    const rec = resolveWs(c.req.query('wsKey'));
    if (!rec) return c.json({ error: 'workspace not found' }, 404);
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const parsed = putLayoutRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'invalid layout payload', issues: parsed.error.issues }, 400);
    }
    let key: string;
    try {
      key = decodeURIComponent(c.req.param('machineKey'));
    } catch {
      return c.json({ error: 'invalid machineKey encoding' }, 400);
    }
    ensureLocalStateGitignore(rec.item.instanceRoot);
    const dir = join(rec.item.instanceRoot, '.llman-sdd', 'studio', 'layouts');
    mkdirSync(dir, { recursive: true });
    const safeName = sha256Hex(key).slice(0, 16);
    const target = join(dir, `${safeName}.json`);
    atomicWriteSeq += 1;
    const tmp = join(dir, `.${safeName}.tmp.${String(process.pid)}.${String(atomicWriteSeq)}`);
    writeFileSync(
      tmp,
      `${JSON.stringify({ machineKey: key, ...parsed.data, updatedAt: new Date().toISOString() }, null, 2)}\n`,
      'utf8',
    );
    renameSync(tmp, target);
    return c.json({ ok: true, machineKey: key });
  });

  const handleGetViews = (wsKeyParam?: string) => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };
    const viewsIo = makeNodeStudioStateIo(rec.item.instanceRoot);
    try {
      const viewsDoc = readStudioViews(viewsIo);
      return { status: 200 as const, body: { ok: true as const, viewsDoc } };
    } catch (error) {
      return {
        status: 400 as const,
        body: { error: error instanceof Error ? error.message : String(error) },
      };
    }
  };

  app.get('/api/views', (c) => {
    const res = handleGetViews(c.req.query('wsKey'));
    return c.json(res.body, res.status);
  });

  app.get('/api/p/:wsKey/views', (c) => {
    const res = handleGetViews(c.req.param('wsKey'));
    return c.json(res.body, res.status);
  });

  const handlePutViews = (
    wsKeyParam: string | undefined,
    rawBody: unknown,
    clientIdHeader: string | undefined,
  ) => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };
    const parsed = putViewsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400 as const,
        body: { error: 'invalid StudioViewsDoc payload', issues: parsed.error.issues },
      };
    }
    const viewsIo = makeNodeStudioStateIo(rec.item.instanceRoot);
    const nextDoc = {
      ...parsed.data.viewsDoc,
      updatedAt: new Date().toISOString(),
    };
    writeStudioViews(viewsIo, nextDoc);
    broadcastEvent({
      type: 'views-updated',
      wsKey: rec.item.wsKey,
      originClientId: clientIdHeader ?? null,
    });
    return { status: 200 as const, body: { ok: true as const, viewsDoc: nextDoc } };
  };

  app.put('/api/views', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = handlePutViews(c.req.query('wsKey'), raw, c.req.header('x-studio-client-id'));
    return c.json(res.body, res.status);
  });

  app.put('/api/p/:wsKey/views', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = handlePutViews(c.req.param('wsKey'), raw, c.req.header('x-studio-client-id'));
    return c.json(res.body, res.status);
  });

  app.post('/api/states/:id/revisions/:revId/:action', (c) => {
    const rec = resolveWs(c.req.query('wsKey'));
    if (!rec) return c.json({ error: 'workspace not found' }, 404);
    const action = c.req.param('action');
    if (action !== 'accept' && action !== 'reject') {
      return c.json({ error: `unsupported revision action: ${action}` }, 400);
    }
    try {
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      const doc = readStudioState(stateIo, c.req.param('id'));
      const now = new Date().toISOString();
      const updated =
        action === 'accept'
          ? acceptRevisionProposal(doc, c.req.param('revId'), now)
          : rejectRevisionProposal(doc, c.req.param('revId'), now);
      const nextRevision = (doc.revision ?? 0) + 1;
      const nextDoc: StudioStateDoc = { ...updated, revision: nextRevision };
      const prunedDoc = pruneStateDocBeforeWrite(nextDoc);
      lastSelfStateWriteAt = Date.now();
      writeStudioState(stateIo, prunedDoc);
      broadcastEvent({
        type: 'state-updated',
        wsKey: rec.item.wsKey,
        stateId: prunedDoc.id,
        revision: nextRevision,
        originClientId: c.req.header('x-studio-client-id') ?? null,
      });
      return c.json({ ok: true, doc: prunedDoc });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });

  app.post('/api/states/:id/preview-diff', (c) => {
    const rec = resolveWs(c.req.query('wsKey'));
    if (!rec) return c.json({ error: 'workspace not found' }, 404);
    try {
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      const doc = readStudioState(stateIo, c.req.param('id'));
      const io = makeIo(rec.item.instanceRoot);
      const plan = planStudioApply(doc, usedReqIds(io, SPECS_DIR));
      const diffs = Object.entries(doc.machines).map(([machineKey, originalDraft]) => {
        const draft = plan.doc.machines[plan.keyMap[machineKey] ?? machineKey] ?? originalDraft;
        const beforeText = io.exists(draft.sourceFile) ? io.readText(draft.sourceFile) : null;
        const expectedHash = doc.baseHashes?.[draft.sourceFile];
        const stale =
          expectedHash !== undefined &&
          beforeText !== null &&
          sha256Hex(beforeText) !== expectedHash;
        const afterText = renderUpdatedFeatureSource(beforeText, draft, {
          existingReqIds: plan.usedReqIds,
        });
        const unifiedDiff = previewFeatureUnifiedDiff(draft.sourceFile, beforeText, afterText);
        const semanticDiff = formatSemanticDiff(computeMachineDiff(draft), draft);
        return { machineKey, sourceFile: draft.sourceFile, unifiedDiff, semanticDiff, stale };
      });
      return c.json({ diffs });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });

  const handleSyncPreview = (stateId: string, wsKey: string | undefined) => {
    const rec = resolveWs(wsKey);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };
    try {
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      const doc = readStudioState(stateIo, validateStateId(stateId));
      const preview = collectDiskSyncPreview(rec.item.instanceRoot, doc);
      const body = syncPreviewResponseSchema.parse({
        stale: preview.stale,
        staleFiles: preview.staleFiles,
        items: preview.items,
        snapshotTaken: false,
      });
      return { status: 200 as const, body };
    } catch (error) {
      return {
        status: 400 as const,
        body: { error: error instanceof Error ? error.message : String(error) },
      };
    }
  };

  app.post('/api/states/:id/sync-preview', (c) => {
    const res = handleSyncPreview(c.req.param('id'), c.req.query('wsKey'));
    return c.json(res.body, res.status);
  });

  app.post('/api/p/:wsKey/states/:id/sync-preview', (c) => {
    const res = handleSyncPreview(c.req.param('id'), c.req.param('wsKey'));
    return c.json(res.body, res.status);
  });

  const handleSyncApply = async (
    stateId: string,
    wsKey: string | undefined,
    raw: unknown,
    clientIdHeader: string | undefined,
  ) => {
    const rec = resolveWs(wsKey);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };
    const parsed = syncApplyRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        status: 400 as const,
        body: { error: 'invalid sync-apply payload', issues: parsed.error.issues },
      };
    }
    try {
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      let doc = fillLeftoverFromDisk(
        rec.item.instanceRoot,
        mergeColdLayouts(rec.item.instanceRoot, readStudioState(stateIo, validateStateId(stateId))),
      );
      const preview = collectDiskSyncPreview(rec.item.instanceRoot, doc);
      const now = new Date().toISOString();
      const blocked: Array<{ itemId: string; reason: string }> = [];
      const machineKeys = new Set(
        preview.items.map((item) => item.machineKey).filter((k): k is string => k !== undefined),
      );
      for (const mk of machineKeys) {
        doc = snapshotBeforeSync(doc, mk, now);
      }
      for (const mk of machineKeys) {
        const draft = doc.machines[mk];
        if (!draft) continue;
        const machineItems = preview.items.filter((item) => item.machineKey === mk);
        const result = applySyncPicks(draft, machineItems, parsed.data.picks, now);
        blocked.push(...result.blocked);
        doc = {
          ...doc,
          machines: { ...doc.machines, [mk]: result.draft },
        };
        doc = closeSyncSnapshot(doc, mk);
      }
      const nextDocDrafts = { ...doc.docDrafts };
      let docDraftsChanged = false;
      for (const [capId, docDraft] of Object.entries(doc.docDrafts ?? {})) {
        const docItems = preview.items.filter(
          (item) => item.kind === 'doc-rule' && item.sourceFile === docDraft.sourceFile,
        );
        if (docItems.length === 0) continue;
        const result = applyDocSyncPicks(docDraft, docItems, parsed.data.picks);
        blocked.push(...result.blocked);
        nextDocDrafts[capId] = result.docDraft;
        docDraftsChanged = true;
      }
      const appliedDoc = {
        ...doc,
        ...(docDraftsChanged ? { docDrafts: nextDocDrafts } : {}),
      };
      const takingFile =
        preview.items.length === 0 ||
        preview.items.every((item) => parsed.data.picks[item.id] === 'theirs');
      const nextHashes = { ...doc.baseHashes };
      for (const file of preview.staleFiles) {
        const diskHash = preview.diskHashes[file];
        if (diskHash === undefined) continue;
        const matches = fileDomainMatchesDisk(rec.item.instanceRoot, appliedDoc, file);
        if (matches || !takingFile) nextHashes[file] = diskHash;
      }
      const nextRevision = (doc.revision ?? 0) + 1;
      const nextDoc = {
        ...doc,
        revision: nextRevision,
        updatedAt: now,
        baseHashes: nextHashes,
        ...(docDraftsChanged ? { docDrafts: nextDocDrafts } : {}),
      };
      const prunedDoc = pruneStateDocBeforeWrite(nextDoc);
      lastSelfStateWriteAt = Date.now();
      writeStudioState(stateIo, prunedDoc);
      broadcastEvent({
        type: 'state-updated',
        wsKey: rec.item.wsKey,
        stateId: prunedDoc.id,
        revision: nextRevision,
        originClientId: clientIdHeader ?? null,
      });
      const body = syncApplyResponseSchema.parse({ ok: true, doc: prunedDoc, blocked });
      return { status: 200 as const, body };
    } catch (error) {
      return {
        status: 400 as const,
        body: { error: error instanceof Error ? error.message : String(error) },
      };
    }
  };

  app.post('/api/states/:id/sync-apply', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = await handleSyncApply(
      c.req.param('id'),
      c.req.query('wsKey'),
      raw,
      c.req.header('x-studio-client-id') ?? undefined,
    );
    return c.json(res.body, res.status);
  });

  app.post('/api/p/:wsKey/states/:id/sync-apply', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = await handleSyncApply(
      c.req.param('id'),
      c.req.param('wsKey'),
      raw,
      c.req.header('x-studio-client-id') ?? undefined,
    );
    return c.json(res.body, res.status);
  });

  app.post('/api/states/:id/export-proposal', async (c) => {
    const rec = resolveWs(c.req.query('wsKey'));
    if (!rec) return c.json({ error: 'workspace not found' }, 404);
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const parsed = exportProposalRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'invalid export proposal payload', issues: parsed.error.issues }, 400);
    }
    try {
      const changeId = validateStateId(parsed.data.changeId);
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      const doc = readStudioState(stateIo, c.req.param('id'));
      const proposalContent = buildProposalDraft({
        title: parsed.data.title,
        why: parsed.data.why,
        drafts: Object.values(doc.machines),
        comments: doc.comments.filter((cm) => cm.status === 'open'),
        dependsOn: parsed.data.dependsOn ?? [],
      });
      const relPath = `llmanspec/changes/${changeId}/proposal.md`;
      const absPath = join(rec.item.instanceRoot, relPath);
      mkdirSync(join(rec.item.instanceRoot, 'llmanspec', 'changes', changeId), { recursive: true });
      writeFileSync(absPath, proposalContent, 'utf8');
      return c.json({ ok: true, changeId, proposalPath: relPath }, 201);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  });

  const handleWorkspaceSearch = async (wsKeyParam: string | undefined, rawBody: unknown) => {
    const rec = resolveWs(wsKeyParam);
    if (!rec) return { status: 404 as const, body: { error: 'workspace not found' } };
    const parsed = studioSearchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400 as const,
        body: { error: 'invalid search payload', issues: parsed.error.issues },
      };
    }
    const { query, topK = 20 } = parsed.data;
    const entries = discoverSpecs('llmanspec/specs', makeIo(rec.item.instanceRoot));
    const parsedSpecs = entries.map((entry) => ({ capId: specIdOf(entry), doc: entry.doc }));
    let activeStateDoc = null;
    try {
      const stateIo = makeNodeStudioStateIo(rec.item.instanceRoot);
      const summaries = listStudioStates(stateIo);
      if (summaries.length > 0) {
        activeStateDoc = readStudioState(stateIo, summaries[0]!.id);
      }
    } catch {
      activeStateDoc = null;
    }
    const theoremView = loadStudioTheorems(rec.item.instanceRoot);
    const docs = buildWorkspaceSearchDocuments(parsedSpecs, activeStateDoc, theoremView.entries);
    const hits = searchWorkspaceBm25(docs, query, topK);
    const response: StudioSearchResponse = {
      provider: 'local-bm25',
      cached: false,
      totalIndexed: docs.length,
      hits,
    };
    return { status: 200 as const, body: response };
  };

  app.post('/api/search', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = await handleWorkspaceSearch(c.req.query('wsKey'), raw);
    return c.json(res.body, res.status);
  });

  app.post('/api/p/:wsKey/search', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const res = await handleWorkspaceSearch(c.req.param('wsKey'), raw);
    return c.json(res.body, res.status);
  });

  app.get('/api/events', (c) => {
    return streamSSE(c, async (stream) => {
      const send = (ev: StudioSseEvent): void => {
        void stream.writeSSE({ event: ev.type, data: JSON.stringify(ev) });
      };
      subscribers.add(send);
      await stream.writeSSE({
        event: 'ping',
        data: JSON.stringify({ type: 'ping', ts: new Date().toISOString() }),
      });
      await new Promise<void>((resolveDone) => {
        const heartbeat = setInterval(() => {
          void stream.writeSSE({
            event: 'ping',
            data: JSON.stringify({ type: 'ping', ts: new Date().toISOString() }),
          });
        }, 25000);
        let closed = false;
        const closeStream = (): void => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          subscribers.delete(send);
          sseClosers.delete(closeStream);
          resolveDone();
        };
        sseClosers.add(closeStream);
        stream.onAbort(closeStream);
      });
    });
  });

  const handleDeepLink = (c: Context, wsKeyParam: string) => {
    const boot = handleBootstrap(wsKeyParam);
    if (!boot) return c.text('workspace not found', 404);
    const format = resolveNegotiatedFormat(c.req.header('accept'), c.req.query('format'));
    const parsed = parseStudioDeepLink(
      new URLSearchParams({
        ...(c.req.query('kind') !== undefined ? { kind: c.req.query('kind')! } : {}),
        ...(c.req.query('target') !== undefined ? { target: c.req.query('target')! } : {}),
        ...(c.req.query('nest') !== undefined ? { nest: c.req.query('nest')! } : {}),
        ...(c.req.query('focus') !== undefined ? { focus: c.req.query('focus')! } : {}),
        ...(c.req.query('tab') !== undefined ? { tab: c.req.query('tab')! } : {}),
      }),
    );
    const targetKind = (
      ['macro', 'machine', 'doc', 'state', 'edge'].includes(parsed.kind) ? parsed.kind : 'macro'
    ) as StudioFocusContext['targetKind'];
    const targetId = parsed.target;
    const baseUrl = formatConnectUrl(host, boundPort);
    const path = `/p/${encodeURIComponent(boot.workspace.wsKey)}`;
    const canonParams = new URLSearchParams();
    canonParams.set('kind', targetKind);
    canonParams.set('target', targetId);
    const nestTok = formatStudioNestToken(parsed.nest);
    if (nestTok !== '') canonParams.set('nest', nestTok);
    if (parsed.focus) canonParams.set('focus', formatStudioFocusToken(parsed.focus));
    const canonicalUrl = `${baseUrl}${path}?${canonParams.toString()}`;
    const focus: StudioFocusContext = {
      wsKey: boot.workspace.wsKey,
      repo: boot.workspace.repo,
      branch: boot.workspace.branch,
      targetKind,
      targetId,
      canonicalUrl,
      summary: `${boot.workspace.repo} (${boot.workspace.branch}) · ${String(boot.specs.length)} specs`,
      ...(parsed.nest.length > 0 ? { nest: parsed.nest } : {}),
      ...(parsed.focus ? { focus: parsed.focus } : {}),
    };

    if (format === 'json') {
      return c.json(
        studioDeepLinkJsonSchema.parse({
          focus,
          workspace: boot.workspace,
          specs: boot.specs,
          edges: boot.edges,
        }),
      );
    }
    if (format === 'markdown') {
      const openComments = boot.stateDoc.comments.filter((cm) => cm.status === 'open').length;
      return c.text(
        renderNegotiatedMarkdown({
          workspace: boot.workspace,
          focus,
          specs: boot.specs,
          openCommentCount: openComments,
          baseUrl,
        }),
        200,
        { 'content-type': 'text/markdown; charset=utf-8' },
      );
    }
    return c.html(renderSpaHtmlWithFocus(focus, options.studioDistDir));
  };

  app.get('/p/:wsKey', (c) => handleDeepLink(c, c.req.param('wsKey')));
  app.get('/p/:wsKey/*', (c) => handleDeepLink(c, c.req.param('wsKey')));

  app.get('*', (c) => {
    const reqPath = c.req.path;
    if (reqPath.startsWith('/api/')) {
      return c.json({ error: `not found: ${reqPath}` }, 404);
    }
    const asset = loadStudioAsset(reqPath, options.studioDistDir);
    if (asset && reqPath !== '/' && reqPath !== '/index.html') {
      return new Response(new Uint8Array(asset.bytes), {
        status: 200,
        headers: { 'content-type': asset.contentType },
      });
    }
    const focus: StudioFocusContext = {
      wsKey: null,
      repo: 'llman-sdd',
      branch: '',
      targetKind: 'home',
      targetId: 'home',
      canonicalUrl: `${formatConnectUrl(host, boundPort)}/`,
      summary: 'Studio 全局工作区首页',
    };
    return c.html(renderSpaHtmlWithFocus(focus, options.studioDistDir));
  });

  return {
    app,
    host,
    token,
    activeWsKey,
    registerWorkspace,
    broadcastEvent,
    setBoundPort: (p: number) => {
      boundPort = p;
    },
    cleanup: () => {
      for (const timer of watchTimers.values()) clearTimeout(timer);
      watchTimers.clear();
      for (const w of watchers) {
        try {
          w.close();
        } catch {}
      }
      for (const closeStream of sseClosers) closeStream();
      sseClosers.clear();
      subscribers.clear();
    },
  };
}

export async function startStudioHub(options: StudioHubOptions): Promise<RunningStudioHub> {
  const hubFilePath = options.hubFilePath ?? defaultHubFilePath();
  const version = options.version ?? '0.12.0';
  const persistRecentWorkspaces =
    options.persistRecentWorkspaces ??
    (options.recentWorkspacesFilePath !== undefined || options.writeHubFile !== false);
  const created = createStudioHubApp({
    ...options,
    persistRecentWorkspaces,
    recentWorkspacesFilePath: options.recentWorkspacesFilePath ?? defaultRecentWorkspacesFilePath(),
  });
  const listenPort = options.port ?? 4710;
  let boundPort = listenPort;
  let serverRef: ServerType;
  await new Promise<void>((resolveListen, rejectListen) => {
    serverRef = serve(
      {
        fetch: created.app.fetch,
        hostname: created.host,
        port: listenPort,
      },
      (info: AddressInfo) => {
        boundPort = info.port;
        created.setBoundPort(boundPort);
        resolveListen();
      },
    );
    serverRef.once('error', rejectListen);
  });

  const url = formatConnectUrl(created.host, boundPort);
  if (options.writeHubFile !== false) {
    writeHubInfoFile(hubFilePath, {
      pid: process.pid,
      port: boundPort,
      host: created.host,
      ...(created.token !== null ? { token: created.token } : {}),
      version,
      startedAt: new Date().toISOString(),
    });
  }

  return {
    app: created.app,
    host: created.host,
    port: boundPort,
    url,
    token: created.token,
    activeWsKey: created.activeWsKey,
    registerWorkspace: created.registerWorkspace,
    broadcastEvent: created.broadcastEvent,
    close: async () => {
      created.cleanup();
      if (options.writeHubFile !== false) {
        removeHubInfoFile(hubFilePath);
      }
      await new Promise<void>((resolveClose) => {
        const closable = serverRef as ServerType & { closeAllConnections?: () => void };
        serverRef.close(() => resolveClose());
        closable.closeAllConnections?.();
      });
    },
  };
}
