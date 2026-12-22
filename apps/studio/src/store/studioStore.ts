/**
 * Studio Web Zustand store (hot semantic state vs cold layout state) with:
 * - Semantic state autosave ~400ms; layout PUT is idle-debounced (~3s) and never runs while a node is being dragged
 * - Synchronous `flushPendingSaves()` barrier before workspace switches / pagehide
 * - `pagehide` keepalive flush + localStorage crash-recovery snapshot per wsKey
 * - 409 optimistic revision reconciliation
 * - Multi-branch Worldline + 1:1 live canvas overlay compare
 * - 3-layer Box-in-Box nestStack + symmetric bidirectional navHistory
 * - 5-kind unified near-cursor CommentPopover
 * - Settings SSOT (2 skins, 3 edges, 2 UI toggles)
 */
import {
  addStudioComment,
  cloneMachineIR,
  computeMachineDiff,
  defaultStudioViewsDoc,
  deleteStudioComment,
  editStudioComment,
  EMPTY_CHANGE_SCOPE,
  formatSemanticDiff,
  nextPrefixedUid,
  pruneStudioTimelines,
  recordWorldlineCommit,
  snapshotBeforeSync,
  redoTimeline,
  reopenStudioComment,
  resolveStudioComment,
  switchWorldlineHead,
  undoTimeline,
  validateMachineGraph,
  type BootstrapResponse,
  type EdgeBendOffset,
  type MachineDiagnostic,
  type NodePosition,
  type SemanticAnchor,
  type SpecDetailResponse,
  type SpecIndexEdge,
  type SpecIndexItem,
  type StudioChangeScope,
  type StudioMachineIR,
  type StudioProjectSummary,
  type StudioScopeViewMode,
  type StudioSearchHit,
  type StudioStateDoc,
  type StudioTabView,
  type StudioTheoremDto,
  type TheoremProtectionSummary,
  setStudioCommentWatchTag,
  type StudioSseEvent,
  type StudioViewsDoc,
  type SyncItem,
  type SyncPick,
  type WorkspaceItem,
} from '@llman-sdd/core/studio';
import { create } from 'zustand';

import { studioApi, STUDIO_CLIENT_ID, StudioConflictError } from '../api/client.ts';
import { defaultHostFocusUid } from '../nest/parentContext.ts';
import { buildSubtreeDiffText, getSubtreeMachineIds } from '../nest/subtree.ts';
import {
  computeAutoExpandedSpecIds,
  computeDefaultChangeScopeMode,
  type RelatedSpecsMode,
} from '../routing/changeScopeView.ts';
import type { MacroDomainLayout, MacroMaxCols } from '../routing/domainGroups.ts';
import {
  computeMachineLayout,
  type MachineLayoutDirection,
  type MachineMaxPerLine,
} from '../routing/machineLayout.ts';
import {
  ALL_LEGEND_KINDS,
  soloLegendKindFilter,
  toggleLegendKindFilter,
  type ArtifactKind,
} from '../routing/multiGraph.ts';
import type { EdgePreset } from '../routing/obstacleRouter.ts';
import { primaryMachineKey, specOpensOnGraphCanvas } from '../routing/specOpen.ts';
import {
  createMachineSimulationSession,
  type CompiledSimulationSession,
  type SimulationStepRecord,
} from '../simulate/xstateCompiler.ts';
import { foldActivityItems, type ActivityItem } from '../sync/activity.ts';
import { SYNC_COPY } from '../sync/copy.ts';
import {
  alreadyResolvedStaleGeneration,
  staleGenerationKey,
  staleHashPolicy,
} from '../sync/stalePolicy.ts';

let propertyDraftFlusher: (() => void) | null = null;

function pruneLoadedStateDoc(doc: StudioStateDoc): StudioStateDoc {
  return pruneStudioTimelines(
    doc,
    new Date().toISOString(),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    30,
  );
}

export type StudioSkin = 'linear' | 'washi';
export type MacroEdgeMode = 'hover' | 'always' | 'hidden';
export interface MachineLayoutPref {
  direction: MachineLayoutDirection;
  maxNodesPerLine: MachineMaxPerLine;
}
export type StudioViewKind = 'macro' | 'machine' | 'doc' | 'forest' | 'new-tab';
export type StudioMode = 'explore' | 'simulate';

export interface OpenTab {
  id: string;
  kind: StudioViewKind;
  title: string;
  targetId: string;
  pinned?: boolean;
}

export interface NestStep {
  machineKey: string;
  label: string;
}

export type CanvasFocus =
  | { kind: 'state'; id: string }
  | { kind: 'edge'; id: string }
  | { kind: 'macro-edge'; id: string }
  | { kind: 'forest'; id: string };

export interface CommentPopoverState {
  anchor: SemanticAnchor;
  title: string;
  x: number;
  y: number;
}

export interface PromptModalState {
  title: string;
  subtitle: string;
  body: string;
  fullscreen: boolean;
}

export interface StickyNoteItem {
  id: string;
  text: string;
  x: number;
  y: number;
}

export interface ShareTargetState {
  kind: 'macro' | 'machine' | 'doc' | 'state' | 'edge';
  targetId: string;
  title: string;
}

export interface SearchProviderItem {
  id: string;
  kind: 'spec' | 'state' | 'command';
  title: string;
  subtitle: string;
  onSelect: () => void;
}

export interface SearchProvider {
  id: string;
  search: (query: string) => SearchProviderItem[];
}

const emptyProtectionSummary: TheoremProtectionSummary = {
  stateCode: 'S0_ABSENT',
  total: 0,
  strongLocked: 0,
  weakLocked: 0,
  unlocked: 0,
};

export interface StudioStoreState {
  loading: boolean;
  error: string | null;
  saveStatus: 'idle' | 'saving' | 'saved' | 'conflict' | 'error';
  toastMsg: string | null;

  homeMode: boolean;
  workspaces: WorkspaceItem[];
  projects: StudioProjectSummary[];
  projectTargetsById: Record<string, WorkspaceItem[]>;
  projectTargetsLoadingId: string | null;
  activeWorkspace: WorkspaceItem | null;
  peerWorktrees: WorkspaceItem[];
  demoMode: boolean;

  stateDoc: StudioStateDoc | null;
  specs: SpecIndexItem[];
  edges: SpecIndexEdge[];
  staleFiles: string[];
  syncItems: SyncItem[];
  syncPicks: Record<string, SyncPick>;
  syncPanelOpen: boolean;
  syncFocusItemId: string | null;
  activityItems: ActivityItem[];
  activityOpen: boolean;
  activityEvents: StudioSseEvent[];
  promptIncludeIds: string[];
  theorems: StudioTheoremDto[];
  theoremProtectionSummary: TheoremProtectionSummary;
  theoremsOpen: boolean;
  changeScope: StudioChangeScope;
  changeScopeMode: StudioScopeViewMode;
  changeScopeRelatedMode: RelatedSpecsMode;
  branchComparing: boolean;
  specDetails: Record<string, SpecDetailResponse>;
  graphMermaid: string;

  tabs: OpenTab[];
  activeTabId: string;
  navHistory: Array<{ tabId: string; nestStack: NestStep[] }>;
  navIdx: number;
  nestStack: NestStep[];

  mode: StudioMode;
  simSession: CompiledSimulationSession | null;
  simActiveUid: string | null;
  simTrace: SimulationStepRecord[];
  simGuards: Record<string, boolean>;

  worldlineOpen: boolean;
  worldlineComparing: boolean;
  worldlineCompareAId: string | null;

  showTips: boolean;
  tipIdx: number;
  settingsOpen: boolean;
  linterOpen: boolean;
  revisionDrawerOpen: boolean;
  dagPanelOpen: boolean;
  dagFullscreen: boolean;
  cmdkOpen: boolean;
  panelFindOpen: boolean;
  panelFindQuery: string;
  panelFindMatchIds: string[];
  panelFindActiveId: string | null;
  panelFindEdgeMatchIds: string[];
  panelFindActiveEdgeId: string | null;
  shortcutsOpen: boolean;
  tourStep: number | null;
  saveModalOpen: boolean;
  sharePopoverOpen: boolean;
  shareTarget: ShareTargetState | null;
  commentPopover: CommentPopoverState | null;
  promptModal: PromptModalState | null;
  focusStateUid: string | null;
  canvasFocus: CanvasFocus | null;
  peekSubNodeIds: Set<string>;

  collapsedGroups: Set<string>;
  ungroupedDomains: Set<string>;
  expandedSpecIds: Set<string>;
  stickyNotes: StickyNoteItem[];
  viewsDoc: StudioViewsDoc;
  dirtyViews: boolean;
  localTagsByCap: Record<string, string[]>;
  macroDraftNotes: string[];
  focusAdjacencyCapId: string | null;

  zoomPercent: number;
  zoomTrigger: { action: 'in' | 'out' | 'fit'; seq: number } | null;
  viewports: Record<string, { x: number; y: number; zoom: number }>;

  skin: StudioSkin;
  edgePreset: EdgePreset;
  macroMaxCols: MacroMaxCols;
  macroDomainLayout: MacroDomainLayout;
  macroEdgeMode: MacroEdgeMode;
  machineLayoutPrefs: Record<string, MachineLayoutPref>;
  showMinimap: boolean;
  showLegend: boolean;
  legendKindFilter: Set<ArtifactKind>;

  dirtyState: boolean;
  /** Canvas writes since this page load. Not persisted. r185. */
  pageCanvasEdited: boolean;
  stateEditSeq: number;
  syncedRevision: number;
  dirtyLayoutKeys: Set<string>;
  /** Main-view card positions for this browser session only — never putLayout / leftover. */
  macroSessionPositions: Record<string, NodePosition>;
  /** Machine/flow node positions not yet merged into leftover `stateDoc.layouts`. */
  layoutSessionPositions: Record<string, Record<string, NodePosition>>;
  /** Machine/flow (and session) edge bends not yet merged into leftover `stateDoc.edgeBends`. */
  layoutSessionBends: Record<string, Record<string, EdgeBendOffset>>;
  customSearchProviders: SearchProvider[];

  init: (wsKey?: string) => Promise<void>;
  initHome: () => Promise<void>;
  refreshWorkspacesOnly: () => Promise<void>;
  loadProjectTargets: (projectId: string) => Promise<WorkspaceItem[]>;
  openWorkspaceTarget: (target: WorkspaceItem) => Promise<void>;
  registerAndSwitchWorkspace: (directory: string) => Promise<{ ok: boolean; error?: string }>;
  removeRecentProject: (projectId: string) => Promise<void>;
  openGlobalHome: () => Promise<void>;
  applyBrowserLocation: (wsKey?: string) => Promise<boolean>;
  refreshInPlace: (wsKey?: string) => Promise<void>;
  switchWorkspace: (wsKey: string) => Promise<boolean>;
  flushPendingSaves: (opts?: {
    keepalive?: boolean;
    includeState?: boolean;
    includeLayouts?: boolean;
    includeViews?: boolean;
  }) => Promise<boolean>;
  openSpecTab: (spec: SpecIndexItem) => Promise<void>;
  openSpecDocTab: (spec: SpecIndexItem) => Promise<void>;
  openMachineTab: (machineKey: string, title?: string) => void;
  switchActiveTabToMachine: (machineKey: string, title?: string) => void;
  switchActiveTabToDoc: (spec: SpecIndexItem) => Promise<void>;
  toggleExpandSpec: (specId: string) => void;
  expandSpecsByIds: (ids: string[]) => void;
  collapseAllSpecs: () => void;
  openNewTabPage: () => void;
  createForestTab: (
    title: string,
    includedCapabilities: string[],
    tagFilter?: string | null,
  ) => string;
  updateActiveForestView: (patch: Partial<StudioTabView>) => void;
  addManualGroup: (title: string, capabilities: string[]) => void;
  addManualLink: (fromCap: string, toCap: string, label?: string) => void;
  removeManualLink: (linkId: string) => void;
  addLocalTagToCapabilities: (capIds: string[], tag: string) => void;
  recordMacroDraftNote: (note: string) => void;
  setFocusAdjacencyCapId: (capId: string | null) => void;
  getActiveForestView: () => StudioTabView;
  activateTab: (tabId: string) => void;
  closeTab: (tabId: string, force?: boolean) => void;
  togglePinTab: (tabId: string) => void;
  closeOtherUnpinnedTabs: (keepTabId: string) => void;
  restoreDefaultTabs: () => void;
  reorderTab: (srcId: string, targetId: string, insertBefore: boolean) => void;
  setViewportForView: (viewKey: string, vp: { x: number; y: number; zoom: number }) => void;
  clearViewportForView: (viewKey: string) => void;
  navBack: () => void;
  navForward: () => void;
  diveSubMachine: (machineKey: string, label: string) => void;
  jumpNestLevel: (idx: number, focusStateUid?: string | null) => void;
  setCanvasFocus: (focus: CanvasFocus | null) => void;
  toggleSubPeek: (machineKey: string, stateUid: string) => void;
  applyDeepLink: (input: {
    kind: string;
    target: string;
    nest: string[];
    focus: CanvasFocus | null;
  }) => void;

  mutateMachine: (
    machineKey: string,
    label: string,
    mutator: (draft: StudioMachineIR) => void,
    actor?: 'human' | 'agent',
    options?: { annotation?: boolean },
  ) => void;
  registerPropertyDraftFlusher: (flusher: (() => void) | null) => void;
  flushPropertyDraft: () => void;
  updateNodePosition: (
    machineKey: string,
    nodeUid: string,
    pos: NodePosition,
    persist?: boolean,
  ) => void;
  patchMacroSessionPositions: (patch: Record<string, NodePosition>) => void;
  patchLayoutSessionPositions: (machineKey: string, patch: Record<string, NodePosition>) => void;
  updateEdgeBend: (machineKey: string, edgeUid: string, bend: EdgeBendOffset) => void;
  resetEdgeBend: (machineKey: string, edgeUid: string) => void;
  resetLayoutForScope: (scopeKey: string) => void;
  switchWorldlineTo: (machineKey: string, idx: number) => void;
  toggleWorldlineCompare: (entryId: string) => void;
  clearWorldlineCompare: () => void;
  setWorldlineOpen: (open: boolean) => void;
  setTheoremsOpen: (open: boolean) => void;
  undoActiveMachine: () => void;
  redoActiveMachine: () => void;
  decideRevision: (revId: string, action: 'accept' | 'reject') => Promise<void>;

  connectStates: (
    machineKey: string,
    fromUid: string,
    toUid: string,
    event?: string,
    condition?: string,
  ) => void;
  spawnStateAt: (
    machineKey: string,
    name: string,
    pos: NodePosition,
    opts?: {
      initial?: boolean;
      nodeKind?: string;
      connectFromUid?: string;
      event?: string;
      condition?: string;
    },
  ) => string | null;
  insertStateOnEdge: (machineKey: string, edgeUid: string, pos: NodePosition) => void;
  reverseEdge: (machineKey: string, edgeUid: string) => void;
  setInitialState: (machineKey: string, stateUid: string) => void;
  renameState: (machineKey: string, stateUid: string, nextName: string) => void;
  editEdge: (machineKey: string, edgeUid: string, event: string, condition?: string) => void;
  updateStateMeta: (
    machineKey: string,
    stateUid: string,
    patch: {
      nodeKind?: string;
      nestKey?: string;
      summary?: string;
      done?: string;
      actor?: string;
    },
    options?: { annotation?: boolean },
  ) => void;
  updateEdgeMeta: (
    machineKey: string,
    edgeUid: string,
    patch: {
      event?: string;
      condition?: string;
      action?: string;
      actor?: string;
      edgeKind?: string;
      meta?: string;
      verify?: string;
    },
    options?: { annotation?: boolean },
  ) => void;
  deleteEdge: (machineKey: string, edgeUid: string) => void;
  deleteState: (machineKey: string, stateUid: string) => void;
  toggleGateway: (machineKey: string, stateUid: string) => void;

  toggleCollapseGroup: (groupId: string) => void;
  ungroupDomain: (groupId: string) => void;
  addStickyNote: (x: number, y: number) => void;
  updateStickyNote: (id: string, text: string) => void;
  deleteStickyNote: (id: string) => void;
  setZoomPercent: (pct: number) => void;
  triggerZoom: (action: 'in' | 'out' | 'fit') => void;
  setLinterOpen: (open: boolean) => void;
  setRevisionDrawerOpen: (open: boolean) => void;
  setFocusStateUid: (uid: string | null) => void;
  openShareModal: (target?: ShareTargetState | null) => void;

  startSimulation: (machineKey: string) => void;
  stopSimulation: () => void;
  triggerSimEvent: (eventName: string) => void;
  toggleSimGuard: (guardName: string) => void;

  openCommentPopover: (anchor: SemanticAnchor, title: string, x: number, y: number) => void;
  closeCommentPopover: () => void;
  addComment: (anchor: SemanticAnchor, body: string, watchTag?: string) => void;
  setCommentWatchTag: (commentId: string, watchTag: string) => void;
  togglePromptInclude: (commentId: string) => void;
  editComment: (commentId: string, body: string) => void;
  resolveComment: (commentId: string) => void;
  reopenComment: (commentId: string) => void;
  deleteComment: (commentId: string) => void;

  updateDocDraft: (capId: string, nextText: string, changeKind: 'wording' | 'semantic') => void;

  openPromptWorkbench: (title: string, subtitle: string, body: string) => void;
  closePromptWorkbench: () => void;
  togglePromptFullscreen: () => void;
  buildNegotiationPrompt: (machineKey?: string, commentIds?: string[]) => string;
  enterFileSync: () => Promise<void>;
  setSyncPick: (itemId: string, pick: SyncPick) => void;
  bulkSyncPick: (pick: SyncPick) => void;
  setSyncPanelOpen: (open: boolean) => void;
  setSyncFocusItemId: (id: string | null) => void;
  confirmSyncApply: () => Promise<void>;
  ingestSseActivity: (ev: StudioSseEvent) => void;
  setActivityOpen: (open: boolean) => void;
  setChangeScopeMode: (mode: StudioScopeViewMode) => void;
  setChangeScopeRelatedMode: (mode: RelatedSpecsMode) => void;
  toggleBranchCompare: () => void;
  setBranchComparing: (on: boolean) => void;

  setSkin: (skin: StudioSkin) => void;
  setEdgePreset: (preset: EdgePreset) => void;
  setMacroMaxCols: (cols: MacroMaxCols) => void;
  setMacroDomainLayout: (layout: MacroDomainLayout) => void;
  setMacroEdgeMode: (mode: MacroEdgeMode) => void;
  setMachineLayoutDirection: (machineKey: string, direction: MachineLayoutDirection) => void;
  setMachineMaxPerLine: (machineKey: string, maxNodesPerLine: MachineMaxPerLine) => void;
  setShowMinimap: (show: boolean) => void;
  setShowLegend: (show: boolean) => void;
  toggleLegendKind: (kind: ArtifactKind) => void;
  soloLegendKind: (kind: ArtifactKind) => void;
  resetLegendKindFilter: () => void;
  setSettingsOpen: (open: boolean) => void;
  setDagPanelOpen: (open: boolean) => void;
  setDagFullscreen: (full: boolean) => void;
  setCmdkOpen: (open: boolean) => void;
  setPanelFindOpen: (open: boolean) => void;
  setPanelFindQuery: (query: string) => void;
  setPanelFindMatches: (
    ids: string[],
    activeId: string | null,
    edgeIds?: string[],
    activeEdgeId?: string | null,
  ) => void;
  openSearchHit: (hit: StudioSearchHit) => void;
  setShortcutsOpen: (open: boolean) => void;
  startTour: () => void;
  stepTour: (delta: number) => void;
  closeTour: () => void;
  setSaveModalOpen: (open: boolean) => void;
  setSharePopoverOpen: (open: boolean) => void;
  setShowTips: (show: boolean) => void;
  stepTip: (delta: number) => void;
  showToast: (msg: string) => void;
  getDiagnosticsForMachine: (machineKey: string) => MachineDiagnostic[];
  getActiveMachineKey: () => string | null;
}

let stateSaveTimer: ReturnType<typeof setTimeout> | null = null;
let layoutSaveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let lastRenderedUrl: string | null = null;
/** True while a canvas node drag is in progress — layout PUT must wait. */
let canvasPointerBusy = false;

const STATE_SAVE_IDLE_MS = 400;
const LAYOUT_SAVE_IDLE_MS = 3000;

function currentDocumentUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.pathname}${window.location.search ?? ''}${window.location.hash ?? ''}`;
}

export function markStudioCanvasPointerBusy(busy: boolean): void {
  canvasPointerBusy = busy;
}

function mergedLayoutPositions(
  leftover: Record<string, NodePosition> | undefined,
  session: Record<string, NodePosition> | undefined,
): Record<string, NodePosition> {
  return { ...leftover, ...session };
}

function mergedLayoutBends(
  leftover: Record<string, EdgeBendOffset> | undefined,
  session: Record<string, EdgeBendOffset> | undefined,
): Record<string, EdgeBendOffset> | undefined {
  const next = { ...leftover, ...session };
  return Object.keys(next).length > 0 ? next : undefined;
}

function recoveryStorageKey(wsKey: string, stateId: string): string {
  return `llman_sdd_studio_recovery:${wsKey}:${stateId}`;
}

function saveRecoverySnapshot(wsKey: string, doc: StudioStateDoc): void {
  try {
    localStorage.setItem(recoveryStorageKey(wsKey, doc.id), JSON.stringify(doc));
  } catch {}
}

function uiSessionStorageKey(wsKey: string): string {
  return `llman_sdd_studio_ui:${wsKey}`;
}

interface PersistedUiSession {
  tabs: OpenTab[];
  activeTabId: string;
  nestStack: NestStep[];
  skin: StudioSkin;
  edgePreset: EdgePreset;
  macroMaxCols: MacroMaxCols;
  macroDomainLayout: MacroDomainLayout;
  macroEdgeMode: MacroEdgeMode;
  machineLayoutPrefs: Record<string, MachineLayoutPref>;
  showMinimap: boolean;
  showLegend: boolean;
  collapsedGroups: string[];
  ungroupedDomains: string[];
  expandedSpecIds: string[];
  viewports: Record<string, { x: number; y: number; zoom: number }>;
}

function loadPersistedUiSession(wsKey: string): PersistedUiSession | null {
  try {
    const raw = localStorage.getItem(uiSessionStorageKey(wsKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedUiSession>;
    if (!parsed || !Array.isArray(parsed.tabs)) return null;
    return {
      tabs: parsed.tabs,
      activeTabId: typeof parsed.activeTabId === 'string' ? parsed.activeTabId : 'main',
      nestStack: Array.isArray(parsed.nestStack) ? parsed.nestStack : [],
      skin: parsed.skin === 'washi' ? 'washi' : 'linear',
      edgePreset:
        parsed.edgePreset === 'smoothstep' || parsed.edgePreset === 'straight'
          ? parsed.edgePreset
          : 'bezier',
      macroMaxCols:
        parsed.macroMaxCols === 3 || parsed.macroMaxCols === 4 || parsed.macroMaxCols === 5
          ? parsed.macroMaxCols
          : 'auto',
      macroDomainLayout: parsed.macroDomainLayout === 'single' ? 'single' : 'masonry',
      macroEdgeMode:
        parsed.macroEdgeMode === 'always' || parsed.macroEdgeMode === 'hidden'
          ? parsed.macroEdgeMode
          : 'hover',
      machineLayoutPrefs:
        parsed.machineLayoutPrefs && typeof parsed.machineLayoutPrefs === 'object'
          ? parsed.machineLayoutPrefs
          : {},
      showMinimap: parsed.showMinimap !== false,
      showLegend: parsed.showLegend !== false,
      collapsedGroups: Array.isArray(parsed.collapsedGroups) ? parsed.collapsedGroups : [],
      ungroupedDomains: Array.isArray(parsed.ungroupedDomains) ? parsed.ungroupedDomains : [],
      expandedSpecIds: Array.isArray(parsed.expandedSpecIds) ? parsed.expandedSpecIds : [],
      viewports: parsed.viewports && typeof parsed.viewports === 'object' ? parsed.viewports : {},
    };
  } catch {
    return null;
  }
}

function savePersistedUiSession(state: StudioStoreState): void {
  const wsKey = state.activeWorkspace?.wsKey;
  if (!wsKey || typeof localStorage === 'undefined') return;
  const payload: PersistedUiSession = {
    tabs: state.tabs,
    activeTabId: state.activeTabId,
    nestStack: state.nestStack,
    skin: state.skin,
    edgePreset: state.edgePreset,
    macroMaxCols: state.macroMaxCols,
    macroDomainLayout: state.macroDomainLayout,
    macroEdgeMode: state.macroEdgeMode,
    machineLayoutPrefs: state.machineLayoutPrefs,
    showMinimap: state.showMinimap,
    showLegend: state.showLegend,
    collapsedGroups: [...state.collapsedGroups],
    ungroupedDomains: [...state.ungroupedDomains],
    expandedSpecIds: [...state.expandedSpecIds],
    viewports: state.viewports,
  };
  try {
    localStorage.setItem(uiSessionStorageKey(wsKey), JSON.stringify(payload));
  } catch {}
  if (typeof window !== 'undefined') {
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    const basePath = `/p/${encodeURIComponent(wsKey)}`;
    const nextUrl =
      !activeTab || activeTab.kind === 'macro'
        ? basePath
        : `${basePath}?kind=${encodeURIComponent(activeTab.kind)}&target=${encodeURIComponent(activeTab.targetId)}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
    lastRenderedUrl = currentDocumentUrl();
  }
}

function foldStudioActivity(
  events: readonly StudioSseEvent[],
  wsKey: string | undefined,
  doc: StudioStateDoc | null | undefined,
): ActivityItem[] {
  if (!wsKey) return [];
  return foldActivityItems({
    events,
    selfClientId: STUDIO_CLIENT_ID,
    activeWsKey: wsKey,
    comments: doc?.comments ?? [],
    revisions: doc?.revisions ?? [],
  });
}

function applyBootstrapToState(
  boot: BootstrapResponse,
  workspaces: WorkspaceItem[],
): Partial<StudioStoreState> {
  const mainTab: OpenTab = {
    id: 'main',
    kind: 'macro',
    title: '主视图',
    targetId: 'main',
    pinned: true,
  };
  const persisted = loadPersistedUiSession(boot.workspace.wsKey);
  const specIds = new Set(boot.specs.map((s) => s.id));
  const stateDoc = pruneLoadedStateDoc(boot.stateDoc);
  const machineIds = new Set(Object.keys(stateDoc.machines));

  let initialTabs: OpenTab[];
  let activeTabId: string;
  let nestStack: NestStep[] = [];

  if (persisted) {
    const validTabs = persisted.tabs.filter(
      (t) =>
        t.id === 'main' ||
        (t.kind === 'doc' && specIds.has(t.targetId)) ||
        (t.kind === 'machine' && machineIds.has(t.targetId)),
    );
    initialTabs = validTabs.some((t) => t.id === 'main') ? validTabs : [mainTab, ...validTabs];
    activeTabId = initialTabs.some((t) => t.id === persisted.activeTabId)
      ? persisted.activeTabId
      : 'main';
    nestStack = persisted.nestStack.filter((st) => machineIds.has(st.machineKey));
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.skin = persisted.skin;
    }
  } else {
    const firstMachineKey = Object.keys(stateDoc.machines)[0];
    initialTabs =
      boot.specs.length === 0 && firstMachineKey
        ? [
            mainTab,
            {
              id: `machine:${firstMachineKey}`,
              kind: 'machine',
              title: stateDoc.machines[firstMachineKey]?.current?.capability ?? firstMachineKey,
              targetId: firstMachineKey,
            },
          ]
        : [mainTab];
    activeTabId = initialTabs[initialTabs.length - 1]!.id;
  }

  return {
    loading: false,
    error: null,
    workspaces,
    activeWorkspace: boot.workspace,
    peerWorktrees: boot.peerWorktrees,
    demoMode: boot.demoMode,
    stateDoc,
    specs: boot.specs,
    edges: boot.edges,
    staleFiles: boot.staleFiles,
    syncItems: [],
    syncPicks: {},
    syncPanelOpen: false,
    syncFocusItemId: null,
    activityEvents: [],
    activityItems: foldStudioActivity([], boot.workspace.wsKey, stateDoc),
    theorems: boot.theorems,
    theoremProtectionSummary: boot.theoremProtectionSummary,
    changeScope: boot.changeScope ?? EMPTY_CHANGE_SCOPE,
    changeScopeMode: computeDefaultChangeScopeMode(boot.changeScope ?? EMPTY_CHANGE_SCOPE),
    changeScopeRelatedMode: 'none',
    branchComparing: false,
    specDetails: {},
    graphMermaid: boot.graphMermaid,
    tabs: initialTabs,
    activeTabId,
    navHistory: [{ tabId: activeTabId, nestStack }],
    navIdx: 0,
    nestStack,
    ...(persisted
      ? {
          skin: persisted.skin,
          edgePreset: persisted.edgePreset,
          macroMaxCols: persisted.macroMaxCols,
          macroDomainLayout: persisted.macroDomainLayout,
          macroEdgeMode: persisted.macroEdgeMode,
          machineLayoutPrefs: persisted.machineLayoutPrefs,
          showMinimap: persisted.showMinimap,
          showLegend: persisted.showLegend,
          collapsedGroups: new Set(persisted.collapsedGroups),
          ungroupedDomains: new Set(persisted.ungroupedDomains),
          expandedSpecIds: new Set([
            ...persisted.expandedSpecIds,
            ...computeAutoExpandedSpecIds(boot.specs, boot.changeScope ?? EMPTY_CHANGE_SCOPE),
          ]),
          viewports: persisted.viewports,
        }
      : {
          collapsedGroups: new Set(),
          ungroupedDomains: new Set(),
          expandedSpecIds: new Set(
            computeAutoExpandedSpecIds(boot.specs, boot.changeScope ?? EMPTY_CHANGE_SCOPE),
          ),
          viewports: {},
        }),
    worldlineComparing: false,
    worldlineCompareAId: null,
    stickyNotes: [],
    linterOpen: false,
    revisionDrawerOpen: false,
    focusStateUid: null,
    canvasFocus: null,
    peekSubNodeIds: new Set(),
    dirtyState: false,
    pageCanvasEdited: false,
    stateEditSeq: 0,
    syncedRevision: stateDoc.revision ?? 0,
    dirtyLayoutKeys: new Set(),
    macroSessionPositions: {},
    layoutSessionPositions: {},
    layoutSessionBends: {},
    saveStatus: 'saved',
  };
}

export const useStudioStore = create<StudioStoreState>((set, get) => {
  let resolvingStale = false;
  let autoResolvedStaleKey: string | null = null;
  const scheduleStateSave = (): void => {
    set((prev) => ({
      dirtyState: true,
      stateEditSeq: prev.stateEditSeq + 1,
      saveStatus: 'saving',
    }));
    const s = get();
    if (s.activeWorkspace && s.stateDoc) {
      saveRecoverySnapshot(s.activeWorkspace.wsKey, s.stateDoc);
    }
    if (stateSaveTimer) clearTimeout(stateSaveTimer);
    stateSaveTimer = setTimeout(() => {
      void get().flushPendingSaves({ includeLayouts: false });
    }, STATE_SAVE_IDLE_MS);
  };

  const armLayoutSaveTimer = (): void => {
    if (layoutSaveTimer) clearTimeout(layoutSaveTimer);
    layoutSaveTimer = setTimeout(() => {
      layoutSaveTimer = null;
      if (canvasPointerBusy) {
        armLayoutSaveTimer();
        return;
      }
      void get().flushPendingSaves({ includeState: false, includeViews: false });
    }, LAYOUT_SAVE_IDLE_MS);
  };

  const scheduleLayoutSave = (machineKey: string): void => {
    if (machineKey === '__macro__') return;
    const cur = get().dirtyLayoutKeys;
    if (!cur.has(machineKey)) {
      const nextKeys = new Set(cur);
      nextKeys.add(machineKey);
      set({ dirtyLayoutKeys: nextKeys });
    }
    armLayoutSaveTimer();
  };

  let viewsSaveTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleViewsSave = (): void => {
    set({ dirtyViews: true });
    if (viewsSaveTimer) clearTimeout(viewsSaveTimer);
    viewsSaveTimer = setTimeout(() => {
      viewsSaveTimer = null;
      void get().flushPendingSaves({ includeLayouts: false, includeState: false });
    }, STATE_SAVE_IDLE_MS);
  };

  const seedProjectTargets = (
    wsRes: Awaited<ReturnType<typeof studioApi.fetchWorkspaces>>,
  ): Record<string, WorkspaceItem[]> => {
    const seededTargets: Record<string, WorkspaceItem[]> = {};
    for (const proj of wsRes.projects) {
      if (proj.targets && proj.targets.length > 0) {
        seededTargets[proj.projectId] = proj.targets;
      }
    }
    return seededTargets;
  };

  const flushWorkspaceBeforeLeave = async (blockedMessage: string): Promise<boolean> => {
    if (get().homeMode || !get().activeWorkspace) return true;
    get().flushPropertyDraft();
    const flushed = await get().flushPendingSaves();
    if (!flushed) {
      get().showToast(blockedMessage);
      return false;
    }
    get().stopSimulation();
    get().setWorldlineOpen(false);
    return true;
  };

  const loadWorkspaceRoute = async (
    wsKey: string,
    options: { pushHistory: boolean; notify: boolean },
  ): Promise<boolean> => {
    autoResolvedStaleKey = null;
    set({ loading: true, error: null, homeMode: false, commentPopover: null });
    try {
      const boot = await studioApi.fetchBootstrap(wsKey);
      const [wsRes, viewsRes] = await Promise.all([
        studioApi.fetchWorkspaces(),
        studioApi.fetchViews(wsKey).catch(() => null),
      ]);
      const seededTargets = seedProjectTargets(wsRes);
      set((prev) => ({
        ...applyBootstrapToState(boot, wsRes.workspaces),
        homeMode: false,
        projects: wsRes.projects,
        projectTargetsById: { ...prev.projectTargetsById, ...seededTargets },
        viewsDoc: viewsRes?.viewsDoc ?? defaultStudioViewsDoc(),
        dirtyViews: false,
        localTagsByCap: {},
        macroDraftNotes: [],
        focusAdjacencyCapId: null,
      }));
      if (options.pushHistory && typeof window !== 'undefined') {
        const nextPath = `/p/${encodeURIComponent(boot.workspace.wsKey)}`;
        if (window.location.pathname !== nextPath) {
          window.history.pushState({}, '', nextPath);
        }
      }
      if (typeof window !== 'undefined') lastRenderedUrl = currentDocumentUrl();
      if (options.notify) {
        get().showToast(`已切换工作区：${boot.workspace.repo} (${boot.workspace.branch})`);
      }
      return true;
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  };

  const loadHomeRoute = async (pushHistory: boolean): Promise<boolean> => {
    if (pushHistory && typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    await get().initHome();
    return get().error === null;
  };

  return {
    loading: true,
    error: null,
    saveStatus: 'idle',
    toastMsg: null,

    homeMode: false,
    workspaces: [],
    projects: [],
    projectTargetsById: {},
    projectTargetsLoadingId: null,
    activeWorkspace: null,
    peerWorktrees: [],
    demoMode: false,

    stateDoc: null,
    specs: [],
    edges: [],
    staleFiles: [],
    syncItems: [],
    syncPicks: {},
    syncPanelOpen: false,
    syncFocusItemId: null,
    activityItems: [],
    activityOpen: false,
    activityEvents: [],
    promptIncludeIds: [],
    theorems: [],
    theoremProtectionSummary: emptyProtectionSummary,
    theoremsOpen: false,
    changeScope: EMPTY_CHANGE_SCOPE,
    changeScopeMode: 'all',
    changeScopeRelatedMode: 'none',
    branchComparing: false,
    specDetails: {},
    graphMermaid: 'flowchart TD\n',

    tabs: [{ id: 'main', kind: 'macro', title: '主视图', targetId: 'main', pinned: true }],
    activeTabId: 'main',
    navHistory: [{ tabId: 'main', nestStack: [] }],
    navIdx: 0,
    nestStack: [],

    mode: 'explore',
    simSession: null,
    simActiveUid: null,
    simTrace: [],
    simGuards: {},

    worldlineOpen: false,
    worldlineComparing: false,
    worldlineCompareAId: null,

    showTips: true,
    tipIdx: 0,
    settingsOpen: false,
    linterOpen: false,
    revisionDrawerOpen: false,
    dagPanelOpen: false,
    dagFullscreen: false,
    cmdkOpen: false,
    panelFindOpen: false,
    panelFindQuery: '',
    panelFindMatchIds: [],
    panelFindActiveId: null,
    panelFindEdgeMatchIds: [],
    panelFindActiveEdgeId: null,
    shortcutsOpen: false,
    tourStep: null,
    saveModalOpen: false,
    sharePopoverOpen: false,
    shareTarget: null,
    commentPopover: null,
    promptModal: null,
    focusStateUid: null,
    canvasFocus: null,
    peekSubNodeIds: new Set(),

    collapsedGroups: new Set(),
    ungroupedDomains: new Set(),
    expandedSpecIds: new Set(),
    stickyNotes: [],
    viewsDoc: defaultStudioViewsDoc(),
    dirtyViews: false,
    localTagsByCap: {},
    macroDraftNotes: [],
    focusAdjacencyCapId: null,

    zoomPercent: 100,
    zoomTrigger: null,
    viewports: {},

    skin: 'linear',
    edgePreset: 'bezier',
    macroMaxCols: 'auto',
    macroDomainLayout: 'masonry',
    macroEdgeMode: 'hover',
    machineLayoutPrefs: {},
    showMinimap: true,
    showLegend: true,
    legendKindFilter: new Set(ALL_LEGEND_KINDS),

    dirtyState: false,
    pageCanvasEdited: false,
    stateEditSeq: 0,
    syncedRevision: 0,
    dirtyLayoutKeys: new Set(),
    macroSessionPositions: {},
    layoutSessionPositions: {},
    layoutSessionBends: {},
    customSearchProviders: [],

    initHome: async () => {
      set({ loading: true, error: null, homeMode: true, activeWorkspace: null });
      try {
        const wsRes = await studioApi.fetchWorkspaces();
        const seededTargets: Record<string, WorkspaceItem[]> = {};
        for (const proj of wsRes.projects) {
          if (proj.targets && proj.targets.length > 0) {
            seededTargets[proj.projectId] = proj.targets;
          }
        }
        set((prev) => ({
          loading: false,
          error: null,
          homeMode: true,
          activeWorkspace: null,
          workspaces: wsRes.workspaces,
          projects: wsRes.projects,
          projectTargetsById: { ...prev.projectTargetsById, ...seededTargets },
        }));
        if (typeof window !== 'undefined') lastRenderedUrl = currentDocumentUrl();
      } catch (error) {
        set({
          loading: false,
          homeMode: true,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },

    refreshWorkspacesOnly: async () => {
      try {
        const wsRes = await studioApi.fetchWorkspaces();
        const seededTargets: Record<string, WorkspaceItem[]> = {};
        for (const proj of wsRes.projects) {
          if (proj.targets && proj.targets.length > 0) {
            seededTargets[proj.projectId] = proj.targets;
          }
        }
        set((prev) => ({
          workspaces: wsRes.workspaces,
          projects: wsRes.projects,
          projectTargetsById: { ...prev.projectTargetsById, ...seededTargets },
        }));
      } catch {}
    },

    loadProjectTargets: async (projectId: string) => {
      set({ projectTargetsLoadingId: projectId });
      try {
        const res = await studioApi.fetchProjectTargets(projectId);
        set((prev) => ({
          projectTargetsLoadingId:
            prev.projectTargetsLoadingId === projectId ? null : prev.projectTargetsLoadingId,
          projectTargetsById: {
            ...prev.projectTargetsById,
            [projectId]: res.targets,
          },
          projects: prev.projects.map((p) =>
            p.projectId === projectId ? { ...p, missing: res.missing, targets: res.targets } : p,
          ),
        }));
        return res.targets;
      } catch {
        set((prev) => ({
          projectTargetsLoadingId:
            prev.projectTargetsLoadingId === projectId ? null : prev.projectTargetsLoadingId,
        }));
        return [];
      }
    },

    openWorkspaceTarget: async (target: WorkspaceItem) => {
      const mounted = get().workspaces.some((w) => w.wsKey === target.wsKey);
      if (mounted) {
        const switched = await get().switchWorkspace(target.wsKey);
        if (!switched) {
          const error = get().error;
          if (error) get().showToast(error);
        }
        return;
      }
      const res = await get().registerAndSwitchWorkspace(target.instanceRoot);
      if (!res.ok) {
        get().showToast(res.error ?? '无法切换目标工作区');
      }
    },

    registerAndSwitchWorkspace: async (directory: string) => {
      if (!get().homeMode && get().activeWorkspace) {
        get().flushPropertyDraft();
        const flushed = await get().flushPendingSaves();
        if (!flushed) {
          const message = '当前工作区尚有未保存改动，请先解决冲突后再切换';
          get().showToast(message);
          return { ok: false, error: message };
        }
      }
      try {
        const res = await studioApi.registerWorkspace(directory);
        const switched = await get().switchWorkspace(res.workspace.wsKey);
        if (!switched) {
          return {
            ok: false,
            error: get().error ?? '无法切换到目标工作区',
          };
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },

    removeRecentProject: async (projectId: string) => {
      const curActive = get().activeWorkspace;
      const targetProj = get().projects.find((p) => p.projectId === projectId);
      const activeTargets = targetProj?.targets ?? get().projectTargetsById[projectId] ?? [];
      const removedActive =
        curActive !== null &&
        targetProj !== undefined &&
        (targetProj.active || activeTargets.some((t) => t.wsKey === curActive.wsKey));
      if (removedActive) {
        get().flushPropertyDraft();
        const flushed = await get().flushPendingSaves();
        if (!flushed) {
          get().showToast('当前工作区尚有未保存改动，请先解决冲突后再移除');
          return;
        }
      }
      try {
        await studioApi.removeProject(projectId);
        set((prev) => {
          const nextTargets = { ...prev.projectTargetsById };
          delete nextTargets[projectId];
          return {
            projects: prev.projects.filter((p) => p.projectId !== projectId),
            projectTargetsById: nextTargets,
          };
        });
        await get().refreshWorkspacesOnly();
        if (removedActive) {
          await get().openGlobalHome();
        } else {
          get().showToast('已从最近列表移除该项目');
        }
      } catch (error) {
        get().showToast(error instanceof Error ? error.message : '移除项目失败');
      }
    },

    openGlobalHome: async () => {
      const ok = await flushWorkspaceBeforeLeave('当前工作区尚有未保存改动，请先解决冲突后再离开');
      if (!ok) return;
      await loadHomeRoute(true);
    },

    applyBrowserLocation: async (wsKey?: string): Promise<boolean> => {
      const restorePath = get().homeMode
        ? '/'
        : get().activeWorkspace
          ? `/p/${encodeURIComponent(get().activeWorkspace!.wsKey)}`
          : '/';
      const ok = await flushWorkspaceBeforeLeave('当前工作区尚有未保存改动，请先解决冲突后再离开');
      if (!ok) {
        let restoreUrl = restorePath;
        if (lastRenderedUrl !== null) {
          try {
            const previous = new URL(lastRenderedUrl, 'http://127.0.0.1');
            if (previous.pathname === restorePath) {
              restoreUrl = `${previous.pathname}${previous.search}${previous.hash}`;
            }
          } catch {}
        }
        if (typeof window !== 'undefined' && currentDocumentUrl() !== restoreUrl) {
          window.history.replaceState({}, '', restoreUrl);
        }
        return false;
      }
      if (wsKey !== undefined) {
        return loadWorkspaceRoute(wsKey, { pushHistory: false, notify: false });
      } else {
        return loadHomeRoute(false);
      }
    },

    init: async (wsKey?: string) => {
      set({ loading: true, error: null, homeMode: false });
      try {
        const boot = await studioApi.fetchBootstrap(wsKey);
        const [wsRes, viewsRes] = await Promise.all([
          studioApi.fetchWorkspaces(),
          studioApi.fetchViews(wsKey).catch(() => null),
        ]);
        const nextSlice = applyBootstrapToState(boot, wsRes.workspaces);
        const seededTargets: Record<string, WorkspaceItem[]> = {};
        for (const proj of wsRes.projects) {
          if (proj.targets && proj.targets.length > 0) {
            seededTargets[proj.projectId] = proj.targets;
          }
        }
        set((prev) => ({
          ...nextSlice,
          homeMode: false,
          projects: wsRes.projects,
          projectTargetsById: { ...prev.projectTargetsById, ...seededTargets },
          viewsDoc: viewsRes?.viewsDoc ?? defaultStudioViewsDoc(),
          dirtyViews: false,
          localTagsByCap: {},
          macroDraftNotes: [],
          focusAdjacencyCapId: null,
        }));
        if (typeof window !== 'undefined') lastRenderedUrl = currentDocumentUrl();
        const st = get();
        const activeTab = st.tabs.find((t) => t.id === st.activeTabId);
        if (activeTab?.kind === 'doc' && !st.specDetails[activeTab.targetId]) {
          const detail = await studioApi.fetchSpecDetail(activeTab.targetId, boot.workspace.wsKey);
          set((prev) => ({ specDetails: { ...prev.specDetails, [activeTab.targetId]: detail } }));
        }
        autoResolvedStaleKey = null;
        if (boot.staleFiles.length > 0) {
          void get().enterFileSync();
        }
      } catch (error) {
        set({
          loading: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },

    refreshInPlace: async (wsKey?: string) => {
      try {
        const targetWs = wsKey ?? get().activeWorkspace?.wsKey;
        const [wsRes, boot, viewsRes] = await Promise.all([
          studioApi.fetchWorkspaces(),
          studioApi.fetchBootstrap(targetWs),
          studioApi.fetchViews(targetWs).catch(() => null),
        ]);
        const cur = get();
        const bootDoc = pruneLoadedStateDoc(boot.stateDoc);
        const nextDoc = cur.dirtyState ? cur.stateDoc : bootDoc;
        const seededTargets: Record<string, WorkspaceItem[]> = {};
        for (const proj of wsRes.projects) {
          if (proj.targets && proj.targets.length > 0) {
            seededTargets[proj.projectId] = proj.targets;
          }
        }
        set((prev) => ({
          workspaces: wsRes.workspaces,
          projects: wsRes.projects,
          projectTargetsById: { ...prev.projectTargetsById, ...seededTargets },
          activeWorkspace: boot.workspace,
          peerWorktrees: boot.peerWorktrees,
          specs: boot.specs,
          edges: boot.edges,
          staleFiles: boot.staleFiles,
          theorems: boot.theorems,
          theoremProtectionSummary: boot.theoremProtectionSummary,
          changeScope: boot.changeScope ?? EMPTY_CHANGE_SCOPE,
          ...((boot.changeScope?.active ?? false) &&
          (boot.changeScope?.touchedSpecs.length ?? 0) > 0 &&
          (!cur.changeScope.active || cur.changeScope.touchedSpecs.length === 0)
            ? {
                changeScopeMode: 'changed' as const,
                expandedSpecIds: new Set([
                  ...cur.expandedSpecIds,
                  ...computeAutoExpandedSpecIds(boot.specs, boot.changeScope ?? EMPTY_CHANGE_SCOPE),
                ]),
              }
            : !(boot.changeScope?.active ?? false) ||
                (boot.changeScope?.touchedSpecs.length ?? 0) === 0
              ? { changeScopeMode: 'all' as const, changeScopeRelatedMode: 'none' as const }
              : {}),
          graphMermaid: boot.graphMermaid,
          activityItems: foldStudioActivity(cur.activityEvents, boot.workspace.wsKey, nextDoc),
          ...(!cur.dirtyViews && viewsRes?.viewsDoc ? { viewsDoc: viewsRes.viewsDoc } : {}),
          ...(cur.dirtyState
            ? {}
            : {
                stateDoc: bootDoc,
                syncedRevision: bootDoc.revision ?? 0,
              }),
        }));
        if (boot.staleFiles.length === 0) {
          autoResolvedStaleKey = null;
        }
        if (
          boot.staleFiles.length > 0 &&
          get().syncItems.length === 0 &&
          !resolvingStale &&
          !alreadyResolvedStaleGeneration(autoResolvedStaleKey, boot.staleFiles)
        ) {
          void get().enterFileSync();
        }
      } catch {}
    },

    flushPendingSaves: async (opts) => {
      const includeState = opts?.includeState !== false;
      const includeLayouts = opts?.includeLayouts !== false;
      const includeViews = opts?.includeViews !== false;
      if (includeState && stateSaveTimer) {
        clearTimeout(stateSaveTimer);
        stateSaveTimer = null;
      }
      if (includeLayouts && layoutSaveTimer) {
        clearTimeout(layoutSaveTimer);
        layoutSaveTimer = null;
      }
      const s = get();
      const wsKey = s.activeWorkspace?.wsKey;
      if (!wsKey || !s.stateDoc) return true;

      let allOk = true;
      if (includeState && s.dirtyState) {
        const prunedDoc = pruneLoadedStateDoc(s.stateDoc);
        if (prunedDoc !== s.stateDoc) set({ stateDoc: prunedDoc });
        const sentSeq = s.stateEditSeq;
        try {
          const res = await studioApi.putState(prunedDoc, s.syncedRevision, wsKey, opts);
          const latest = get();
          if (latest.stateDoc) {
            const noNewEdits = latest.stateEditSeq === sentSeq;
            set({
              stateDoc: { ...latest.stateDoc, revision: res.revision, updatedAt: res.updatedAt },
              syncedRevision: res.revision,
              dirtyState: !noNewEdits,
              saveStatus: noNewEdits ? 'saved' : 'saving',
            });
          }
        } catch (error) {
          if (error instanceof StudioConflictError) {
            set({ saveStatus: 'conflict', syncedRevision: error.currentRevision });
            get().showToast('另一扇窗口刚保存了这份草稿');
          } else {
            set({ saveStatus: 'error' });
            get().showToast('自动保存失败，草稿已暂存于本地缓存');
          }
          allOk = false;
        }
      }

      if (includeLayouts && s.dirtyLayoutKeys.size > 0 && s.stateDoc) {
        const latest = get();
        const keys = [...latest.dirtyLayoutKeys];
        let layoutsOk = true;
        for (const mk of keys) {
          if (mk === '__macro__') continue;
          const positions = mergedLayoutPositions(
            latest.stateDoc?.layouts[mk],
            latest.layoutSessionPositions[mk],
          );
          const edgeBends = mergedLayoutBends(
            latest.stateDoc?.edgeBends?.[mk],
            latest.layoutSessionBends[mk],
          );
          try {
            await studioApi.putLayout(mk, positions, edgeBends, wsKey, opts);
          } catch {
            layoutsOk = false;
            allOk = false;
          }
        }
        if (layoutsOk) set({ dirtyLayoutKeys: new Set() });
      }
      if (includeViews && s.dirtyViews) {
        try {
          const vRes = await studioApi.putViews(s.viewsDoc, wsKey, opts);
          set({ viewsDoc: vRes.viewsDoc, dirtyViews: false });
        } catch {
          allOk = false;
        }
      }
      return allOk;
    },

    switchWorkspace: async (wsKey: string) => {
      const ok = await flushWorkspaceBeforeLeave('当前工作区尚有未保存改动，请先解决冲突后再切换');
      if (!ok) return false;
      return loadWorkspaceRoute(wsKey, { pushHistory: true, notify: true });
    },

    openSpecTab: async (spec) => {
      if (specOpensOnGraphCanvas(spec)) {
        const doc = get().stateDoc;
        const machineKey = primaryMachineKey(
          spec,
          (key) => {
            const draft = doc?.machines[key];
            return draft?.current?.graphKind ?? draft?.baseline?.graphKind;
          },
          (key) => (doc?.machines[key]?.current?.states.length ?? 0) > 0,
        );
        if (machineKey) {
          get().openMachineTab(machineKey, spec.title);
          return;
        }
      }
      await get().openSpecDocTab(spec);
    },

    openSpecDocTab: async (spec) => {
      const tabId = `doc:${spec.id}`;
      const s = get();
      const baseTabs =
        s.activeTabId === 'new-tab' ? s.tabs.filter((t) => t.id !== 'new-tab') : s.tabs;
      const exists = baseTabs.some((t) => t.id === tabId);
      const tabs = exists
        ? baseTabs
        : [...baseTabs, { id: tabId, kind: 'doc' as const, title: spec.title, targetId: spec.id }];
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId, nestStack: [] });
      set({
        tabs,
        activeTabId: tabId,
        nestStack: [],
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
      });

      if (!s.specDetails[spec.id]) {
        try {
          const detail = await studioApi.fetchSpecDetail(spec.id, s.activeWorkspace?.wsKey);
          set({ specDetails: { ...get().specDetails, [spec.id]: detail } });
        } catch {
          get().showToast(`加载规格 ${spec.id} 详情失败`);
        }
      }
    },

    switchActiveTabToMachine: (machineKey, title) => {
      const s = get();
      const curTab = s.tabs.find((t) => t.id === s.activeTabId);
      const nextTabId = `machine:${machineKey}`;
      if (!curTab || (curTab.kind !== 'machine' && curTab.kind !== 'doc')) {
        get().openMachineTab(machineKey, title);
        return;
      }
      if (curTab.id === nextTabId) {
        if (s.nestStack.length > 0) set({ nestStack: [] });
        return;
      }
      const label = title ?? s.stateDoc?.machines[machineKey]?.current?.capability ?? machineKey;
      const existing = s.tabs.find((t) => t.id === nextTabId);
      const tabs = existing
        ? s.tabs
        : s.tabs.map((t) =>
            t.id === curTab.id
              ? {
                  ...t,
                  id: nextTabId,
                  kind: 'machine' as const,
                  title: label,
                  targetId: machineKey,
                }
              : t,
          );
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId: nextTabId, nestStack: [] });
      set({
        tabs,
        activeTabId: nextTabId,
        nestStack: [],
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
      });
    },

    switchActiveTabToDoc: async (spec) => {
      const s = get();
      const curTab = s.tabs.find((t) => t.id === s.activeTabId);
      const nextTabId = `doc:${spec.id}`;
      if (!curTab || (curTab.kind !== 'machine' && curTab.kind !== 'doc')) {
        await get().openSpecDocTab(spec);
        return;
      }
      const existing = s.tabs.find((t) => t.id === nextTabId);
      const tabs = existing
        ? s.tabs
        : s.tabs.map((t) =>
            t.id === curTab.id
              ? { ...t, id: nextTabId, kind: 'doc' as const, title: spec.title, targetId: spec.id }
              : t,
          );
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId: nextTabId, nestStack: [] });
      set({
        tabs,
        activeTabId: nextTabId,
        nestStack: [],
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
      });
      if (!s.specDetails[spec.id]) {
        try {
          const detail = await studioApi.fetchSpecDetail(spec.id, s.activeWorkspace?.wsKey);
          set({ specDetails: { ...get().specDetails, [spec.id]: detail } });
        } catch {
          get().showToast(`加载规格 ${spec.id} 详情失败`);
        }
      }
    },

    toggleExpandSpec: (specId) => {
      const next = new Set(get().expandedSpecIds);
      if (next.has(specId)) next.delete(specId);
      else next.add(specId);
      set({ expandedSpecIds: next });
    },

    expandSpecsByIds: (ids) => {
      set({ expandedSpecIds: new Set([...get().expandedSpecIds, ...ids]) });
    },

    collapseAllSpecs: () => {
      set({ expandedSpecIds: new Set() });
    },

    openMachineTab: (machineKey, title) => {
      const s = get();
      const tabId = `machine:${machineKey}`;
      const label = title ?? s.stateDoc?.machines[machineKey]?.current?.capability ?? machineKey;
      const baseTabs =
        s.activeTabId === 'new-tab' ? s.tabs.filter((t) => t.id !== 'new-tab') : s.tabs;
      const exists = baseTabs.some((t) => t.id === tabId);
      const tabs = exists
        ? baseTabs
        : [
            ...baseTabs,
            { id: tabId, kind: 'machine' as const, title: label, targetId: machineKey },
          ];
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId, nestStack: [] });
      set({
        tabs,
        activeTabId: tabId,
        nestStack: [],
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
      });
    },

    openNewTabPage: () => {
      const s = get();
      const tabId = 'new-tab';
      const exists = s.tabs.some((t) => t.id === tabId);
      const tabs = exists
        ? s.tabs
        : [
            ...s.tabs,
            { id: tabId, kind: 'new-tab' as const, title: '新标签页', targetId: 'new-tab' },
          ];
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId, nestStack: [] });
      set({
        tabs,
        activeTabId: tabId,
        nestStack: [],
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
      });
    },

    createForestTab: (title, includedCapabilities, tagFilter = null) => {
      const s = get();
      const viewId = `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanTitle = title.trim() || '自定义视图';
      const newView: StudioTabView = {
        id: viewId,
        title: cleanTitle,
        pinned: false,
        includedCapabilities: [...new Set(includedCapabilities)],
        tagFilter,
        showExternalHops: false,
        bridgeOnly: false,
        manualLinks: [],
        manualGroups: [],
        macroPositions: {},
      };
      const nextViewsDoc: StudioViewsDoc = {
        ...s.viewsDoc,
        updatedAt: new Date().toISOString(),
        views: [...s.viewsDoc.views, newView],
      };
      const tabId = `forest:${viewId}`;
      const nextTabs = [
        ...s.tabs.filter((t) => t.id !== 'new-tab'),
        { id: tabId, kind: 'forest' as const, title: cleanTitle, targetId: viewId },
      ];
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId, nestStack: [] });
      set({
        viewsDoc: nextViewsDoc,
        tabs: nextTabs,
        activeTabId: tabId,
        nestStack: [],
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
      });
      scheduleViewsSave();
      get().showToast(`已新建视图 Tab「${cleanTitle}」`);
      return viewId;
    },

    getActiveForestView: () => {
      const s = get();
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      const targetViewId = tab?.kind === 'forest' ? tab.targetId : 'main';
      return (
        s.viewsDoc.views.find((v) => v.id === targetViewId) ??
        s.viewsDoc.views[0] ??
        defaultStudioViewsDoc().views[0]!
      );
    },

    updateActiveForestView: (patch) => {
      const s = get();
      const activeView = s.getActiveForestView();
      const exists = s.viewsDoc.views.some((v) => v.id === activeView.id);
      const nextViews = exists
        ? s.viewsDoc.views.map((v) => (v.id === activeView.id ? { ...v, ...patch } : v))
        : [...s.viewsDoc.views, { ...activeView, ...patch }];
      set({
        viewsDoc: {
          ...s.viewsDoc,
          updatedAt: new Date().toISOString(),
          views: nextViews,
        },
      });
      scheduleViewsSave();
    },

    addManualGroup: (title, capabilities) => {
      const s = get();
      const unique = [...new Set(capabilities)];
      if (unique.length === 0) return;
      const activeView = s.getActiveForestView();
      const gid = `mg-${Date.now().toString(36)}`;
      const tones = ['blue', 'teal', 'violet', 'amber'];
      const tone = tones[activeView.manualGroups.length % tones.length]!;
      s.updateActiveForestView({
        manualGroups: [
          ...activeView.manualGroups,
          { id: gid, title: title.trim() || '自定义分组', tone, capabilities: unique },
        ],
      });
      get().showToast(
        `已打包领域分组「${title.trim() || '自定义分组'}」(${String(unique.length)} 项)`,
      );
    },

    addManualLink: (fromCap, toCap, label = '人工参考') => {
      if (fromCap === toCap) return;
      const s = get();
      const activeView = s.getActiveForestView();
      if (activeView.manualLinks.some((l) => l.fromCap === fromCap && l.toCap === toCap)) return;
      const id = `ml-${Date.now().toString(36)}`;
      s.updateActiveForestView({
        manualLinks: [...activeView.manualLinks, { id, fromCap, toCap, label }],
      });
      get().showToast('已添加本地参考虚线（仅存 views.json，不修改 specs）');
    },

    removeManualLink: (linkId) => {
      const s = get();
      const activeView = s.getActiveForestView();
      s.updateActiveForestView({
        manualLinks: activeView.manualLinks.filter((l) => l.id !== linkId),
      });
    },

    addLocalTagToCapabilities: (capIds, rawTag) => {
      const cleaned = rawTag.trim().replace(/^#+/u, '');
      if (!cleaned || capIds.length === 0) return;
      const tag = `#${cleaned}`;
      set((s) => {
        const next = { ...s.localTagsByCap };
        for (const id of capIds) {
          const cur = next[id] ?? [];
          if (!cur.includes(tag)) next[id] = [...cur, tag];
        }
        return { localTagsByCap: next };
      });
      get().showToast(`已为 ${String(capIds.length)} 个规格打上本地标签 ${tag}`);
    },

    recordMacroDraftNote: (note) => {
      const trimmed = note.trim();
      if (!trimmed) return;
      set((s) => ({ macroDraftNotes: [...s.macroDraftNotes, trimmed] }));
      get().showToast('已记录至协商草稿（遵守红线：不直改 llmanspec/specs/*.feature）');
    },

    setFocusAdjacencyCapId: (capId) => set({ focusAdjacencyCapId: capId }),

    activateTab: (tabId) => {
      const s = get();
      if (s.activeTabId === tabId) return;
      get().stopSimulation();
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId, nestStack: [] });
      set({ activeTabId: tabId, nestStack: [], navHistory: nextNav, navIdx: nextNav.length - 1 });
      const targetTab = s.tabs.find((t) => t.id === tabId);
      if (targetTab?.kind === 'doc' && !s.specDetails[targetTab.targetId] && s.activeWorkspace) {
        const wsKey = s.activeWorkspace.wsKey;
        const capId = targetTab.targetId;
        void studioApi
          .fetchSpecDetail(capId, wsKey)
          .then((detail) => {
            set((prev) => ({ specDetails: { ...prev.specDetails, [capId]: detail } }));
          })
          .catch(() => {
            get().showToast(`加载规格 ${capId} 详情失败`);
          });
      }
    },

    closeTab: (tabId, force = false) => {
      const s = get();
      const target = s.tabs.find((t) => t.id === tabId);
      if (!target) return;
      if (target.pinned && !force) return;
      const nextTabs = s.tabs.filter((t) => t.id !== tabId);
      if (nextTabs.length === 0) {
        const quickTab: OpenTab = {
          id: 'new-tab',
          kind: 'new-tab',
          title: '新标签页',
          targetId: 'new-tab',
        };
        set({ tabs: [quickTab], activeTabId: 'new-tab', nestStack: [] });
        return;
      }
      const nextActive =
        s.activeTabId === tabId
          ? (nextTabs[nextTabs.length - 1]?.id ?? nextTabs[0]!.id)
          : s.activeTabId;
      set({ tabs: nextTabs, activeTabId: nextActive, nestStack: [] });
    },

    togglePinTab: (tabId) => {
      const s = get();
      const target = s.tabs.find((t) => t.id === tabId);
      if (!target) return;
      const nextPinned = !target.pinned;
      const updated = s.tabs.map((t) => (t.id === tabId ? { ...t, pinned: nextPinned } : t));
      const pinned = updated.filter((t) => t.pinned);
      const unpinned = updated.filter((t) => !t.pinned);
      set({ tabs: [...pinned, ...unpinned] });
      get().showToast(nextPinned ? `已置顶「${target.title}」` : `已取消置顶「${target.title}」`);
    },

    closeOtherUnpinnedTabs: (keepTabId) => {
      const s = get();
      const nextTabs = s.tabs.filter((t) => t.id === keepTabId || t.pinned);
      set({
        tabs: nextTabs,
        activeTabId: nextTabs.some((t) => t.id === keepTabId)
          ? keepTabId
          : (nextTabs[0]?.id ?? 'main'),
        nestStack: [],
      });
      get().showToast('已关闭其他未置顶标签页');
    },

    restoreDefaultTabs: () => {
      const mainTab: OpenTab = {
        id: 'main',
        kind: 'macro',
        title: '主视图',
        targetId: 'main',
        pinned: true,
      };
      set({
        tabs: [mainTab],
        activeTabId: 'main',
        nestStack: [],
        navHistory: [{ tabId: 'main', nestStack: [] }],
        navIdx: 0,
      });
      get().showToast('已恢复默认工作区 Tab');
    },

    reorderTab: (srcId, targetId, insertBefore) => {
      const s = get();
      if (srcId === targetId) return;
      const fromIdx = s.tabs.findIndex((t) => t.id === srcId);
      const toIdx = s.tabs.findIndex((t) => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return;
      if (Boolean(s.tabs[fromIdx]?.pinned) !== Boolean(s.tabs[toIdx]?.pinned)) return;
      const next = [...s.tabs];
      const [moved] = next.splice(fromIdx, 1);
      if (!moved) return;
      let insertAt = next.findIndex((t) => t.id === targetId);
      if (!insertBefore) insertAt += 1;
      next.splice(insertAt, 0, moved);
      set({ tabs: next });
    },

    setViewportForView: (viewKey, vp) => {
      set((s) => ({ viewports: { ...s.viewports, [viewKey]: vp } }));
    },

    clearViewportForView: (viewKey) => {
      set((s) => {
        const next = { ...s.viewports };
        delete next[viewKey];
        return { viewports: next };
      });
    },

    navBack: () => {
      const s = get();
      if (s.navIdx <= 0) return;
      const prev = s.navHistory[s.navIdx - 1];
      if (!prev) return;
      set({ activeTabId: prev.tabId, nestStack: prev.nestStack, navIdx: s.navIdx - 1 });
    },

    navForward: () => {
      const s = get();
      if (s.navIdx >= s.navHistory.length - 1) return;
      const next = s.navHistory[s.navIdx + 1];
      if (!next) return;
      set({ activeTabId: next.tabId, nestStack: next.nestStack, navIdx: s.navIdx + 1 });
    },

    diveSubMachine: (machineKey, label) => {
      const s = get();
      const nextStack = [...s.nestStack, { machineKey, label }];
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId: s.activeTabId, nestStack: nextStack });
      set({ nestStack: nextStack, navHistory: nextNav, navIdx: nextNav.length - 1 });
    },

    jumpNestLevel: (idx, focusStateUid) => {
      const s = get();
      const nextStack = idx < 0 ? [] : s.nestStack.slice(0, idx + 1);
      const nextNav = s.navHistory.slice(0, s.navIdx + 1);
      nextNav.push({ tabId: s.activeTabId, nestStack: nextStack });
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      const tabRoot = tab?.kind === 'machine' ? tab.targetId : '';
      const resolve = (key: string) =>
        s.stateDoc?.machines[key]?.current ?? s.stateDoc?.machines[key]?.baseline ?? null;
      const hostUid =
        focusStateUid !== undefined
          ? focusStateUid
          : defaultHostFocusUid(s.nestStack, idx, tabRoot, resolve);
      set({
        nestStack: nextStack,
        navHistory: nextNav,
        navIdx: nextNav.length - 1,
        focusStateUid: hostUid,
        canvasFocus: hostUid ? { kind: 'state', id: hostUid } : null,
      });
    },

    setCanvasFocus: (focus) => {
      get().flushPropertyDraft();
      set({
        canvasFocus: focus,
        focusStateUid: focus?.kind === 'state' ? focus.id : null,
      });
    },

    toggleSubPeek: (machineKey, stateUid) => {
      const key = `${machineKey}:${stateUid}`;
      const next = new Set(get().peekSubNodeIds);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      set({ peekSubNodeIds: next });
    },

    applyDeepLink: (input) => {
      const s = get();
      const doc = s.stateDoc;
      if (!doc) return;
      if (input.kind === 'machine' && doc.machines[input.target]) {
        s.openMachineTab(input.target);
      } else if (input.kind === 'doc') {
        const spec = s.specs.find((item) => item.id === input.target);
        if (spec) void s.openSpecDocTab(spec);
      } else if (input.kind === 'macro' || input.kind === 'forest') {
        const liveTabs = get();
        if (liveTabs.activeTabId !== 'main') {
          set({ activeTabId: 'main' });
        }
      }
      const live = get();
      let nextStack: NestStep[] = live.nestStack;
      if (input.nest.length > 1) {
        const nested = input.nest.slice(1).filter((key) => doc.machines[key]);
        nextStack = nested.map((machineKey) => ({
          machineKey,
          label: doc.machines[machineKey]?.current?.ruleTitle ?? machineKey,
        }));
      } else if (input.nest.length === 0) {
        nextStack = [];
      }
      const focus = input.focus;
      set({
        nestStack: nextStack,
        canvasFocus: focus,
        focusStateUid: focus?.kind === 'state' ? focus.id : null,
      });
    },

    mutateMachine: (machineKey, label, mutator, actor = 'human', options) => {
      const s = get();
      const doc = s.stateDoc;
      const draft = doc?.machines[machineKey];
      if (!doc || !draft?.current) return;
      const nextIr = cloneMachineIR(draft.current);
      mutator(nextIr);
      const nextDoc = recordWorldlineCommit(doc, machineKey, nextIr, {
        label,
        createdAt: new Date().toISOString(),
        actor,
        branchRef: s.activeWorkspace?.branch,
        annotation: options?.annotation,
      });
      set({ stateDoc: nextDoc, pageCanvasEdited: true });
      scheduleStateSave();
    },

    registerPropertyDraftFlusher: (flusher) => {
      propertyDraftFlusher = flusher;
    },

    flushPropertyDraft: () => {
      propertyDraftFlusher?.();
    },

    updateNodePosition: (machineKey, nodeUid, pos, persist = true) => {
      if (machineKey === '__macro__') {
        set((s) => ({
          macroSessionPositions: { ...s.macroSessionPositions, [nodeUid]: pos },
        }));
        return;
      }
      set((s) => ({
        layoutSessionPositions: {
          ...s.layoutSessionPositions,
          [machineKey]: { ...s.layoutSessionPositions[machineKey], [nodeUid]: pos },
        },
      }));
      if (persist) scheduleLayoutSave(machineKey);
    },

    patchMacroSessionPositions: (patch) => {
      if (Object.keys(patch).length === 0) return;
      set((s) => ({
        macroSessionPositions: { ...s.macroSessionPositions, ...patch },
      }));
    },

    patchLayoutSessionPositions: (machineKey, patch) => {
      if (machineKey === '__macro__') {
        get().patchMacroSessionPositions(patch);
        return;
      }
      if (Object.keys(patch).length === 0) return;
      set((s) => ({
        layoutSessionPositions: {
          ...s.layoutSessionPositions,
          [machineKey]: { ...s.layoutSessionPositions[machineKey], ...patch },
        },
      }));
      scheduleLayoutSave(machineKey);
    },

    updateEdgeBend: (machineKey, edgeUid, bend) => {
      set((s) => ({
        layoutSessionBends: {
          ...s.layoutSessionBends,
          [machineKey]: { ...s.layoutSessionBends[machineKey], [edgeUid]: bend },
        },
      }));
      scheduleLayoutSave(machineKey);
    },

    resetEdgeBend: (machineKey, edgeUid) => {
      const leftover = get().stateDoc?.edgeBends?.[machineKey];
      const session = get().layoutSessionBends[machineKey];
      if (!leftover?.[edgeUid] && !session?.[edgeUid]) return;
      const curMap = { ...leftover, ...session };
      delete curMap[edgeUid];
      const doc = get().stateDoc;
      set((s) => ({
        ...(doc
          ? {
              stateDoc: {
                ...doc,
                edgeBends: { ...doc.edgeBends, [machineKey]: curMap },
              },
            }
          : {}),
        layoutSessionBends: {
          ...s.layoutSessionBends,
          [machineKey]: curMap,
        },
      }));
      scheduleLayoutSave(machineKey);
    },

    resetLayoutForScope: (scopeKey) => {
      if (scopeKey === '__macro__') {
        set({ macroSessionPositions: {} });
        get().showToast('已按默认拓扑自动整理画布布局');
        return;
      }
      const doc = get().stateDoc;
      if (!doc) return;
      const nextLayouts = { ...doc.layouts };
      nextLayouts[scopeKey] = {};
      const nextBends = { ...doc.edgeBends };
      nextBends[scopeKey] = {};
      set((s) => ({
        stateDoc: { ...doc, layouts: nextLayouts, edgeBends: nextBends },
        layoutSessionPositions: { ...s.layoutSessionPositions, [scopeKey]: {} },
        layoutSessionBends: { ...s.layoutSessionBends, [scopeKey]: {} },
      }));
      scheduleLayoutSave(scopeKey);
      get().showToast('已按默认拓扑自动整理画布布局');
    },

    switchWorldlineTo: (machineKey, idx) => {
      get().flushPropertyDraft();
      const doc = get().stateDoc;
      if (!doc) return;
      const nextDoc = switchWorldlineHead(doc, machineKey, idx, new Date().toISOString());
      set({ stateDoc: nextDoc });
      scheduleStateSave();
    },

    undoActiveMachine: () => {
      const mk = get().getActiveMachineKey();
      const doc = get().stateDoc;
      if (!mk || !doc) return;
      const tl = doc.timelines[mk];
      if (!tl || tl.headIdx <= 0) return;
      const nextDoc = undoTimeline(doc, mk, new Date().toISOString());
      set({ stateDoc: nextDoc });
      scheduleStateSave();
      get().showToast('已撤销上一步变更');
    },

    redoActiveMachine: () => {
      const mk = get().getActiveMachineKey();
      const doc = get().stateDoc;
      if (!mk || !doc) return;
      const tl = doc.timelines[mk];
      if (!tl || tl.headIdx >= tl.entries.length - 1) return;
      const nextDoc = redoTimeline(doc, mk, new Date().toISOString());
      set({ stateDoc: nextDoc });
      scheduleStateSave();
      get().showToast('已重做变更');
    },

    decideRevision: async (revId, action) => {
      const s = get();
      if (!s.stateDoc || !s.activeWorkspace) return;
      await s.flushPendingSaves();
      try {
        const updated = await studioApi.decideRevision(
          s.stateDoc.id,
          revId,
          action,
          s.activeWorkspace.wsKey,
        );
        set({
          stateDoc: updated,
          syncedRevision: updated.revision ?? s.syncedRevision + 1,
          dirtyState: false,
          saveStatus: 'saved',
        });
        get().showToast(action === 'accept' ? `已采纳 Agent 建议 ${revId}` : `已忽略建议 ${revId}`);
      } catch (error) {
        get().showToast(error instanceof Error ? error.message : '处理建议失败');
      }
    },

    connectStates: (machineKey, fromUid, toUid, event = '流转', condition) => {
      get().mutateMachine(machineKey, `连线 ${event}`, (ir) => {
        const uid = nextEdgeUid(ir);
        ir.transitions.push({
          uid,
          fromUid,
          toUid,
          event: event.trim() || '流转',
          ...(condition?.trim() ? { condition: condition.trim() } : {}),
        });
      });
    },

    spawnStateAt: (machineKey, name, pos, opts) => {
      const doc = get().stateDoc;
      const machine = doc?.machines[machineKey]?.current;
      if (!doc || !machine) return null;
      const newUid = nextStateUid(machine);
      get().mutateMachine(machineKey, `新增节点「${name}」`, (ir) => {
        ir.states.push({
          uid: newUid,
          name: name.trim() || '新状态',
          ...(opts?.nodeKind?.trim() ? { nodeKind: opts.nodeKind.trim() } : {}),
        });
        if (opts?.initial) {
          ir.initialStateUid = newUid;
        }
        if (opts?.connectFromUid) {
          ir.transitions.push({
            uid: nextEdgeUid(ir),
            fromUid: opts.connectFromUid,
            toUid: newUid,
            event: opts.event?.trim() || '流转',
            ...(opts.condition?.trim() ? { condition: opts.condition.trim() } : {}),
          });
        }
      });
      get().updateNodePosition(machineKey, newUid, pos, true);
      return newUid;
    },

    insertStateOnEdge: (machineKey, edgeUid, pos) => {
      const doc = get().stateDoc;
      const machine = doc?.machines[machineKey]?.current;
      if (!doc || !machine) return;
      const newUid = nextStateUid(machine);
      get().mutateMachine(machineKey, '在连线中插入中间节点', (ir) => {
        const idx = ir.transitions.findIndex((t) => t.uid === edgeUid);
        if (idx < 0) return;
        const orig = ir.transitions[idx]!;
        ir.states.push({ uid: newUid, name: ir.graphKind === 'flow' ? '中间步骤' : '中间状态' });
        ir.transitions.splice(
          idx,
          1,
          {
            uid: nextEdgeUid(ir),
            fromUid: orig.fromUid,
            toUid: newUid,
            event: orig.event,
            ...(orig.condition ? { condition: orig.condition } : {}),
          },
          {
            uid: `e${String(Number(nextEdgeUid(ir).slice(1)) + 1)}`,
            fromUid: newUid,
            toUid: orig.toUid,
            event: '继续',
          },
        );
      });
      get().updateNodePosition(machineKey, newUid, pos, true);
    },

    reverseEdge: (machineKey, edgeUid) => {
      get().mutateMachine(machineKey, '反转连线方向', (ir) => {
        const edge = ir.transitions.find((t) => t.uid === edgeUid);
        if (!edge) return;
        const tmp = edge.fromUid;
        edge.fromUid = edge.toUid;
        edge.toUid = tmp;
      });
    },

    setInitialState: (machineKey, stateUid) => {
      get().mutateMachine(machineKey, '设置初始状态', (ir) => {
        ir.initialStateUid = stateUid;
      });
    },

    renameState: (machineKey, stateUid, nextName) => {
      const trimmed = nextName.trim();
      if (!trimmed) return;
      get().mutateMachine(machineKey, `改名「${trimmed}」`, (ir) => {
        const st = ir.states.find((x) => x.uid === stateUid);
        if (st) st.name = trimmed;
      });
    },

    editEdge: (machineKey, edgeUid, event, condition) => {
      const trimmedEvent = event.trim() || '流转';
      const trimmedCondition = condition?.trim() ?? '';
      get().mutateMachine(machineKey, `修改转移「${trimmedEvent}」`, (ir) => {
        const edge = ir.transitions.find((t) => t.uid === edgeUid);
        if (!edge) return;
        edge.event = trimmedEvent;
        if (trimmedCondition) edge.condition = trimmedCondition;
        else delete edge.condition;
      });
    },

    updateStateMeta: (machineKey, stateUid, patch, options) => {
      get().mutateMachine(
        machineKey,
        '更新节点属性',
        (ir) => {
          const st = ir.states.find((x) => x.uid === stateUid);
          if (!st) return;
          const setOpt = (key: 'nodeKind' | 'nestKey' | 'summary' | 'done' | 'actor') => {
            const v = patch[key];
            if (v === undefined) delete st[key];
            else if (typeof v === 'string' && v.trim() === '') delete st[key];
            else if (typeof v === 'string') st[key] = v.trim();
          };
          if ('nodeKind' in patch) setOpt('nodeKind');
          if ('nestKey' in patch) setOpt('nestKey');
          if ('summary' in patch) setOpt('summary');
          if ('done' in patch) setOpt('done');
          if ('actor' in patch) setOpt('actor');
        },
        'human',
        options,
      );
    },

    updateEdgeMeta: (machineKey, edgeUid, patch, options) => {
      get().mutateMachine(
        machineKey,
        '更新转移属性',
        (ir) => {
          const edge = ir.transitions.find((t) => t.uid === edgeUid);
          if (!edge) return;
          const setOpt = (
            key: 'event' | 'condition' | 'action' | 'actor' | 'edgeKind' | 'meta' | 'verify',
          ) => {
            const v = patch[key];
            if (v === undefined) delete edge[key];
            else if (typeof v === 'string' && v.trim() === '') delete edge[key];
            else if (typeof v === 'string')
              edge[key] = key === 'event' ? v.trim() || '流转' : v.trim();
          };
          if ('event' in patch) setOpt('event');
          if ('condition' in patch) setOpt('condition');
          if ('action' in patch) setOpt('action');
          if ('actor' in patch) setOpt('actor');
          if ('edgeKind' in patch) setOpt('edgeKind');
          if ('meta' in patch) setOpt('meta');
          if ('verify' in patch) setOpt('verify');
        },
        'human',
        options,
      );
    },

    deleteEdge: (machineKey, edgeUid) => {
      get().mutateMachine(machineKey, '删除转移边', (ir) => {
        ir.transitions = ir.transitions.filter((t) => t.uid !== edgeUid);
      });
    },

    deleteState: (machineKey, stateUid) => {
      get().mutateMachine(machineKey, '删除状态节点', (ir) => {
        ir.states = ir.states.filter((x) => x.uid !== stateUid);
        ir.transitions = ir.transitions.filter(
          (t) => t.fromUid !== stateUid && t.toUid !== stateUid,
        );
      });
    },

    toggleGateway: (machineKey, stateUid) => {
      get().mutateMachine(machineKey, '切换条件判断节点形态', (ir) => {
        const st = ir.states.find((x) => x.uid === stateUid);
        if (!st) return;
        if (st.nodeKind === '判断') delete st.nodeKind;
        else st.nodeKind = '判断';
      });
    },

    toggleCollapseGroup: (groupId) => {
      const next = new Set(get().collapsedGroups);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      set({ collapsedGroups: next });
    },

    ungroupDomain: (groupId) => {
      const next = new Set(get().ungroupedDomains);
      next.add(groupId);
      set({ ungroupedDomains: next });
      get().showToast('已解散该领域视觉分组（不影响规格文件）');
    },

    addStickyNote: (x, y) => {
      const id = `note-${String(Date.now())}`;
      set((s) => ({
        stickyNotes: [...s.stickyNotes, { id, text: '记录设计要点或待办...', x, y }],
      }));
    },

    updateStickyNote: (id, text) => {
      set((s) => ({
        stickyNotes: s.stickyNotes.map((n) => (n.id === id ? { ...n, text } : n)),
      }));
    },

    deleteStickyNote: (id) => {
      set((s) => ({ stickyNotes: s.stickyNotes.filter((n) => n.id !== id) }));
    },

    setZoomPercent: (zoomPercent) => {
      if (get().zoomPercent === zoomPercent) return;
      set({ zoomPercent });
    },
    triggerZoom: (action) =>
      set((s) => ({ zoomTrigger: { action, seq: (s.zoomTrigger?.seq ?? 0) + 1 } })),
    setLinterOpen: (linterOpen) => set({ linterOpen }),
    setRevisionDrawerOpen: (revisionDrawerOpen) => set({ revisionDrawerOpen }),
    setFocusStateUid: (focusStateUid) => set({ focusStateUid }),
    openShareModal: (target = null) => set({ shareTarget: target, sharePopoverOpen: true }),

    toggleWorldlineCompare: (entryId) => {
      const s = get();
      if (s.worldlineComparing && s.worldlineCompareAId === entryId) {
        set({ worldlineComparing: false, worldlineCompareAId: null });
      } else {
        set({ worldlineComparing: true, worldlineCompareAId: entryId });
      }
    },

    clearWorldlineCompare: () => set({ worldlineComparing: false, worldlineCompareAId: null }),

    setWorldlineOpen: (open) => {
      if (open) get().flushPropertyDraft();
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('wl-open', open);
      }
      set({
        worldlineOpen: open,
        ...(open
          ? { theoremsOpen: false }
          : { worldlineComparing: false, worldlineCompareAId: null }),
      });
    },
    setTheoremsOpen: (open) => {
      if (open) get().flushPropertyDraft();
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('wl-open', open);
      }
      set({
        theoremsOpen: open,
        ...(open
          ? { worldlineOpen: false, worldlineComparing: false, worldlineCompareAId: null }
          : {}),
      });
    },

    startSimulation: (machineKey) => {
      const machine = get().stateDoc?.machines[machineKey]?.current;
      if (!machine) return;
      get().simSession?.stop();
      const session = createMachineSimulationSession(machine);
      set({
        mode: 'simulate',
        simSession: session,
        simActiveUid: session.currentStateUid(),
        simTrace: [],
        simGuards: session.getGuards(),
      });
    },

    stopSimulation: () => {
      get().simSession?.stop();
      set({ mode: 'explore', simSession: null, simActiveUid: null, simTrace: [] });
    },

    triggerSimEvent: (eventName) => {
      const sess = get().simSession;
      if (!sess) return;
      const res = sess.send(eventName);
      if (!res.transitioned) {
        get().showToast(`事件「${eventName}」未满足条件，请先开启底部条件开关`);
        return;
      }
      set({ simActiveUid: sess.currentStateUid(), simTrace: sess.getTrace() });
    },

    toggleSimGuard: (guardName) => {
      const sess = get().simSession;
      if (!sess) return;
      const cur = sess.getGuards();
      sess.setGuard(guardName, !cur[guardName]);
      set({ simGuards: sess.getGuards() });
    },

    openCommentPopover: (anchor, title, x, y) => {
      set({ commentPopover: { anchor, title, x, y } });
    },

    closeCommentPopover: () => set({ commentPopover: null }),

    addComment: (anchor, body, watchTag) => {
      const doc = get().stateDoc;
      if (!doc || body.trim() === '') return;
      const next = addStudioComment(doc, {
        anchor,
        author: 'human',
        body,
        createdAt: new Date().toISOString(),
        ...(watchTag !== undefined && watchTag.trim() !== '' ? { watchTag: watchTag.trim() } : {}),
      });
      set({ stateDoc: next });
      scheduleStateSave();
    },

    setCommentWatchTag: (commentId, watchTag) => {
      const doc = get().stateDoc;
      if (!doc) return;
      set({
        stateDoc: setStudioCommentWatchTag(doc, commentId, watchTag, new Date().toISOString()),
      });
      scheduleStateSave();
    },

    togglePromptInclude: (commentId) => {
      const cur = get().promptIncludeIds;
      set({
        promptIncludeIds: cur.includes(commentId)
          ? cur.filter((id) => id !== commentId)
          : [...cur, commentId],
      });
    },

    editComment: (commentId, body) => {
      const doc = get().stateDoc;
      if (!doc || body.trim() === '') return;
      const next = editStudioComment(doc, commentId, {
        body,
        updatedAt: new Date().toISOString(),
      });
      set({ stateDoc: next });
      scheduleStateSave();
    },

    resolveComment: (commentId) => {
      const doc = get().stateDoc;
      if (!doc) return;
      set({ stateDoc: resolveStudioComment(doc, commentId, new Date().toISOString()) });
      scheduleStateSave();
    },

    reopenComment: (commentId) => {
      const doc = get().stateDoc;
      if (!doc) return;
      set({ stateDoc: reopenStudioComment(doc, commentId, new Date().toISOString()) });
      scheduleStateSave();
    },

    deleteComment: (commentId) => {
      const doc = get().stateDoc;
      if (!doc) return;
      set({ stateDoc: deleteStudioComment(doc, commentId, new Date().toISOString()) });
      scheduleStateSave();
    },

    updateDocDraft: (capId, nextText, changeKind) => {
      const s = get();
      const doc = s.stateDoc;
      const detail = s.specDetails[capId];
      if (!doc || !detail) return;
      const nextDoc: StudioStateDoc = {
        ...doc,
        docDrafts: {
          ...doc.docDrafts,
          [capId]: {
            sourceFile: detail.file,
            baseHash: detail.baseHash,
            currentText: nextText,
            changeKind,
          },
        },
      };
      set({ stateDoc: nextDoc });
      scheduleStateSave();
    },

    openPromptWorkbench: (title, subtitle, body) => {
      set({ promptModal: { title, subtitle, body, fullscreen: false } });
    },

    closePromptWorkbench: () => set({ promptModal: null }),

    togglePromptFullscreen: () => {
      const pm = get().promptModal;
      if (!pm) return;
      set({ promptModal: { ...pm, fullscreen: !pm.fullscreen } });
    },

    buildNegotiationPrompt: (machineKey, commentIds) => {
      const s = get();
      const doc = s.stateDoc;
      const ws = s.activeWorkspace;
      if (!doc || !ws) return '';
      const resolve = (key: string) =>
        doc.machines[key]?.current ?? doc.machines[key]?.baseline ?? null;
      const targetKeys = machineKey
        ? getSubtreeMachineIds(machineKey, resolve)
        : Object.keys(doc.machines);
      const subtreeText = machineKey ? buildSubtreeDiffText(machineKey, doc.machines) : '';
      const diffBlocks: string[] = [];
      if (subtreeText !== '') {
        diffBlocks.push(`\`\`\`diff\n${subtreeText}\n\`\`\``);
      }
      for (const mk of targetKeys) {
        if (machineKey && subtreeText !== '') break;
        const draft = doc.machines[mk];
        if (!draft) continue;
        const diff = computeMachineDiff(draft);
        if (!diff.hasChanges) continue;
        const diags = draft.current ? validateMachineGraph(draft.current) : [];
        const lintNote =
          diags.length > 0
            ? `\n门禁提醒：${diags.map((d) => `[${d.code}] ${d.message}`).join('；')}`
            : '\n门禁状态：E1–E4 / W1–W2 全绿';
        diffBlocks.push(
          `### ${mk} (${draft.sourceFile})\n\`\`\`diff\n${formatSemanticDiff(diff, draft)}\n\`\`\`${lintNote}`,
        );
      }
      const macroDraftLines = s.macroDraftNotes.map((n) => `- [全景结构草稿意图] ${n}`);
      const selected = commentIds ?? get().promptIncludeIds;
      const subtreeIds = new Set(targetKeys);
      const openComments = doc.comments.filter((c) => {
        if (c.status !== 'open') return false;
        if (selected.length === 0) {
          if (!machineKey) return true;
          if (
            c.anchor.kind === 'state' ||
            c.anchor.kind === 'edge' ||
            c.anchor.kind === 'machine'
          ) {
            return subtreeIds.has(c.anchor.machineKey);
          }
          return true;
        }
        return selected.includes(c.id);
      });
      const commentLines = openComments.map((c) => {
        const loc =
          c.anchor.kind === 'state'
            ? `${c.anchor.machineKey} · 节点(${c.anchor.stateUid})`
            : c.anchor.kind === 'edge'
              ? `${c.anchor.machineKey} · 连线(${c.anchor.edgeUid})`
              : c.anchor.kind === 'machine'
                ? c.anchor.machineKey
                : c.anchor.kind === 'forest'
                  ? `主视图 · ${c.anchor.capability}`
                  : c.anchor.kind === 'macro-edge'
                    ? `主视图连线(${c.anchor.edgeId})`
                    : `${c.anchor.capability}${c.anchor.reqId ? ` · ${c.anchor.reqId}` : ''}`;
        return `- [定位: ${loc}] ${c.body}`;
      });
      return [
        `# Studio 规格调整请求 · ${ws.repo} (${ws.branch})`,
        '',
        `- 草稿 ID: \`${doc.id}\``,
        `- 工作区: \`${ws.wsKey}\``,
        '',
        '## 1. 语义变更摘要',
        diffBlocks.length > 0
          ? diffBlocks.join('\n\n')
          : '- 暂无状态机净差异，请结合下方全景结构草稿与锚定评论处理。',
        ...(macroDraftLines.length > 0
          ? ['', '## 1.5 全景结构草稿意图（经提案/特性分支落盘）', ...macroDraftLines]
          : []),
        '',
        '## 2. 未解决评论',
        commentLines.length > 0 ? commentLines.join('\n') : '- 无',
        '',
        '## 3. 执行与回执指令',
        `1. 先运行 \`llman-sdd studio diff ${doc.id}\` 与 \`llman-sdd studio validate ${doc.id}\` 核验变更；`,
        `2. 若需反提案，请调用 \`llman-sdd studio revise ${doc.id}\` 回推建议层（不要直接覆盖人类草稿）；`,
        `3. 同步更新规格、实现与测试并确保门禁全绿。`,
      ].join('\n');
    },

    enterFileSync: async () => {
      get().flushPropertyDraft();
      const s = get();
      if (!s.stateDoc || !s.activeWorkspace || s.staleFiles.length === 0) {
        set({ syncItems: [], syncPicks: {}, syncPanelOpen: false });
        return;
      }
      if (resolvingStale || s.syncItems.length > 0) return;
      const staleKey = staleGenerationKey(s.staleFiles);
      if (alreadyResolvedStaleGeneration(autoResolvedStaleKey, s.staleFiles)) return;
      resolvingStale = true;
      try {
        const preview = await studioApi.syncPreview(s.stateDoc.id, s.activeWorkspace.wsKey);
        const policy = staleHashPolicy(s.pageCanvasEdited, preview.items.length > 0);
        if (policy === 'silent-hash' || policy === 'take-file') {
          const picks: Record<string, SyncPick> = {};
          if (policy === 'take-file') {
            for (const item of preview.items) picks[item.id] = 'theirs';
          }
          const res = await studioApi.syncApply(s.stateDoc.id, picks, s.activeWorkspace.wsKey);
          autoResolvedStaleKey = staleKey;
          set({
            stateDoc: res.doc,
            syncedRevision: res.doc.revision ?? s.syncedRevision,
            dirtyState: false,
            syncItems: [],
            syncPicks: {},
            syncPanelOpen: false,
            syncFocusItemId: null,
            staleFiles: [],
            ...(policy === 'take-file' ? { toastMsg: SYNC_COPY.usedFile } : {}),
          });
          return;
        }
        let next = s.stateDoc;
        const now = new Date().toISOString();
        for (const [mk, draft] of Object.entries(next.machines)) {
          if (s.staleFiles.includes(draft.sourceFile)) {
            next = snapshotBeforeSync(next, mk, now);
          }
        }
        if (next !== s.stateDoc) {
          set({ stateDoc: next, dirtyState: true });
          await get().flushPendingSaves();
        }
        const picks: Record<string, SyncPick> = {};
        for (const item of preview.items) {
          if (item.defaultPick) picks[item.id] = item.defaultPick;
        }
        set({
          syncItems: preview.items,
          syncPicks: picks,
          staleFiles: preview.staleFiles,
          syncPanelOpen: preview.items.length > 0,
        });
      } catch {
        set({ toastMsg: SYNC_COPY.banner });
      } finally {
        resolvingStale = false;
      }
    },

    setSyncPick: (itemId, pick) => {
      set({ syncPicks: { ...get().syncPicks, [itemId]: pick } });
    },

    bulkSyncPick: (pick) => {
      const picks: Record<string, SyncPick> = { ...get().syncPicks };
      for (const item of get().syncItems) {
        picks[item.id] = pick;
      }
      set({ syncPicks: picks });
    },

    setSyncPanelOpen: (syncPanelOpen) => set({ syncPanelOpen }),
    setSyncFocusItemId: (syncFocusItemId) => set({ syncFocusItemId }),

    confirmSyncApply: async () => {
      const s = get();
      if (!s.stateDoc || !s.activeWorkspace) return;
      try {
        const res = await studioApi.syncApply(s.stateDoc.id, s.syncPicks, s.activeWorkspace.wsKey);
        const blocked = res.blocked[0];
        if (blocked) {
          get().showToast(SYNC_COPY.sameThing);
          return;
        }
        set({
          stateDoc: res.doc,
          syncedRevision: res.doc.revision ?? s.syncedRevision,
          dirtyState: false,
          syncItems: [],
          syncPicks: {},
          syncPanelOpen: false,
          syncFocusItemId: null,
          staleFiles: [],
        });
      } catch (error) {
        get().showToast(error instanceof Error ? error.message : '同步失败');
      }
    },

    ingestSseActivity: (ev) => {
      const s = get();
      if (!s.activeWorkspace) return;
      const events = [...s.activityEvents, ev].slice(-40);
      set({
        activityEvents: events,
        activityItems: foldStudioActivity(events, s.activeWorkspace.wsKey, s.stateDoc),
      });
    },

    setActivityOpen: (activityOpen) => set({ activityOpen }),
    setChangeScopeMode: (changeScopeMode) => {
      const cur = get();
      if (changeScopeMode === 'changed') {
        const autoIds = computeAutoExpandedSpecIds(cur.specs, cur.changeScope);
        set({
          changeScopeMode,
          ...(autoIds.length > 0
            ? { expandedSpecIds: new Set([...cur.expandedSpecIds, ...autoIds]) }
            : {}),
        });
      } else {
        set({ changeScopeMode });
      }
    },
    setChangeScopeRelatedMode: (changeScopeRelatedMode) => set({ changeScopeRelatedMode }),
    toggleBranchCompare: () =>
      set((s) => {
        const next = !s.branchComparing;
        return {
          branchComparing: next,
          ...(next ? { worldlineComparing: false, worldlineCompareAId: null } : {}),
        };
      }),
    setBranchComparing: (branchComparing) =>
      set({
        branchComparing,
        ...(branchComparing ? { worldlineComparing: false, worldlineCompareAId: null } : {}),
      }),

    setSkin: (skin) => {
      if (typeof document !== 'undefined') document.documentElement.dataset.skin = skin;
      set({ skin });
    },

    setEdgePreset: (edgePreset) => set({ edgePreset }),
    setMacroMaxCols: (macroMaxCols) => set({ macroMaxCols, macroSessionPositions: {} }),
    setMacroDomainLayout: (macroDomainLayout) =>
      set({ macroDomainLayout, macroSessionPositions: {} }),
    setMacroEdgeMode: (macroEdgeMode) => set({ macroEdgeMode }),
    setMachineLayoutDirection: (machineKey, direction) => {
      const s = get();
      const prevPref = s.machineLayoutPrefs[machineKey] ?? {
        direction: 'LR' as MachineLayoutDirection,
        maxNodesPerLine: null as MachineMaxPerLine,
      };
      const nextPref: MachineLayoutPref = { ...prevPref, direction };
      set({
        machineLayoutPrefs: { ...s.machineLayoutPrefs, [machineKey]: nextPref },
      });
      const machine = s.stateDoc?.machines[machineKey]?.current;
      if (machine) {
        const nextPositions = computeMachineLayout(machine, nextPref);
        get().patchLayoutSessionPositions(machineKey, nextPositions);
      }
    },
    setMachineMaxPerLine: (machineKey, maxNodesPerLine) => {
      const s = get();
      const prevPref = s.machineLayoutPrefs[machineKey] ?? {
        direction: 'LR' as MachineLayoutDirection,
        maxNodesPerLine: null as MachineMaxPerLine,
      };
      const nextPref: MachineLayoutPref = { ...prevPref, maxNodesPerLine };
      set({
        machineLayoutPrefs: { ...s.machineLayoutPrefs, [machineKey]: nextPref },
      });
      const machine = s.stateDoc?.machines[machineKey]?.current;
      if (machine) {
        const nextPositions = computeMachineLayout(machine, nextPref);
        get().patchLayoutSessionPositions(machineKey, nextPositions);
      }
    },
    setShowMinimap: (showMinimap) => set({ showMinimap }),
    setShowLegend: (showLegend) => set({ showLegend }),
    toggleLegendKind: (kind) => {
      set({ legendKindFilter: toggleLegendKindFilter(get().legendKindFilter, kind) });
    },
    soloLegendKind: (kind) => {
      set({ legendKindFilter: soloLegendKindFilter(get().legendKindFilter, kind) });
    },
    resetLegendKindFilter: () => {
      set({ legendKindFilter: new Set(ALL_LEGEND_KINDS) });
    },
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setDagPanelOpen: (dagPanelOpen) => set({ dagPanelOpen }),
    setDagFullscreen: (dagFullscreen) => set({ dagFullscreen }),
    setCmdkOpen: (cmdkOpen) => set({ cmdkOpen }),
    setPanelFindOpen: (panelFindOpen) =>
      set((s) => ({
        panelFindOpen,
        ...(panelFindOpen
          ? {}
          : {
              panelFindMatchIds: [],
              panelFindActiveId: null,
              panelFindEdgeMatchIds: [],
              panelFindActiveEdgeId: null,
            }),
        panelFindQuery: panelFindOpen ? s.panelFindQuery : '',
      })),
    setPanelFindQuery: (panelFindQuery) => set({ panelFindQuery }),
    setPanelFindMatches: (
      panelFindMatchIds,
      panelFindActiveId,
      panelFindEdgeMatchIds = [],
      panelFindActiveEdgeId = null,
    ) =>
      set({
        panelFindMatchIds,
        panelFindActiveId,
        panelFindEdgeMatchIds,
        panelFindActiveEdgeId,
      }),
    openSearchHit: (hit) => {
      const s = get();
      if (hit.machineKey) {
        s.openMachineTab(hit.machineKey, hit.capId);
        if (hit.targetKind === 'state' || hit.targetKind === 'edge') {
          s.setFocusStateUid(hit.targetId);
        }
        return;
      }
      const sp = s.specs.find((item) => item.id === hit.capId);
      if (sp) {
        void s.openSpecTab(sp);
      }
    },
    setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
    startTour: () => set({ tourStep: 0, settingsOpen: false }),
    stepTour: (delta) =>
      set((s) => {
        if (s.tourStep === null) return s;
        const next = Math.max(0, Math.min(5, s.tourStep + delta));
        return { tourStep: next };
      }),
    closeTour: () => set({ tourStep: null }),
    setSaveModalOpen: (saveModalOpen) => set({ saveModalOpen }),
    setSharePopoverOpen: (sharePopoverOpen) => set({ sharePopoverOpen }),
    setShowTips: (showTips) => set({ showTips }),
    stepTip: (delta) => set((s) => ({ tipIdx: (s.tipIdx + delta + 4) % 4 })),

    showToast: (msg) => {
      set({ toastMsg: msg });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => set({ toastMsg: null }), 2600);
    },

    getDiagnosticsForMachine: (machineKey) => {
      const machine = get().stateDoc?.machines[machineKey]?.current;
      return machine ? validateMachineGraph(machine) : [];
    },

    getActiveMachineKey: () => {
      const s = get();
      if (s.nestStack.length > 0) return s.nestStack[s.nestStack.length - 1]!.machineKey;
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      return tab?.kind === 'machine' ? tab.targetId : null;
    },
  };
});

useStudioStore.subscribe((state, prev) => {
  if (!state.activeWorkspace) {
    lastRenderedUrl = null;
    return;
  }
  if (state.loading) return;
  if (
    state.tabs !== prev.tabs ||
    state.activeTabId !== prev.activeTabId ||
    state.nestStack !== prev.nestStack ||
    state.skin !== prev.skin ||
    state.edgePreset !== prev.edgePreset ||
    state.macroMaxCols !== prev.macroMaxCols ||
    state.macroDomainLayout !== prev.macroDomainLayout ||
    state.macroEdgeMode !== prev.macroEdgeMode ||
    state.machineLayoutPrefs !== prev.machineLayoutPrefs ||
    state.showMinimap !== prev.showMinimap ||
    state.showLegend !== prev.showLegend ||
    state.collapsedGroups !== prev.collapsedGroups ||
    state.ungroupedDomains !== prev.ungroupedDomains ||
    state.expandedSpecIds !== prev.expandedSpecIds ||
    state.viewports !== prev.viewports
  ) {
    savePersistedUiSession(state);
  }
});

export function nextStateUid(machine: StudioMachineIR): string {
  return nextPrefixedUid(
    's',
    machine.states.map((s) => s.uid),
  );
}

export function nextEdgeUid(machine: StudioMachineIR): string {
  return nextPrefixedUid(
    'e',
    machine.transitions.map((t) => t.uid),
  );
}
