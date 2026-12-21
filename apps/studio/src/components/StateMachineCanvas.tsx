/**
 * Unified @xyflow/react Canvas (Demo P0+P1 Craft Parity):
 * - Main View: Exclusive Domain Group containers (Axiom 5, collapse/expand/ungroup), compact Spec Cards
 *   with 4 semantic type color wells, color-coded hardness pills, hover-only 进入 Tab, sticky notes
 * - Machine / Flow View: Box-in-Box Boundary Frame + Upstream/Downstream Portal Ghost Pills,
 *   distinct Init/Normal/Terminal/Gateway nodes, onConnect port wiring, onConnectEnd drag-empty
 *   dialect radial spawn, double-click/Enter floating inline editors (zero window.prompt),
 *   Tab quick-create downstream, Delete delete, 1:1 live Worldline red/green diff overlay
 * - Concentric Radial Pie Menu across all 6 right-click contexts
 * - Obstacle-aware corridor edge routing, self-loop arc, parallel edge spread, draggable edge bends
 */
import {
  computeCrossForestBridges,
  computeWorldlineOverlayDiff,
  type EdgeBendOffset,
  type ForestEdgeEvidence,
  type SemanticAnchor,
  type SpecGraphItem,
  type SpecIndexItem,
  nestLevelLabel,
  type StudioMachineIR,
} from '@llman-sdd/core/studio';
import {
  applyNodeChanges,
  Background,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useInternalNode,
  useReactFlow,
  useStore as useRfStore,
  useStoreApi,
  useUpdateNodeInternals,
  useViewport,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from '@xyflow/react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  CircleDot,
  Diamond,
  Eye,
  ExternalLink,
  FileText,
  Flag,
  Folder,
  GitBranch,
  GitMerge,
  Layers,
  Maximize2,
  MessageSquare,
  Minimize2,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  StickyNote,
  Table2,
  Target,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { flushSync } from 'react-dom';

import {
  computeDriftCalibrationOverlay,
  getPendingDriftProposals,
} from '../drift/reconcileOverlay.ts';
import { STUDIO_CONTRAST_PALETTES } from '../ergonomics/contrast.ts';
import { checkDoubleClick } from '../ergonomics/doubleClick.ts';
import { startDragSession } from '../ergonomics/dragSession.ts';
import {
  alignSelectedNodes,
  distributeSelectedNodes,
  nudgeCoord,
  tidySelectedGrid,
  type AlignMode,
  type DistributeAxis,
  type NodeBoxInput,
} from '../ergonomics/layoutTidy.ts';
import {
  edgeStrokeForKind,
  formatTransitionLabel,
  nodeVisualColors,
  nodeVisualIcon,
  resolveNodeVisualRole,
} from '../graph/irVisual.ts';
import {
  divePillLabel,
  machineCanvasViewKey,
  nestFrameCrumbItems,
  nestGroupFrameRect,
  nestStepDisplayLabel,
  type NestFrameCrumbItem,
} from '../nest/chrome.ts';
import { getParentNestContext } from '../nest/parentContext.ts';
import { hasSubtreeChanges } from '../nest/subtree.ts';
import { projectMacroSpecsForChangeScope } from '../routing/changeScopeView.ts';
import {
  buildExclusiveDomainGroupsWithManual,
  computeFocusAdjacencySet,
  computeOneHopExternalCaps,
  extractPortalEvidence,
  layoutMainViewWithGroups,
  type GroupTone,
} from '../routing/domainGroups.ts';
import {
  pickMachineEdgeInkColor,
  routeMachineEdgesBatch,
  type MachinePortSlot,
} from '../routing/machineEdgeRouter.ts';
import {
  computeMachineAdjacencyFocus,
  type MachineAltFocusTarget,
  resolveGraphVisualState,
} from '../routing/machineFocus.ts';
import {
  computeMachineLayout,
  type MachineLayoutDirection,
  type MachineLayoutOptions,
} from '../routing/machineLayout.ts';
import {
  assignMacroEdgePorts,
  computeExpandedCapabilityLayout,
  formatKindBreakdown,
  isExpandableMultiGraph,
  specMatchesLegendFilter,
  type ArtifactKind,
  type CardSide,
  type MacroPortSlot,
  type MacroRect,
} from '../routing/multiGraph.ts';
import {
  estimateEdgeLabelWidth,
  officialPathHitSamples,
  resolveLabelPosition,
  routeMacroEdgesBatch,
  routeObstacleAwareEdge,
  type RectBox,
} from '../routing/obstacleRouter.ts';
import {
  type PanelFindState,
  resolvePanelFindState,
  splitHighlightSegments,
} from '../routing/panelFindHighlight.ts';
import { canvasGraphKind, marqueeOverlaps, specOpensOnGraphCanvas } from '../routing/specOpen.ts';
import { markStudioCanvasPointerBusy, useStudioStore } from '../store/studioStore.ts';
import { computeSyncCanvasOverlay } from '../sync/overlay.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { RadialMenu, type RadialMenuItem } from './RadialMenu.tsx';

interface DomainGroupNodeData extends Record<string, unknown> {
  groupId: string;
  title: string;
  tone: GroupTone;
  memberIds: string[];
  width: number;
  height: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onUngroup: () => void;
  onCreateTab: () => void;
}

interface SpecNodeData extends Record<string, unknown> {
  spec: SpecIndexItem;
  commentCount: number;
  dimmed?: boolean;
  externalHop?: boolean;
  changeStatus?: 'added' | 'modified' | 'deleted';
  hasUncommitted?: boolean;
  isRelatedSpec?: boolean;
  activeKinds?: ReadonlySet<ArtifactKind>;
  connectedSides?: ReadonlySet<CardSide>;
  portSlots?: readonly MacroPortSlot[];
  findState?: PanelFindState;
  findQuery?: string;
  onOpen: () => void;
  onToggleExpand?: () => void;
  onComment: (x: number, y: number) => void;
}

interface CapabilityContainerNodeData extends Record<string, unknown> {
  spec: SpecIndexItem;
  width: number;
  height: number;
  commentCount: number;
  activeKinds?: ReadonlySet<ArtifactKind>;
  connectedSides?: ReadonlySet<CardSide>;
  portSlots?: readonly MacroPortSlot[];
  footerDocItem?: SpecGraphItem;
  footerDocChangeStatus?: 'added' | 'modified' | 'deleted';
  findState?: PanelFindState;
  findQuery?: string;
  onCollapse: () => void;
  onOpenDoc: () => void;
  onComment: (x: number, y: number) => void;
}

interface SubGraphCardNodeData extends Record<string, unknown> {
  item: SpecGraphItem;
  capTitle: string;
  dimmed?: boolean;
  changeStatus?: 'added' | 'modified' | 'deleted';
  onOpen: () => void;
}

interface StickyNoteNodeData extends Record<string, unknown> {
  id: string;
  text: string;
  onChange: (text: string) => void;
  onDelete: () => void;
}

interface MachineBoundaryNodeData extends Record<string, unknown> {
  title: string;
  file: string;
  width: number;
  height: number;
  nested: boolean;
  hostName?: string;
}

interface ParentContextFrameNodeData extends Record<string, unknown> {
  width: number;
  height: number;
  levelLabel?: string;
  crumbs: NestFrameCrumbItem[];
  onJumpOut: () => void;
  onJumpToLevel: (idx: number) => void;
}

interface PortalPillNodeData extends Record<string, unknown> {
  direction: 'upstream' | 'downstream';
  capId: string;
  label: string;
  edgeLabel?: string;
  parentCtx?: boolean;
  accentColor?: string;
  hovered?: boolean;
  selected?: boolean;
  onSelect?: (altKey: boolean) => void;
  onPreview: (anchorEl: HTMLElement) => void;
  onReturn?: () => void;
}

interface StateNodeData extends Record<string, unknown> {
  uid: string;
  label: string;
  initial: boolean;
  terminal: boolean;
  nodeKind?: string;
  nestKey?: string;
  visualRole: ReturnType<typeof resolveNodeVisualRole>;
  diffBadge?: 'added' | 'changed' | 'removed';
  simActive: boolean;
  hasError: boolean;
  commentCount: number;
  focused: boolean;
  hovered?: boolean;
  findState?: PanelFindState;
  findQuery?: string;
  syncPulse?: 'ours' | 'theirs' | 'focus';
  onDive?: () => void;
  onTogglePeek?: () => void;
  peekOpen?: boolean;
  subtreeDirty?: boolean;
  diveLabel?: string;
  diveGraphKind?: 'machine' | 'flow';
  peekSvg?: string;
  layoutDirection?: MachineLayoutDirection;
  portSlots?: readonly MachinePortSlot[];
  onInlineEdit: (x: number, y: number) => void;
}

const edgeLabelRects = new Map<string, RectBox>();

interface ObstacleEdgeData extends Record<string, unknown> {
  label: string;
  dPath: string;
  lx: number;
  ly: number;
  stroke: string;
  dashed?: boolean;
  machineKey?: string;
  edgeUid?: string;
  bendOffset?: EdgeBendOffset;
  /** Vertical lane offset so reverse/parallel edges never stack labels on the same point. */
  labelLane?: number;
  /** Corridor lane separation offset (px) to prevent stacked macro edges. */
  laneOffset?: number;
  /** Softened resting stroke for main-view hover-highlight mode. */
  quiet?: boolean;
  /** Hide static label pill at rest until hovered or selected. */
  hideLabelAtRest?: boolean;
  /** 1-hop hover highlight state. */
  hovered?: boolean;
  findState?: PanelFindState;
  findQuery?: string;
  /** Dimming opacity applied jointly to edge path and portaled label pill during hover focus. */
  dimOpacity?: number;
  /** Syncs hover state when the pointer enters or leaves the portaled edge label pill. */
  onHoverChange?: (edgeId: string, hovered: boolean) => void;
  /** Precomputed batch Hanan Grid orthogonal route + deterministic on-path label. */
  precomputed?: boolean;
  /** Compact display label when full label is shortened in congested corridors. */
  displayLabel?: string;
  /** True when this transition returns to an earlier rank along flow direction. */
  isBackEdge?: boolean;
  /** Architectural ink accent paired between edge stroke and label pill. */
  accentColor?: string;
  /** Shared bus group id when 2+ back-edges target the same state with the same event. */
  busGroupId?: string;
  simClickable?: boolean;
  syncPulse?: 'ours' | 'theirs' | 'focus';
  focused?: boolean;
  onSimClick?: () => void;
  onBendDrag?: (next: EdgeBendOffset) => void;
  onDoubleClick?: (x: number, y: number) => void;
  onSelect?: (altKey?: boolean) => void;
  onContextMenu?: (x: number, y: number) => void;
}

const KIND_LABELS: Record<SpecIndexItem['kind'], string> = {
  machine: '状态机',
  flow: '流程图',
  decision: '决策表',
  doc: '规则',
  composite: '组',
};

const ARTIFACT_COLOR_VAR: Record<ArtifactKind, string> = {
  machine: 'var(--t-machine)',
  flow: 'var(--t-flow)',
  decision: 'var(--t-decision)',
  doc: 'var(--t-doc)',
};

const HARDNESS_LABELS: Record<SpecIndexItem['hardness'], string> = {
  formal: '形式化',
  'drift-guarded': '防漂移',
  tested: '已绑测试',
  doc: '仅文档',
};

function DomainGroupNode({ data }: NodeProps<Node<DomainGroupNodeData>>) {
  if (data.collapsed) {
    return (
      <div
        className="studio-float rounded-xl p-3.5 w-[276px] border-[1.5px]"
        style={{
          borderColor:
            data.tone === 'teal'
              ? 'var(--t-machine)'
              : data.tone === 'blue'
                ? 'var(--t-decision)'
                : data.tone === 'violet'
                  ? 'var(--t-flow)'
                  : 'var(--t-doc)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-xs">
            <Folder size={13} />
            <span>{data.title}</span>
            <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {data.memberIds.length}
            </span>
          </div>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              title="在专属 Tab 中专注编辑此分组"
              onClick={data.onCreateTab}
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10.5px] cursor-pointer hover:bg-black/5"
              style={{ borderColor: 'var(--border)' }}
            >
              <ExternalLink size={10} />
              <span>Tab</span>
            </button>
            <button
              type="button"
              onClick={data.onToggleCollapse}
              className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10.5px] cursor-pointer hover:bg-black/5"
              style={{ borderColor: 'var(--border)' }}
            >
              <Maximize2 size={10} />
              <span>展开</span>
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1 mt-2.5">
          {data.memberIds.map((id) => (
            <span
              key={id}
              className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
              style={{
                background: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {id}
            </span>
          ))}
        </div>
      </div>
    );
  }

  const toneAccent =
    data.tone === 'teal'
      ? 'var(--group-teal-bd)'
      : data.tone === 'blue'
        ? 'var(--group-blue-bd)'
        : data.tone === 'amber'
          ? 'var(--group-amber-bd)'
          : 'var(--group-violet-bd)';
  return (
    <div
      data-group-members={data.memberIds.join(',')}
      className={`group-frame tone-${data.tone} relative pointer-events-none`}
      style={{ width: data.width, height: data.height }}
    >
      <div
        className="domain-group-header absolute left-3 -top-[14px] pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs select-none transition-all"
        style={{
          background: 'var(--surface)',
          borderColor: 'var(--border)',
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
        }}
      >
        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: toneAccent }} />
        <span
          className="domain-group-title font-semibold text-[11.5px] tracking-tight"
          style={{ color: 'var(--ink)' }}
        >
          {data.title}
        </span>
        <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {data.memberIds.length}
        </span>
        <div className="domain-group-actions inline-flex items-center gap-0.5 ml-0.5">
          <button
            type="button"
            title="在专属 Tab 中专注编辑此分组"
            onClick={data.onCreateTab}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ExternalLink size={10} />
            <span>Tab</span>
          </button>
          <button
            type="button"
            title="折叠为聚合卡"
            onClick={data.onToggleCollapse}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Minimize2 size={10} />
          </button>
          <button
            type="button"
            title="解散视觉分组"
            onClick={data.onUngroup}
            className="p-1 rounded hover:bg-red-50 hover:text-red-600 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={10} />
          </button>
        </div>
      </div>
    </div>
  );
}

function MacroCardHandles({
  connectedSides,
  portSlots,
}: {
  connectedSides?: ReadonlySet<CardSide>;
  portSlots?: readonly MacroPortSlot[];
}) {
  const passiveStyle = { pointerEvents: 'none' as const, opacity: 0 };
  const multiSides = new Set<CardSide>(portSlots?.map((s) => s.side) ?? []);
  const posOf = (side: CardSide): Position =>
    side === 'left'
      ? Position.Left
      : side === 'right'
        ? Position.Right
        : side === 'top'
          ? Position.Top
          : Position.Bottom;

  return (
    <>
      <Handle
        id="left-target"
        type="target"
        position={Position.Left}
        className="studio-port studio-macro-port"
        data-connected={connectedSides?.has('left') && !multiSides.has('left') ? 'true' : 'false'}
      />
      <Handle
        id="left-source"
        type="source"
        position={Position.Left}
        className="studio-port"
        style={passiveStyle}
      />
      <Handle
        id="right-source"
        type="source"
        position={Position.Right}
        className="studio-port studio-macro-port"
        data-connected={connectedSides?.has('right') && !multiSides.has('right') ? 'true' : 'false'}
      />
      <Handle
        id="right-target"
        type="target"
        position={Position.Right}
        className="studio-port"
        style={passiveStyle}
      />
      <Handle
        id="top-target"
        type="target"
        position={Position.Top}
        className="studio-port studio-macro-port"
        data-connected={connectedSides?.has('top') && !multiSides.has('top') ? 'true' : 'false'}
      />
      <Handle
        id="top-source"
        type="source"
        position={Position.Top}
        className="studio-port"
        style={passiveStyle}
      />
      <Handle
        id="bottom-source"
        type="source"
        position={Position.Bottom}
        className="studio-port studio-macro-port"
        data-connected={
          connectedSides?.has('bottom') && !multiSides.has('bottom') ? 'true' : 'false'
        }
      />
      <Handle
        id="bottom-target"
        type="target"
        position={Position.Bottom}
        className="studio-port"
        style={passiveStyle}
      />
      {portSlots?.map((slot) => (
        <Handle
          key={slot.handleId}
          id={slot.handleId}
          type={slot.role}
          position={posOf(slot.side)}
          className="studio-port studio-macro-port"
          data-connected="true"
          style={
            slot.side === 'left' || slot.side === 'right'
              ? { top: `${String(slot.offsetPct)}%`, pointerEvents: 'none' }
              : { left: `${String(slot.offsetPct)}%`, pointerEvents: 'none' }
          }
        />
      ))}
    </>
  );
}

function HighlightedText({
  text,
  query,
  active,
}: {
  text: string;
  query?: string;
  active?: boolean;
}) {
  if (!query || !query.trim()) return <>{text}</>;
  const segments = splitHighlightSegments(text, query);
  if (segments.length === 1 && !segments[0]?.matched) return <>{text}</>;
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            data-find-mark="true"
            className={`studio-find-mark ${active ? 'studio-find-mark-active' : ''}`}
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function SpecCardNode({ data, selected }: NodeProps<Node<SpecNodeData>>) {
  const {
    spec,
    commentCount,
    changeStatus,
    hasUncommitted,
    isRelatedSpec,
    activeKinds,
    findState,
    findQuery,
    onOpen,
    onToggleExpand,
    onComment,
  } = data;
  const expandable = isExpandableMultiGraph(spec);
  const breakdown = formatKindBreakdown(spec);
  const isGroupCard = expandable || spec.kind === 'composite';
  const Icon = isGroupCard
    ? Layers
    : spec.kind === 'machine'
      ? Workflow
      : spec.kind === 'flow'
        ? GitMerge
        : spec.kind === 'decision'
          ? Table2
          : FileText;
  const iconBoxClass = isGroupCard ? 'group' : spec.kind;
  const totalBreakdown = breakdown.reduce((acc, c) => acc + c.count, 0);

  const changeAccent =
    changeStatus === 'added'
      ? 'var(--green)'
      : changeStatus === 'deleted'
        ? 'var(--red)'
        : changeStatus === 'modified'
          ? 'var(--amber)'
          : undefined;
  const isFindActive = findState === 'active';
  const isFindMatch = findState === 'match';
  const activeFindQuery = isFindActive || isFindMatch ? findQuery : undefined;
  return (
    <div
      onDoubleClick={(e) => {
        if (expandable && onToggleExpand) {
          e.stopPropagation();
          onToggleExpand();
        }
      }}
      data-find-state={findState && findState !== 'none' ? findState : undefined}
      className={`studio-card studio-spec-card relative overflow-hidden cursor-grab active:cursor-grabbing select-none ${selected ? 'is-selected' : ''}`}
      style={{
        width: 254,
        padding: '12px 13px',
        background: isFindActive
          ? 'var(--find-active-bg)'
          : isFindMatch
            ? 'var(--find-match-bg)'
            : undefined,
        borderColor: isFindActive
          ? 'var(--find-active-border)'
          : isFindMatch
            ? 'var(--find-match-border)'
            : selected
              ? 'var(--ink)'
              : undefined,
        borderLeft: changeAccent ? `3px solid ${changeAccent}` : undefined,
        borderStyle: isRelatedSpec ? 'dashed' : undefined,
        opacity: isRelatedSpec ? 0.8 : undefined,
        boxShadow: isFindActive
          ? '0 0 0 1px var(--find-active-border), 0 0 0 3.5px var(--find-active-ring), var(--shadow-float)'
          : isFindMatch
            ? '0 0 0 1px var(--find-match-border), 0 0 0 2.5px var(--find-match-ring), var(--shadow-card)'
            : selected
              ? '0 0 0 1px var(--ink), var(--shadow-float)'
              : undefined,
      }}
    >
      <MacroCardHandles connectedSides={data.connectedSides} portSlots={data.portSlots} />

      {isGroupCard && totalBreakdown > 0 && (
        <div
          className="composition-bar absolute top-0 left-0 right-0 h-[3px] flex gap-[1px]"
          aria-hidden="true"
        >
          {breakdown.map((chip) => {
            const matched = !activeKinds || activeKinds.has(chip.kind);
            return (
              <span
                key={chip.kind}
                style={{
                  flex: chip.count,
                  background: ARTIFACT_COLOR_VAR[chip.kind],
                  opacity: matched ? 0.85 : 0.16,
                  transition: 'opacity 0.15s ease',
                }}
              />
            );
          })}
        </div>
      )}

      {commentCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onComment(e.clientX, e.clientY);
          }}
          className="absolute -top-2 -right-2 min-w-[20px] h-5 px-1.5 rounded-md font-mono text-[10px] font-semibold flex items-center justify-center cursor-pointer"
          style={{ background: 'var(--ink)', color: '#ffffff' }}
          title="查看锚定评论"
        >
          {commentCount}
        </button>
      )}

      <div className="flex items-center gap-2.5 mb-2">
        <span className={`type-icon-box ${iconBoxClass} w-[30px] h-[30px]`}>
          <Icon size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="font-bold text-[13.5px] leading-tight truncate">
              <HighlightedText text={spec.title} query={activeFindQuery} active={isFindActive} />
            </div>
            {changeStatus && changeAccent && (
              <span
                className="shrink-0 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                style={{
                  background: 'var(--surface-subtle)',
                  color: changeAccent,
                  border: '1px solid var(--border)',
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: changeAccent }} />
                {changeStatus === 'added' ? '新增' : changeStatus === 'deleted' ? '已删' : '已改'}
              </span>
            )}
            {hasUncommitted && (
              <span
                className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                未提交
              </span>
            )}
            {isRelatedSpec && !changeStatus && (
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                style={{ background: 'var(--surface-subtle)', color: 'var(--text-muted)' }}
              >
                关联
              </span>
            )}
          </div>
          <div className="spec-card-meta flex items-center gap-1.5 mt-0.5">
            <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {isGroupCard
                ? `组 · ${spec.graphItems?.length ?? totalBreakdown} 项 · ${spec.ruleCount}r`
                : `${KIND_LABELS[spec.kind]} · ${spec.ruleCount}r`}
            </span>
            <span className={`hardness-pill ${spec.hardness}`}>
              {HARDNESS_LABELS[spec.hardness]}
            </span>
          </div>
        </div>
      </div>

      <div
        className="text-[12px] leading-relaxed studio-clamp-2 min-h-[36px] mb-2"
        style={{ color: 'var(--text-secondary)' }}
      >
        <HighlightedText text={spec.summary} query={activeFindQuery} active={isFindActive} />
      </div>

      {expandable && breakdown.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 mb-2">
          {breakdown.map((chip) => {
            const matched = !activeKinds || activeKinds.has(chip.kind);
            return (
              <span
                key={chip.kind}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-opacity"
                style={{
                  background: 'var(--surface-subtle)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)',
                  opacity: matched ? 1 : 0.32,
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: ARTIFACT_COLOR_VAR[chip.kind] }}
                />
                <span>{chip.count}</span>
                <span>{chip.label}</span>
              </span>
            );
          })}
        </div>
      )}

      <div
        className="flex items-center justify-between pt-2 border-t text-[10.5px]"
        style={{ borderColor: 'var(--surface-subtle)' }}
      >
        <span className="font-mono truncate max-w-[110px]" style={{ color: 'var(--text-muted)' }}>
          {spec.tags[0] ?? ''}
        </span>
        <div className="mini-act-row inline-flex items-center gap-1">
          {expandable && onToggleExpand && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand();
              }}
              className="nodrag inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors hover:bg-black/5"
              style={{
                borderColor: 'var(--border)',
                background: 'var(--surface-subtle)',
                color: 'var(--ink)',
              }}
              title="在主视图上展开此 capability 的全部子图与文档规则"
            >
              <Layers size={10} />
              <span>展开 ({spec.graphItems?.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            className="nodrag inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors hover:bg-[#14171f] hover:text-white hover:border-[#14171f]"
            style={{
              borderColor: 'var(--border)',
              background: 'var(--surface)',
              color: 'var(--text-secondary)',
            }}
          >
            <ExternalLink size={10} />
            <span>进入 Tab</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function CapabilityContainerNode({ data, selected }: NodeProps<Node<CapabilityContainerNodeData>>) {
  const {
    spec,
    width,
    height,
    commentCount,
    activeKinds,
    footerDocItem,
    footerDocChangeStatus,
    findState,
    findQuery,
    onCollapse,
    onOpenDoc,
    onComment,
  } = data;
  const breakdown = formatKindBreakdown(spec);
  const footerChangeColor =
    footerDocChangeStatus === 'added'
      ? 'var(--green)'
      : footerDocChangeStatus === 'deleted'
        ? 'var(--red)'
        : footerDocChangeStatus === 'modified'
          ? 'var(--amber)'
          : undefined;
  const isFindActive = findState === 'active';
  const isFindMatch = findState === 'match';
  const activeFindQuery = isFindActive || isFindMatch ? findQuery : undefined;
  return (
    <div
      data-find-state={findState && findState !== 'none' ? findState : undefined}
      className="cap-group-container relative rounded-[14px] border select-none flex flex-col justify-between"
      style={{
        width,
        height,
        background: isFindActive
          ? 'color-mix(in srgb, var(--find-active-bg) 52%, transparent)'
          : isFindMatch
            ? 'color-mix(in srgb, var(--find-match-bg) 38%, transparent)'
            : 'rgba(255, 255, 255, 0.14)',
        borderColor: isFindActive
          ? 'var(--find-active-border)'
          : isFindMatch
            ? 'var(--find-match-border)'
            : selected
              ? 'var(--ink)'
              : 'var(--border)',
        boxShadow: isFindActive
          ? '0 0 0 1px var(--find-active-border), 0 0 0 3.5px var(--find-active-ring), var(--shadow-float)'
          : isFindMatch
            ? '0 0 0 1px var(--find-match-border), 0 0 0 2.5px var(--find-match-ring), var(--shadow-card)'
            : selected
              ? '0 0 0 1px var(--ink), var(--shadow-float)'
              : '0 2px 10px rgba(15, 23, 42, 0.045)',
      }}
    >
      <MacroCardHandles connectedSides={data.connectedSides} portSlots={data.portSlots} />

      <div
        onDoubleClick={(e) => {
          e.stopPropagation();
          onCollapse();
        }}
        className="flex items-center justify-between gap-1.5 px-2.5 h-[32px] border-b rounded-t-[13px]"
        style={{
          borderColor: 'rgba(148, 163, 184, 0.22)',
          background: 'var(--surface)',
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCollapse();
            }}
            className="nodrag p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
            style={{ color: 'var(--text-muted)' }}
            title="原地收起此组（或双击顶栏）"
          >
            <ChevronDown size={13} />
          </button>
          <span
            className="cap-group-title font-bold text-[12px] truncate"
            style={{ color: 'var(--ink)' }}
            title={spec.title}
          >
            <HighlightedText text={spec.title} query={activeFindQuery} active={isFindActive} />
          </span>
          <div className="hidden sm:flex items-center gap-1 ml-0.5 shrink-0">
            {breakdown.map((chip) => {
              const matched = !activeKinds || activeKinds.has(chip.kind);
              return (
                <span
                  key={chip.kind}
                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-[9.5px] transition-opacity"
                  style={{
                    background: 'var(--surface-subtle)',
                    color: 'var(--text-secondary)',
                    opacity: matched ? 1 : 0.28,
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: ARTIFACT_COLOR_VAR[chip.kind] }}
                  />
                  <span>{chip.count}</span>
                </span>
              );
            })}
          </div>
        </div>
        <div className="cap-group-actions flex items-center gap-1 shrink-0">
          {commentCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onComment(e.clientX, e.clientY);
              }}
              className="nodrag rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold cursor-pointer"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              {commentCount}
            </button>
          )}
          {!footerDocItem && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDoc();
              }}
              className="cap-group-hover-doc nodrag inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer hover:bg-black/5"
              style={{
                borderColor: 'var(--border)',
                background: 'var(--surface)',
                color: 'var(--text-secondary)',
              }}
              title="打开该组完整规格文档"
            >
              <FileText size={10} />
              <span>全文</span>
            </button>
          )}
        </div>
      </div>

      {footerDocItem && (
        <button
          type="button"
          data-testid="cap-group-doc-footer"
          onClick={(e) => {
            e.stopPropagation();
            onOpenDoc();
          }}
          className="nodrag mx-2.5 mb-2 h-[28px] flex items-center justify-between gap-2 rounded-lg border px-2.5 text-[11px] cursor-pointer transition-colors hover:border-[#14171f]"
          style={{
            background: 'var(--surface)',
            borderColor: 'var(--border)',
            borderLeft: footerChangeColor ? `3px solid ${footerChangeColor}` : undefined,
            color: 'var(--text-secondary)',
          }}
          title="查看该组伴生文档规则"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span className="type-icon-box doc w-[18px] h-[18px] shrink-0">
              <FileText size={10} />
            </span>
            <span className="font-medium truncate" style={{ color: 'var(--ink)' }}>
              {footerDocItem.title}
            </span>
            <span className="font-mono text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
              {footerDocItem.ruleCount ?? 0} 条规则
            </span>
            {footerDocChangeStatus && footerChangeColor && (
              <span
                className="shrink-0 rounded px-1 py-0.5 text-[9px] font-medium"
                style={{
                  background: 'var(--surface-subtle)',
                  color: footerChangeColor,
                  border: '1px solid var(--border)',
                }}
              >
                {footerDocChangeStatus === 'added'
                  ? '新增'
                  : footerDocChangeStatus === 'deleted'
                    ? '已删'
                    : '已改'}
              </span>
            )}
          </span>
          <ArrowUpRight size={12} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
        </button>
      )}
    </div>
  );
}

function SubGraphCardNode({ data }: NodeProps<Node<SubGraphCardNodeData>>) {
  const { item, dimmed, changeStatus, onOpen } = data;
  const subChangeColor =
    changeStatus === 'added'
      ? 'var(--green)'
      : changeStatus === 'deleted'
        ? 'var(--red)'
        : changeStatus === 'modified'
          ? 'var(--amber)'
          : undefined;
  const Icon =
    item.kind === 'machine'
      ? Workflow
      : item.kind === 'flow'
        ? GitMerge
        : item.kind === 'decision'
          ? Table2
          : FileText;
  const isNested = (item.nestedBy?.length ?? 0) > 0;
  const metaText =
    item.kind === 'doc'
      ? `${item.ruleCount ?? 0} 条常规规则`
      : item.kind === 'decision'
        ? `${item.rowCount ?? 0} 条决策行`
        : `${item.stateCount ?? 0} 个节点`;

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="nodrag studio-card studio-sub-card relative flex flex-col justify-between rounded-xl border px-3 py-2 cursor-pointer transition-all hover:border-[#14171f]"
      style={{
        width: 240,
        height: 74,
        opacity: dimmed ? 0.28 : 1,
        background: 'var(--surface)',
        borderColor: 'var(--border)',
        borderLeft: subChangeColor ? `3px solid ${subChangeColor}` : undefined,
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="studio-port"
        style={{ opacity: isNested ? 1 : 0 }}
      />
      <Handle
        type="source"
        position={Position.Right}
        className="studio-port"
        style={{ opacity: (item.nests?.length ?? 0) > 0 ? 1 : 0 }}
      />

      <div className="flex items-center gap-2 min-w-0">
        <span className={`type-icon-box ${item.kind} w-[24px] h-[24px] shrink-0`}>
          <Icon size={12} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <div
              className="font-semibold text-[11.5px] leading-[1.25] studio-clamp-2 flex-1"
              style={{ color: 'var(--ink)' }}
              title={item.title}
            >
              {item.title}
            </div>
            {changeStatus && subChangeColor && (
              <span
                className="shrink-0 rounded px-1 py-0.5 text-[9px] font-medium"
                style={{
                  background: 'var(--surface-subtle)',
                  color: subChangeColor,
                  border: '1px solid var(--border)',
                }}
              >
                {changeStatus === 'added' ? '新增' : changeStatus === 'deleted' ? '已删' : '已改'}
              </span>
            )}
          </div>
          <div
            className="flex items-center gap-1.5 mt-0.5 font-mono text-[10px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{KIND_LABELS[item.kind]}</span>
            {item.reqId && <span>· @req:{item.reqId}</span>}
          </div>
        </div>
      </div>

      <div
        className="flex items-center justify-between text-[10px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>{metaText}</span>
        {isNested ? (
          <span
            className="rounded px-1.5 py-0.2 font-medium"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            子图
          </span>
        ) : (
          <ArrowUpRight
            size={12}
            className="sub-open-icon shrink-0"
            style={{ color: 'var(--text-secondary)' }}
          />
        )}
      </div>
    </div>
  );
}

function StickyNoteNode({ data }: NodeProps<Node<StickyNoteNodeData>>) {
  return (
    <div
      className="w-[210px] rounded-lg border p-2.5 shadow-sm"
      style={{
        background: 'var(--paper-warm)',
        borderColor: '#d9cfb8',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex items-center justify-between mb-1">
        <span
          className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold"
          style={{ color: 'var(--text-muted)' }}
        >
          <StickyNote size={10} />
          <span>草稿便签</span>
        </span>
        <button
          type="button"
          onClick={data.onDelete}
          className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
          title="删除便签"
        >
          <X size={11} />
        </button>
      </div>
      <textarea
        rows={3}
        value={data.text}
        onChange={(e) => data.onChange(e.target.value)}
        className="nodrag w-full bg-transparent text-xs outline-none resize-none leading-relaxed select-text"
        style={{ color: 'var(--text-secondary)' }}
      />
    </div>
  );
}

function ParentContextFrameNode({ data }: NodeProps<Node<ParentContextFrameNodeData>>) {
  return (
    <div
      className="parent-context-frame relative pointer-events-none"
      style={{ width: data.width, height: data.height }}
    >
      <div
        className="nest-frame-crumb nodrag nopan"
        data-nest-crumb="true"
        data-nest-level={data.levelLabel}
      >
        <button
          type="button"
          className="nest-crumb-btn back"
          onClick={(e) => {
            e.stopPropagation();
            data.onJumpOut();
          }}
        >
          <ArrowLeft size={11} />
          <span>返回上层</span>
        </button>
        <span className="sep-v" />
        {data.crumbs.map((c, i) => (
          <span
            key={`${c.machineKey}:${String(c.idx)}`}
            className="inline-flex items-center gap-[5px]"
          >
            {i > 0 ? <span className="nest-crumb-chevron">›</span> : null}
            {c.current ? (
              <span data-nest-step={c.machineKey} className="nest-crumb-btn current">
                {c.label}
                {data.levelLabel ? ` ${data.levelLabel}` : ''}
              </span>
            ) : (
              <button
                type="button"
                data-nest-step={c.machineKey}
                className="nest-crumb-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onJumpToLevel(c.idx);
                }}
              >
                {c.label}
              </button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function MachineBoundaryNode({ data }: NodeProps<Node<MachineBoundaryNodeData>>) {
  return (
    <div
      className={`machine-boundary-frame relative pointer-events-none ${data.nested ? 'is-nested' : ''}`}
      style={{ width: data.width, height: data.height }}
    >
      <Handle
        id="portal-in"
        type="target"
        position={Position.Left}
        className="opacity-0 pointer-events-none"
      />
      <Handle
        id="portal-out"
        type="source"
        position={Position.Right}
        className="opacity-0 pointer-events-none"
      />
      <div
        className="absolute left-3.5 -top-[13px] inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border font-mono text-[10.5px] font-semibold"
        style={{
          background: 'var(--surface)',
          borderColor: 'var(--border)',
          color: 'var(--text-secondary)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <Workflow size={11} style={{ color: 'var(--t-machine)' }} />
        <span>
          {data.nested && data.hostName
            ? `展开内部：${data.hostName}`
            : `当前状态机边界 · ${data.title}`}
        </span>
        <span className="opacity-65">{data.file}</span>
      </div>
    </div>
  );
}

function PortalPillNode({ id, data, selected }: NodeProps<Node<PortalPillNodeData>>) {
  const visualState = resolveGraphVisualState({
    selected: Boolean(data.selected || selected),
    hovered: Boolean(data.hovered),
  });
  const portalOwnColor = data.accentColor || 'var(--ink)';
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        data.onSelect?.(e.altKey);
        if (e.altKey) return;
        if (data.parentCtx && data.onReturn) data.onReturn();
        else data.onPreview(e.currentTarget);
      }}
      data-portal-id={id}
      data-parent-portal={data.parentCtx ? data.capId : undefined}
      data-visual-state={visualState}
      className="nodrag nopan pointer-events-auto rounded-lg border px-3 py-2 flex items-center gap-2 text-xs cursor-pointer transition-all"
      style={{
        width: 156,
        background: 'var(--surface)',
        borderStyle: visualState === 'rest' ? 'dashed' : 'solid',
        borderColor:
          visualState === 'selected'
            ? portalOwnColor
            : visualState === 'hover'
              ? `color-mix(in srgb, ${portalOwnColor} 56%, var(--border-strong))`
              : 'var(--border-strong)',
        boxShadow:
          visualState === 'selected'
            ? `0 0 0 2px ${portalOwnColor}, var(--shadow-float)`
            : visualState === 'hover'
              ? `0 0 0 1px color-mix(in srgb, ${portalOwnColor} 22%, transparent), var(--shadow-float)`
              : 'var(--shadow-card)',
      }}
      title={`点击查看与 ${data.capId} 的跨能力契约证据（Alt+悬浮/左键可聚焦 1 跳邻接）`}
    >
      <Handle type="target" position={Position.Left} className="opacity-0 pointer-events-none" />
      <Handle type="source" position={Position.Right} className="opacity-0 pointer-events-none" />
      <div className="text-left min-w-0">
        <div className="font-mono font-semibold text-[11.5px] truncate">{data.label}</div>
        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {data.parentCtx
            ? data.direction === 'upstream'
              ? '← 上层前置'
              : '上层去向 →'
            : data.direction === 'upstream'
              ? '← 上游约束'
              : '下游调用 →'}
          {data.edgeLabel ? ` · ${data.edgeLabel}` : ''}
        </div>
      </div>
    </button>
  );
}

function syncPulseClass(kind: StateNodeData['syncPulse']): string {
  if (kind === 'focus') return 'studio-sync-pulse-focus';
  if (kind === 'ours') return 'studio-sync-pulse-ours';
  if (kind === 'theirs') return 'studio-sync-pulse-theirs';
  return '';
}

function MachineStateNode({ data, selected }: NodeProps<Node<StateNodeData>>) {
  const {
    label,
    nestKey,
    visualRole,
    diffBadge,
    simActive,
    hasError,
    commentCount,
    focused,
    hovered,
    findState,
    findQuery,
    syncPulse,
    onDive,
    onTogglePeek,
    peekOpen,
    subtreeDirty,
    diveLabel,
    diveGraphKind,
    peekSvg,
    onInlineEdit,
  } = data;

  const palette = nodeVisualColors(visualRole);
  const StateIcon = nodeVisualIcon(visualRole);
  const iconColor = palette.icon;

  const visualState = resolveGraphVisualState({
    selected: Boolean(selected || focused),
    hovered: Boolean(hovered),
  });
  const isFindActive = findState === 'active';
  const isFindMatch = findState === 'match';
  const activeFindQuery = isFindActive || isFindMatch ? findQuery : undefined;
  const nodeOwnColor = iconColor || 'var(--ink)';
  const borderColor = simActive
    ? 'var(--accent)'
    : hasError
      ? 'var(--red)'
      : isFindActive
        ? 'var(--find-active-border)'
        : isFindMatch
          ? 'var(--find-match-border)'
          : syncPulse === 'focus'
            ? 'var(--ink)'
            : visualState === 'selected'
              ? nodeOwnColor
              : syncPulse === 'ours'
                ? 'var(--amber)'
                : syncPulse === 'theirs' || diffBadge === 'added'
                  ? 'var(--green)'
                  : diffBadge === 'removed'
                    ? 'var(--red)'
                    : diffBadge === 'changed'
                      ? 'var(--amber)'
                      : visualState === 'hover'
                        ? `color-mix(in srgb, ${nodeOwnColor} 56%, var(--border))`
                        : visualRole === 'judgment'
                          ? palette.border
                          : 'var(--border)';

  const bgColor = simActive
    ? 'var(--accent-soft)'
    : isFindActive
      ? 'var(--find-active-bg)'
      : isFindMatch
        ? 'var(--find-match-bg)'
        : syncPulse === 'ours'
          ? 'var(--amber-soft)'
          : syncPulse === 'theirs' || diffBadge === 'added'
            ? 'var(--green-soft)'
            : diffBadge === 'removed'
              ? 'var(--red-soft)'
              : diffBadge === 'changed'
                ? 'var(--amber-soft)'
                : visualRole === 'judgment' || visualRole === 'parallel' || visualRole === 'join'
                  ? palette.bg
                  : 'var(--surface)';

  const isTB = data.layoutDirection === 'TB';
  return (
    <div
      onDoubleClick={(e) => {
        e.stopPropagation();
        onInlineEdit(e.clientX, e.clientY);
      }}
      className={`studio-card relative cursor-grab active:cursor-grabbing ${nestKey ? 'sm-has-sub' : ''} ${syncPulseClass(syncPulse)}`}
      data-sync-pulse={syncPulse}
      data-visual-state={visualState}
      data-find-state={findState && findState !== 'none' ? findState : undefined}
      style={{
        width: 196,
        padding: '10px 12px',
        borderColor,
        background: bgColor,
        borderStyle: diffBadge === 'removed' || syncPulse === 'theirs' ? 'dashed' : 'solid',
        boxShadow: syncPulse
          ? undefined
          : simActive
            ? '0 0 0 2px var(--accent), var(--shadow-float)'
            : isFindActive
              ? '0 0 0 1px var(--find-active-border), 0 0 0 3.5px var(--find-active-ring), var(--shadow-float)'
              : isFindMatch
                ? '0 0 0 1px var(--find-match-border), 0 0 0 2.5px var(--find-match-ring), var(--shadow-card)'
                : visualState === 'selected'
                  ? `0 0 0 2px ${nodeOwnColor}, var(--shadow-float)`
                  : visualState === 'hover'
                    ? `0 0 0 1px color-mix(in srgb, ${nodeOwnColor} 22%, transparent), var(--shadow-float)`
                    : undefined,
      }}
    >
      <Handle
        type="target"
        position={isTB ? Position.Top : Position.Left}
        className="studio-port"
      />
      <Handle
        type="source"
        position={isTB ? Position.Bottom : Position.Right}
        className="studio-port"
      />
      {data.portSlots?.map((slot) => {
        const pos =
          slot.side === 'left'
            ? Position.Left
            : slot.side === 'right'
              ? Position.Right
              : slot.side === 'top'
                ? Position.Top
                : Position.Bottom;
        const axisStyle =
          slot.side === 'left' || slot.side === 'right'
            ? { top: `${String(slot.pct)}%` }
            : { left: `${String(slot.pct)}%` };
        return (
          <Handle
            key={slot.id}
            id={slot.id}
            type={slot.type}
            position={pos}
            className="studio-port"
            style={{ ...axisStyle, pointerEvents: 'none', opacity: 0 }}
          />
        );
      })}

      {diffBadge && (
        <span
          className="absolute -top-2.5 left-2 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
          style={{
            background:
              diffBadge === 'added'
                ? 'var(--green)'
                : diffBadge === 'removed'
                  ? 'var(--red)'
                  : 'var(--amber)',
            color: '#ffffff',
          }}
        >
          {diffBadge === 'added' ? '+新增' : diffBadge === 'removed' ? '-移除' : '~调整'}
        </span>
      )}

      {commentCount > 0 && (
        <span
          className="absolute -top-2 -right-2 min-w-[19px] h-[19px] px-1 rounded-md font-mono text-[10px] font-semibold flex items-center justify-center"
          style={{ background: 'var(--ink)', color: '#ffffff' }}
        >
          {commentCount}
        </span>
      )}

      <div className="flex items-center gap-2">
        <StateIcon size={14} style={{ color: iconColor }} className="shrink-0" />
        <span
          className="font-bold text-[13px] truncate"
          style={{ textDecoration: diffBadge === 'removed' ? 'line-through' : 'none' }}
        >
          <HighlightedText text={label} query={activeFindQuery} active={isFindActive} />
        </span>
      </div>

      {nestKey && onDive && (
        <div className="mt-2 flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDive();
            }}
            className={`sub-drill-pill ${diveGraphKind === 'flow' ? 'flow-pill' : ''}`}
            title={subtreeDirty ? '嵌套子层有未保存改动' : (diveLabel ?? '进入子状态机')}
          >
            {subtreeDirty ? (
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: 'var(--amber)' }}
                aria-label="子树有未保存改动"
              />
            ) : (
              <Layers size={10} />
            )}
            <span>{diveLabel ?? divePillLabel({ dirty: subtreeDirty })}</span>
          </button>
          {onTogglePeek ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePeek();
              }}
              className="inline-flex items-center rounded-md border px-1.5 py-0.5 cursor-pointer"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              title={peekOpen ? '关闭就地预览' : '就地预览子图'}
              aria-pressed={peekOpen === true}
            >
              <Eye size={10} />
            </button>
          ) : null}
        </div>
      )}
      {peekOpen && peekSvg ? (
        <div className="mt-2 pointer-events-none" dangerouslySetInnerHTML={{ __html: peekSvg }} />
      ) : null}
    </div>
  );
}

function ObstacleStateEdge({
  id,
  data,
  selected,
  style,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
}: EdgeProps<Edge<ObstacleEdgeData>>) {
  const { zoom } = useViewport();
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const rfStore = useStoreApi();
  const edgePreset = useStudioStore((s) => s.edgePreset);
  const updateEdgeBendStore = useStudioStore((s) => s.updateEdgeBend);
  const liveBend = useStudioStore((s) => {
    const mk = data?.machineKey;
    const uid = data?.edgeUid;
    if (!mk || !uid) return data?.bendOffset;
    return (
      s.layoutSessionBends[mk]?.[uid] ?? s.stateDoc?.edgeBends?.[mk]?.[uid] ?? data?.bendOffset
    );
  });
  const nodeDragging = useRfStore((s) => s.nodes.some((n) => n.dragging === true));
  const boxesSig = useRfStore((s) => {
    if (s.nodes.some((n) => n.dragging)) return 0;
    let sig = 0;
    for (const n of s.nodes) {
      if (!isMacroCapNodeType(n.type) && n.type !== 'stateNode') continue;
      const w = n.measured?.width ?? n.width ?? 0;
      const h = n.measured?.height ?? n.height ?? 0;
      sig =
        (sig +
          Math.round(n.position.x) +
          Math.round(n.position.y) +
          Math.round(w) +
          Math.round(h)) |
        0;
    }
    return sig;
  });
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const focused = Boolean(data?.focused) || selected === true;

  const sx = sourceX;
  const sy = sourceY;
  const tx = targetX;
  const ty = targetY;
  const srcPos = sourcePosition ?? Position.Right;
  const tgtPos = targetPosition ?? Position.Left;
  const pathArgs = {
    sourceX: sx,
    sourceY: sy,
    sourcePosition: srcPos,
    targetX: tx,
    targetY: ty,
    targetPosition: tgtPos,
  };
  const [bezierPath, bezierLx, bezierLy] = getBezierPath({ ...pathArgs, curvature: 0.28 });
  const [smoothPath, smoothLx, smoothLy] = getSmoothStepPath({
    ...pathArgs,
    borderRadius: 14,
    offset: 18,
  });
  const [straightPath, straightLx, straightLy] = getStraightPath({
    sourceX: sx,
    sourceY: sy,
    targetX: tx,
    targetY: ty,
  });

  const obstacles: RectBox[] = [];
  if (!nodeDragging && boxesSig >= 0) {
    for (const [nid, node] of rfStore.getState().nodeLookup) {
      if (nid === source || nid === target) continue;
      if (!isMacroCapNodeType(node.type) && node.type !== 'stateNode') continue;
      const w = node.measured.width ?? node.width ?? 0;
      const h = node.measured.height ?? node.height ?? 0;
      if (w < 8 || h < 8) continue;
      const pos = node.internals.positionAbsolute;
      obstacles.push({ x1: pos.x - 4, y1: pos.y - 4, x2: pos.x + w + 4, y2: pos.y + h + 4 });
    }
  }
  const labelObstacles: RectBox[] = [];
  if (!nodeDragging) {
    for (const [, node] of rfStore.getState().nodeLookup) {
      if (!isMacroCapNodeType(node.type) && node.type !== 'stateNode') continue;
      const w = node.measured.width ?? node.width ?? 0;
      const h = node.measured.height ?? node.height ?? 0;
      if (w < 8 || h < 8) continue;
      const pos = node.internals.positionAbsolute;
      labelObstacles.push({ x1: pos.x - 4, y1: pos.y - 4, x2: pos.x + w + 4, y2: pos.y + h + 4 });
    }
  }
  const sw = sourceNode?.measured.width ?? sourceNode?.width ?? 0;
  const sh = sourceNode?.measured.height ?? sourceNode?.height ?? 0;
  const tw = targetNode?.measured.width ?? targetNode?.width ?? 0;
  const th = targetNode?.measured.height ?? targetNode?.height ?? 0;
  const hitSamples =
    source === target
      ? []
      : officialPathHitSamples({
          sx,
          sy,
          tx,
          ty,
          sourcePos: srcPos,
          targetPos: tgtPos,
          preset: edgePreset,
        });
  const laneOffset = data?.laneOffset ?? 0;
  const usePrecomputed = Boolean(data?.precomputed && data?.dPath && !nodeDragging);
  const geom =
    !usePrecomputed &&
    !nodeDragging &&
    (obstacles.length > 0 || Math.abs(laneOffset) > 0.5) &&
    source !== target
      ? routeObstacleAwareEdge({
          sx,
          sy,
          tx,
          ty,
          preset: edgePreset,
          obstacles,
          hitSamples,
          laneOffset,
          sourcePos: String(srcPos),
          targetPos: String(tgtPos),
          endpoints:
            sourceNode && targetNode && sw > 0 && tw > 0
              ? {
                  ax: sourceNode.internals.positionAbsolute.x + sw / 2,
                  ay: sourceNode.internals.positionAbsolute.y + sh / 2,
                  bx: targetNode.internals.positionAbsolute.x + tw / 2,
                  by: targetNode.internals.positionAbsolute.y + th / 2,
                  hwA: sw / 2,
                  hhA: sh / 2,
                  hwB: tw / 2,
                  hhB: th / 2,
                }
              : undefined,
        })
      : null;
  const labelW = ((data?.label?.length ?? 4) + 2) * 7 + 16;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      edgeLabelRects.delete(id);
    };
  }, [id]);

  if (!data) return null;
  const {
    label,
    stroke,
    dashed,
    bendOffset,
    quiet,
    hideLabelAtRest,
    hovered,
    findState,
    findQuery,
    dimOpacity,
    onHoverChange,
    isBackEdge,
    busGroupId,
    accentColor,
    simClickable,
    syncPulse,
    onSimClick,
    onBendDrag: dataOnBendDrag,
    onDoubleClick,
    onSelect,
  } = data;
  const isFindActive = findState === 'active';
  const isFindMatch = findState === 'match';
  const activeFindQuery = isFindActive || isFindMatch ? findQuery : undefined;
  const isLabelHidden =
    Boolean(hideLabelAtRest) && !focused && !hovered && !isFindActive && !isFindMatch;
  const onBendDrag =
    data?.machineKey && data.edgeUid
      ? (next: { dx: number; dy: number }) =>
          updateEdgeBendStore(data.machineKey!, data.edgeUid!, next)
      : dataOnBendDrag;
  let dPath = bezierPath;
  let lx = bezierLx;
  let ly = bezierLy;
  const loopPath = source === target && data.dPath;
  const bend = liveBend ?? bendOffset;
  const baseBendX = usePrecomputed ? (data.lx - (sx + tx) / 2) * 2 : 0;
  const baseBendY = usePrecomputed ? (data.ly - (sy + ty) / 2) * 2 : 0;
  const bent =
    !loopPath && bend && (Math.abs(bend.dx) > 1 || Math.abs(bend.dy) > 1)
      ? routeObstacleAwareEdge({
          sx,
          sy,
          tx,
          ty,
          preset: 'bezier',
          bendX: baseBendX,
          bendY: baseBendY,
          manualOffset: bend,
        })
      : null;
  if (loopPath) {
    dPath = data.dPath;
    lx = data.lx;
    ly = data.ly;
  } else if (edgePreset === 'straight') {
    dPath = straightPath;
    lx = straightLx;
    ly = straightLy;
  } else if (edgePreset === 'smoothstep') {
    dPath = smoothPath;
    lx = smoothLx;
    ly = smoothLy;
  }
  if (!loopPath && bent) {
    dPath = bent.d;
    lx = bent.lx;
    ly = bent.ly;
  } else if (!loopPath && usePrecomputed) {
    dPath = data.dPath;
    lx = data.lx;
    ly = data.ly;
  } else if (!loopPath && geom?.detoured) {
    dPath = geom.d;
    lx = geom.lx;
    ly = geom.ly;
  }
  const lane = data.labelLane ?? 0;
  const manualLabel = !loopPath && bent !== null;
  const renderedLabel = data.displayLabel ?? label;
  if (usePrecomputed) {
    edgeLabelRects.delete(id);
  } else if (isLabelHidden) {
    edgeLabelRects.delete(id);
  } else if (!manualLabel) {
    const otherLabels: RectBox[] = [];
    for (const [key, rect] of edgeLabelRects) if (key !== id) otherLabels.push(rect);
    const lp = resolveLabelPosition(
      lx,
      ly + lane,
      labelW,
      22,
      otherLabels,
      nodeDragging ? [] : labelObstacles,
    );
    edgeLabelRects.set(id, {
      x1: lp.lx - labelW / 2,
      y1: lp.ly - 11,
      x2: lp.lx + labelW / 2,
      y2: lp.ly + 11,
    });
    lx = lp.lx;
    ly = lp.ly;
  }

  const clickKey = `edge:${id}`;
  const handleEdgeActivate = (clientX: number, clientY: number, altKey = false): void => {
    if (simClickable && onSimClick) {
      onSimClick();
      return;
    }
    if (!altKey && onDoubleClick && checkDoubleClick(clickKey)) {
      onDoubleClick(clientX, clientY);
      return;
    }
    onSelect?.(altKey);
  };

  const startBendDrag = (e: {
    clientX: number;
    clientY: number;
    button: number;
    altKey?: boolean;
  }): void => {
    if (!onBendDrag || e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const altKey = Boolean(e.altKey);
    const base = bend ?? { dx: 0, dy: 0 };
    const safeZoom = Math.max(0.25, zoom || 1);
    let moved = false;
    dragCleanupRef.current?.();
    dragCleanupRef.current = startDragSession(
      (mv) => {
        const dx = (mv.clientX - startX) / safeZoom;
        const dy = (mv.clientY - startY) / safeZoom;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        flushSync(() => onBendDrag({ dx: Math.round(base.dx + dx), dy: Math.round(base.dy + dy) }));
      },
      (cancelled) => {
        dragCleanupRef.current = null;
        if (!moved && !cancelled) handleEdgeActivate(e.clientX, e.clientY, altKey);
      },
    );
  };

  const pulseClass =
    syncPulse === 'focus'
      ? 'studio-sync-edge-focus'
      : syncPulse === 'ours'
        ? 'studio-sync-edge-ours'
        : syncPulse === 'theirs'
          ? 'studio-sync-edge-theirs'
          : undefined;
  const visualState = resolveGraphVisualState({
    selected: focused,
    hovered: Boolean(hovered),
  });
  const resolvedStroke = isFindActive
    ? 'var(--find-active-border)'
    : isFindMatch
      ? 'var(--find-match-border)'
      : stroke;
  const edgeOwnColor = accentColor || stroke || 'var(--ink)';
  const resolvedStrokeWidth = isFindActive
    ? 2.8
    : isFindMatch
      ? 2.3
      : visualState === 'selected' || syncPulse === 'focus'
        ? 3.2
        : visualState === 'hover'
          ? 2.45
          : simClickable
            ? 2.5
            : syncPulse
              ? 2.4
              : quiet
                ? 1.25
                : isBackEdge
                  ? 1.45
                  : 1.95;
  const baseStrokeOpacity =
    (quiet || isBackEdge) &&
    !focused &&
    !hovered &&
    !simClickable &&
    !syncPulse &&
    !isFindActive &&
    !isFindMatch
      ? 0.68
      : 1;
  const effectiveDimOpacity =
    dimOpacity ?? (typeof style?.opacity === 'number' ? style.opacity : 1);
  const resolvedStrokeOpacity = Number((baseStrokeOpacity * effectiveDimOpacity).toFixed(3));
  const resolvedDasharray = dashed ? '6 4' : isBackEdge ? '5 3.5' : undefined;

  return (
    <>
      <path
        d={dPath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        className="studio-edge-hit"
        onClick={(e) => {
          e.stopPropagation();
          handleEdgeActivate(e.clientX, e.clientY, e.altKey);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          data?.onContextMenu?.(e.clientX, e.clientY);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (simClickable) return;
          onDoubleClick?.(e.clientX, e.clientY);
        }}
      />
      <path
        id={id}
        d={dPath}
        fill="none"
        data-testid={`studio-edge-${id}`}
        data-edge-id={id}
        className={['studio-edge-vis', 'react-flow__edge-path', pulseClass]
          .filter(Boolean)
          .join(' ')}
        stroke={resolvedStroke}
        strokeWidth={resolvedStrokeWidth}
        strokeOpacity={resolvedStrokeOpacity}
        data-edge-selected={focused ? 'true' : undefined}
        data-visual-state={visualState}
        data-find-state={findState && findState !== 'none' ? findState : undefined}
        data-edge-back={isBackEdge ? 'true' : undefined}
        data-edge-bus={busGroupId}
        shapeRendering="geometricPrecision"
        strokeDasharray={resolvedDasharray}
        markerEnd="url(#studio-arrow)"
        style={{
          pointerEvents: 'none',
          stroke: resolvedStroke,
          strokeWidth: resolvedStrokeWidth,
          strokeOpacity: resolvedStrokeOpacity,
          filter: isFindActive
            ? 'drop-shadow(0 0 5px var(--find-active-ring))'
            : isFindMatch
              ? 'drop-shadow(0 0 3px var(--find-match-ring))'
              : visualState === 'selected'
                ? `drop-shadow(0 0 4px color-mix(in srgb, ${edgeOwnColor} 42%, transparent))`
                : visualState === 'hover'
                  ? `drop-shadow(0 0 2.5px color-mix(in srgb, ${edgeOwnColor} 24%, transparent))`
                  : undefined,
          transition: 'stroke-opacity 140ms ease, stroke-width 120ms ease',
        }}
      />
      {!isLabelHidden && (label || onDoubleClick) ? (
        <EdgeLabelRenderer>
          <div
            onMouseEnter={() => onHoverChange?.(id, true)}
            onMouseLeave={() => onHoverChange?.(id, false)}
            onMouseDown={(e) => {
              if (!onBendDrag || e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
              startBendDrag(e);
            }}
            onClick={(e) => {
              if (onBendDrag) {
                e.stopPropagation();
                return;
              }
              e.stopPropagation();
              handleEdgeActivate(e.clientX, e.clientY, e.altKey);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (simClickable) return;
              onDoubleClick?.(e.clientX, e.clientY);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              data.onContextMenu?.(e.clientX, e.clientY);
            }}
            data-edge-label={label || ''}
            data-edge-id={id}
            data-visual-state={visualState}
            data-find-state={findState && findState !== 'none' ? findState : undefined}
            data-edge-label-manual={manualLabel ? 'true' : undefined}
            title={
              renderedLabel !== label && label
                ? `${label}（按住拖拽微调弧度；双击就地编辑事件与条件）`
                : '按住拖拽微调弧度；双击就地编辑事件与条件'
            }
            className={`nodrag nopan nowheel studio-edge-label rounded-md border px-2 py-0.5 text-[10.5px] font-medium select-none ${syncPulseClass(syncPulse)}`}
            data-sync-pulse={syncPulse}
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${String(lx)}px, ${String(ly)}px)`,
              pointerEvents: 'all',
              touchAction: 'none',
              cursor: simClickable ? 'pointer' : 'grab',
              background: isFindActive
                ? 'var(--find-active-bg)'
                : isFindMatch
                  ? 'var(--find-match-bg)'
                  : syncPulse === 'ours'
                    ? 'var(--amber-soft)'
                    : syncPulse === 'theirs'
                      ? 'var(--green-soft)'
                      : simClickable
                        ? 'var(--accent-soft)'
                        : focused
                          ? accentColor
                            ? `color-mix(in srgb, ${accentColor} 12%, var(--surface))`
                            : 'var(--accent-soft)'
                          : hovered && accentColor
                            ? `color-mix(in srgb, ${accentColor} 7%, var(--surface))`
                            : isBackEdge && !hovered
                              ? 'var(--surface-subtle)'
                              : 'var(--surface)',
              borderColor: isFindActive
                ? 'var(--find-active-border)'
                : isFindMatch
                  ? 'var(--find-match-border)'
                  : syncPulse === 'focus'
                    ? 'var(--ink)'
                    : visualState === 'selected'
                      ? edgeOwnColor
                      : syncPulse === 'ours'
                        ? 'var(--amber)'
                        : syncPulse === 'theirs'
                          ? 'var(--green)'
                          : simClickable
                            ? 'var(--accent)'
                            : visualState === 'hover'
                              ? edgeOwnColor
                              : (accentColor ?? (stroke || 'var(--border)')),
              color: isFindActive
                ? 'var(--ink)'
                : syncPulse === 'ours'
                  ? 'var(--amber)'
                  : syncPulse === 'theirs'
                    ? 'var(--green)'
                    : simClickable
                      ? 'var(--accent)'
                      : visualState === 'selected'
                        ? edgeOwnColor
                        : 'var(--text-secondary)',
              fontWeight: isFindActive || visualState === 'selected' ? 700 : 500,
              opacity: effectiveDimOpacity,
              transition: 'opacity 140ms ease, border-color 120ms ease, box-shadow 120ms ease',
              boxShadow: syncPulse
                ? undefined
                : isFindActive
                  ? '0 0 0 1px var(--find-active-border), 0 0 0 3px var(--find-active-ring), var(--shadow-card)'
                  : isFindMatch
                    ? '0 0 0 2px var(--find-match-ring), var(--shadow-card)'
                    : visualState === 'selected'
                      ? `0 0 0 1.5px ${edgeOwnColor}, var(--shadow-float)`
                      : visualState === 'hover'
                        ? `0 0 0 1px color-mix(in srgb, ${edgeOwnColor} 24%, transparent), var(--shadow-card)`
                        : 'var(--shadow-card)',
            }}
          >
            {renderedLabel ? (
              <HighlightedText text={renderedLabel} query={activeFindQuery} active={isFindActive} />
            ) : (
              '双击编辑'
            )}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const NODE_TYPES = {
  domainGroup: DomainGroupNode,
  specCard: SpecCardNode,
  capabilityContainer: CapabilityContainerNode,
  subGraphCard: SubGraphCardNode,
  stickyNote: StickyNoteNode,
  parentContext: ParentContextFrameNode,
  machineBoundary: MachineBoundaryNode,
  portalPill: PortalPillNode,
  stateNode: MachineStateNode,
};
const EDGE_TYPES = { obstacleEdge: ObstacleStateEdge };

function isMacroCapNodeType(type: string | undefined): boolean {
  return type === 'specCard' || type === 'capabilityContainer';
}

function macroCardSize(): { w: number; h: number } {
  return { w: 254, h: 158 };
}

/** Keep exclusive group frames wrapped around live card/container positions while dragging or expanding. */
function fitMacroGroupFrames(nodes: Node[], cardW: number, cardH: number): Node[] {
  const padX = 24;
  const padTop = 36;
  const padBottom = 22;
  const boxes = new Map(
    nodes
      .filter((n) => isMacroCapNodeType(n.type))
      .map(
        (n) =>
          [
            n.id,
            {
              x: n.position.x,
              y: n.position.y,
              w: n.measured?.width ?? n.width ?? cardW,
              h: n.measured?.height ?? n.height ?? cardH,
            },
          ] as const,
      ),
  );
  return nodes.map((n) => {
    if (n.type !== 'domainGroup') return n;
    const data = n.data as DomainGroupNodeData;
    if (data.collapsed) return n;
    const members = data.memberIds
      .map((id) => boxes.get(id))
      .filter((b): b is { x: number; y: number; w: number; h: number } => b !== undefined);
    if (members.length === 0) return n;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of members) {
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    const x = minX - padX;
    const y = minY - padTop;
    const width = maxX - x + padX;
    const height = maxY - y + padBottom;
    if (
      Math.abs(n.position.x - x) < 0.5 &&
      Math.abs(n.position.y - y) < 0.5 &&
      n.width === width &&
      n.height === height
    ) {
      return n;
    }
    return {
      ...n,
      position: { x, y },
      width,
      height,
      measured: { width, height },
      style: { ...n.style, width, height },
      data: { ...data, width, height },
    };
  });
}

/**
 * BFS layered topological layout from initialStateUid:
 * - Places initial state on the left (col 0) and advances columns left-to-right by shortest path depth
 * - Centers sibling nodes vertically per column with generous horizontal spacing (340px) so
 *   transition labels (e.g. `校验通过保存变更 [门禁全绿]`) never clip against neighboring cards
 * - Keeps 2-cycle satellite pairs cleanly stacked above & below their hub column
 */
function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildSubPeekSvg(
  machine: StudioMachineIR,
  layout: Record<string, { x: number; y: number }>,
): string {
  if (machine.states.length === 0) return '';
  const vbW = 168;
  const vbH = 72;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of machine.states) {
    const p = layout[s.uid] ?? { x: 0, y: 0 };
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const spanX = Math.max(80, maxX - minX);
  const spanY = Math.max(40, maxY - minY);
  const sc = Math.min((vbW - 28) / spanX, (vbH - 20) / spanY);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const mapP = (uid: string) => {
    const p = layout[uid] ?? { x: 0, y: 0 };
    return { x: vbW / 2 + (p.x - midX) * sc, y: vbH / 2 + (p.y - midY) * sc };
  };
  const edgePaths = machine.transitions
    .map((t) => {
      const a = mapP(t.fromUid);
      const b = mapP(t.toUid);
      return `<path d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}" fill="none" stroke="currentColor" stroke-width="1" opacity="0.45"/>`;
    })
    .join('');
  const nodes = machine.states
    .map((s) => {
      const p = mapP(s.uid);
      const short = s.name.length > 6 ? `${s.name.slice(0, 5)}…` : s.name;
      return `<g><rect x="${(p.x - 22).toFixed(1)}" y="${(p.y - 8).toFixed(1)}" width="44" height="16" rx="4" fill="var(--surface)" stroke="currentColor" stroke-width="1"/><text x="${p.x.toFixed(1)}" y="${(p.y + 3).toFixed(1)}" text-anchor="middle" font-size="8" fill="currentColor">${escapeXml(short)}</text></g>`;
    })
    .join('');
  return `<svg width="${String(vbW)}" height="${String(vbH)}" viewBox="0 0 ${String(vbW)} ${String(vbH)}" aria-hidden="true">${edgePaths}${nodes}</svg>`;
}

function defaultMachineLayout(
  machine: StudioMachineIR,
  options?: MachineLayoutOptions,
): Record<string, { x: number; y: number }> {
  return computeMachineLayout(machine, options);
}

interface RadialContextState {
  x: number;
  y: number;
  items: RadialMenuItem[];
}

interface InlineEditorState {
  kind: 'state' | 'edge';
  x: number;
  y: number;
  machineKey: string;
  targetUid: string;
  value: string;
}

function StateMachineCanvasInner() {
  const {
    tabs,
    activeTabId,
    nestStack,
    specs,
    edges: macroEdges,
    changeScope,
    changeScopeMode,
    changeScopeRelatedMode,
    branchComparing,
    stateDoc,
    skin,
    macroMaxCols,
    macroDomainLayout,
    macroEdgeMode,
    machineLayoutPrefs,
    edgePreset,
    showMinimap,
    legendKindFilter,
    mode,
    simActiveUid,
    worldlineComparing,
    worldlineCompareAId,
    syncItems,
    syncFocusItemId,
    collapsedGroups,
    ungroupedDomains,
    expandedSpecIds,
    stickyNotes,
    viewsDoc,
    macroSessionPositions,
    layoutSessionPositions,
    focusAdjacencyCapId,
    zoomPercent,
    zoomTrigger,
    focusStateUid,
    canvasFocus,
    peekSubNodeIds,
    panelFindOpen,
    panelFindQuery,
    panelFindMatchIds,
    panelFindActiveId,
    panelFindEdgeMatchIds,
    panelFindActiveEdgeId,
    setViewportForView,
    clearViewportForView,
    openSpecTab,
    openSpecDocTab,
    openMachineTab,
    toggleExpandSpec,
    createForestTab,
    addManualGroup,
    addManualLink,
    removeManualLink,
    addLocalTagToCapabilities,
    recordMacroDraftNote,
    setFocusAdjacencyCapId,
    restoreDefaultTabs,
    getActiveForestView,
    diveSubMachine,
    jumpNestLevel,
    toggleSubPeek,
    setCanvasFocus,
    updateNodePosition,
    patchMacroSessionPositions,
    patchLayoutSessionPositions,
    updateEdgeBend,
    resetEdgeBend,
    resetLayoutForScope,
    openCommentPopover,
    openShareModal,
    setDagPanelOpen,
    triggerSimEvent,
    setZoomPercent,
    setFocusStateUid,
    toggleCollapseGroup,
    ungroupDomain,
    addStickyNote,
    updateStickyNote,
    deleteStickyNote,
    connectStates,
    spawnStateAt,
    insertStateOnEdge,
    reverseEdge,
    setInitialState,
    renameState,
    editEdge,
    deleteEdge,
    deleteState,
    toggleGateway,
    getActiveMachineKey,
    getDiagnosticsForMachine,
  } = useStudioStore();

  const rf = useReactFlow();
  const rfStore = useStoreApi();
  const updateNodeInternals = useUpdateNodeInternals();
  const contrastPalette = STUDIO_CONTRAST_PALETTES[skin];
  const [radialMenu, setRadialMenu] = useState<RadialContextState | null>(null);
  const [inlineEditor, setInlineEditor] = useState<InlineEditorState | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedMacroIds, setSelectedMacroIds] = useState<string[]>([]);
  const [altHeld, setAltHeld] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [pinnedAltFocus, setPinnedAltFocus] = useState<MachineAltFocusTarget | null>(null);
  const handleEdgeLabelHover = useCallback((edgeId: string, entering: boolean): void => {
    if (draggingRef.current) return;
    if (entering) setHoveredEdgeId(edgeId);
    else setHoveredEdgeId((prev) => (prev === edgeId ? null : prev));
  }, []);
  const canvasRootRef = useRef<HTMLDivElement>(null);
  const marqueeElRef = useRef<HTMLDivElement>(null);
  const dragPosRef = useRef<Record<string, { x: number; y: number }>>({});
  const draggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const openMachineEdgeMenuRef = useRef<
    (x: number, y: number, edgeUid: string, label: string) => void
  >(() => undefined);
  const openMachineNodeMenuRef = useRef<(x: number, y: number, stateUid: string) => void>(
    () => undefined,
  );
  const openMacroEdgeMenuRef = useRef<
    (x: number, y: number, edgeId: string, source: string, target: string) => void
  >(() => undefined);
  const skipMacroPaneClearRef = useRef(false);
  const flowNodesRef = useRef<Node[]>([]);
  const [liveNodes, setLiveNodes] = useState<Node[]>([]);
  const [namePrompt, setNamePrompt] = useState<{
    title: string;
    placeholder: string;
    defaultValue: string;
    confirmLabel: string;
    onConfirm: (name: string) => void;
  } | null>(null);
  const [namePromptValue, setNamePromptValue] = useState('');
  const [batchTagInput, setBatchTagInput] = useState<string | null>(null);
  const [portalPopover, setPortalPopover] = useState<{
    capId: string;
    direction: 'upstream' | 'downstream';
    anchorEl: HTMLElement;
    evidence: ForestEdgeEvidence[];
  } | null>(null);
  const connectingFromRef = useRef<string | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isMacro = !activeTab || activeTab.kind === 'macro' || activeTab.kind === 'forest';
  const activeForestView = getActiveForestView();
  const activeMachineKey = getActiveMachineKey();
  const machine = activeMachineKey ? (stateDoc?.machines[activeMachineKey]?.current ?? null) : null;
  const hostSpecKind = specs.find((s) =>
    activeMachineKey ? s.machineKeys.includes(activeMachineKey) : false,
  )?.kind;
  const isFlow = canvasGraphKind(machine?.graphKind, hostSpecKind) === 'flow';
  const viewKey = isMacro
    ? activeTab?.kind === 'forest'
      ? `forest:${activeTab.targetId}`
      : 'macro'
    : machineCanvasViewKey(
        activeMachineKey ?? activeTabId,
        nestStack.map((step) => step.machineKey),
      );

  const viewKeyRef = useRef(viewKey);
  viewKeyRef.current = viewKey;
  const lastHandledZoomSeqRef = useRef<number>(useStudioStore.getState().zoomTrigger?.seq ?? 0);
  const fittedInitialViewRef = useRef<string | null>(null);
  const pendingUserViewportRef = useRef<{
    viewKey: string;
    vp: { x: number; y: number; zoom: number };
  } | null>(null);
  const [initialViewport] = useState(
    () => useStudioStore.getState().viewports[viewKey] ?? { x: 0, y: 0, zoom: 1 },
  );

  useEffect(() => {
    if (!zoomTrigger || zoomTrigger.seq <= lastHandledZoomSeqRef.current) return;
    lastHandledZoomSeqRef.current = zoomTrigger.seq;
    const curKey = viewKeyRef.current;
    if (zoomTrigger.action === 'in') {
      void rf.zoomIn({ duration: 160 }).then(() => {
        const vp = rf.getViewport();
        setZoomPercent(Math.round(vp.zoom * 100));
        setViewportForView(curKey, { x: vp.x, y: vp.y, zoom: vp.zoom });
      });
    } else if (zoomTrigger.action === 'out') {
      void rf.zoomOut({ duration: 160 }).then(() => {
        const vp = rf.getViewport();
        setZoomPercent(Math.round(vp.zoom * 100));
        setViewportForView(curKey, { x: vp.x, y: vp.y, zoom: vp.zoom });
      });
    } else {
      clearViewportForView(curKey);
      fittedInitialViewRef.current = curKey;
      void rf.fitView({ padding: 0.18, duration: 220 }).then(() => {
        setZoomPercent(Math.round(rf.getViewport().zoom * 100));
      });
    }
  }, [zoomTrigger, rf, clearViewportForView, setViewportForView, setZoomPercent]);

  useEffect(() => {
    if (!canvasFocus) return;
    if (canvasFocus.kind === 'state') {
      setSelectedNodeId(canvasFocus.id);
      setSelectedEdgeId(null);
    } else if (canvasFocus.kind === 'edge' || canvasFocus.kind === 'macro-edge') {
      setSelectedEdgeId(canvasFocus.id);
      setSelectedNodeId(null);
    } else if (canvasFocus.kind === 'forest') {
      setSelectedNodeId(canvasFocus.id);
      setSelectedEdgeId(null);
    }
  }, [canvasFocus]);

  useEffect(() => {
    if (!focusStateUid || isMacro) return;
    const node = rf.getNode(focusStateUid);
    if (node) {
      void rf.setCenter(node.position.x + 100, node.position.y + 36, { zoom: 1.05, duration: 260 });
    }
    const t = setTimeout(() => setFocusStateUid(null), 2200);
    return () => clearTimeout(t);
  }, [focusStateUid, isMacro, rf, setFocusStateUid]);

  useEffect(() => {
    if (!syncFocusItemId || isMacro || !machine) return;
    const overlay = computeSyncCanvasOverlay(machine, syncItems, syncFocusItemId);
    let uid = overlay.focusStateUid;
    if (!uid && overlay.focusEdgeUid) {
      const edge =
        machine.transitions.find((t) => t.uid === overlay.focusEdgeUid) ??
        overlay.theirsGhostEdges.find((t) => t.uid === overlay.focusEdgeUid);
      uid = edge?.fromUid ?? null;
    }
    if (!uid) return;
    const node = rf.getNode(uid);
    if (!node) return;
    void rf.setCenter(node.position.x + 100, node.position.y + 36, { zoom: 1.05, duration: 260 });
  }, [syncFocusItemId, isMacro, machine, syncItems, rf]);

  useEffect(() => {
    if (!panelFindOpen || !panelFindActiveId || !panelFindQuery.trim()) return;
    const node = rf.getNode(panelFindActiveId);
    if (!node) return;
    void rf.setCenter(
      node.position.x + (node.measured?.width ?? 220) / 2,
      node.position.y + (node.measured?.height ?? 120) / 2,
      { zoom: Math.max(0.75, rf.getZoom()), duration: 220 },
    );
  }, [panelFindOpen, panelFindActiveId, panelFindQuery, rf]);

  useEffect(() => {
    const root = canvasRootRef.current;
    const onDown = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setAltHeld(true);
      if (e.key === 'Escape') {
        setPinnedAltFocus(null);
        if (isMacro) setFocusAdjacencyCapId(null);
      }
      if (e.key === 'Shift' && isMacro) root?.classList.add('studio-macro-select-mode');
    };
    const onUp = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setAltHeld(false);
      if (e.key === 'Shift') root?.classList.remove('studio-macro-select-mode');
    };
    const onBlur = (): void => {
      setAltHeld(false);
      root?.classList.remove('studio-macro-select-mode');
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isMacro]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (inlineEditor || namePrompt) return;
      if (
        e.target instanceof HTMLElement &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
      ) {
        return;
      }
      if (isMacro) {
        if (selectedMacroIds.length >= 2 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          if (e.key.toLowerCase() === 'g') {
            e.preventDefault();
            addManualGroup(`自定义域 (${selectedMacroIds.length})`, selectedMacroIds);
            setSelectedMacroIds([]);
            return;
          }
          if (e.key.toLowerCase() === 't') {
            e.preventDefault();
            const ids = [...selectedMacroIds];
            setNamePrompt({
              title: `创建专属领域 Tab 视图（${ids.length} 个规格）`,
              placeholder: '输入新 Tab 名称...',
              defaultValue: `组合视图 (${ids.length})`,
              confirmLabel: '创建并打开 Tab',
              onConfirm: (name) => {
                createForestTab(name, ids);
                setSelectedMacroIds([]);
              },
            });
            setNamePromptValue(`组合视图 (${ids.length})`);
            return;
          }
        }
        if (selectedMacroIds.length > 0 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const sample = nudgeCoord({ x: 0, y: 0 }, e.key, e.shiftKey);
          if (sample) {
            e.preventDefault();
            for (const id of selectedMacroIds) {
              const cur = rf.getNode(id)?.position ?? macroSessionPositions[id];
              if (!cur) continue;
              const next = nudgeCoord(cur, e.key, e.shiftKey);
              if (next) updateNodePosition('__macro__', id, next, true);
            }
            return;
          }
        }
        return;
      }
      if (!activeMachineKey || !machine) return;
      const isRealStateSelected =
        selectedNodeId !== null && machine.states.some((x) => x.uid === selectedNodeId);
      const normalizedEdgeUid = selectedEdgeId ? selectedEdgeId.replace(/-rem$/u, '') : null;
      const isRealEdgeSelected =
        normalizedEdgeUid !== null && machine.transitions.some((x) => x.uid === normalizedEdgeUid);
      if (isRealStateSelected && selectedNodeId && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const cur =
          stateDoc?.layouts[activeMachineKey]?.[selectedNodeId] ??
          defaultMachineLayout(machine)[selectedNodeId];
        const next = cur ? nudgeCoord(cur, e.key, e.shiftKey) : null;
        if (next) {
          e.preventDefault();
          updateNodePosition(activeMachineKey, selectedNodeId, next, true);
          return;
        }
      }
      if (e.key === 'Tab' && isRealStateSelected && selectedNodeId) {
        e.preventDefault();
        const pos = stateDoc?.layouts[activeMachineKey]?.[selectedNodeId] ??
          defaultMachineLayout(machine)[selectedNodeId] ?? { x: 240, y: 180 };
        const newUid = spawnStateAt(
          activeMachineKey,
          isFlow ? '下游步骤' : '新状态',
          { x: pos.x + 280, y: pos.y },
          { connectFromUid: selectedNodeId, event: '流转' },
        );
        if (newUid) setSelectedNodeId(newUid);
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        isRealEdgeSelected &&
        normalizedEdgeUid
      ) {
        e.preventDefault();
        deleteEdge(activeMachineKey, normalizedEdgeUid);
        setSelectedEdgeId(null);
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        isRealStateSelected &&
        selectedNodeId
      ) {
        e.preventDefault();
        deleteState(activeMachineKey, selectedNodeId);
        setSelectedNodeId(null);
      } else if (e.key === 'Enter' && selectedEdgeId) {
        const edgeUid = selectedEdgeId.replace(/-rem$/u, '').replace(/-drift$/u, '');
        const t = machine.transitions.find((x) => x.uid === edgeUid);
        if (t) {
          e.preventDefault();
          setInlineEditor({
            kind: 'edge',
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
            machineKey: activeMachineKey,
            targetUid: t.uid,
            value: formatTransitionLabel(t.event, t.condition),
          });
        }
      } else if (e.key === 'Enter' && selectedNodeId) {
        const st = machine.states.find((x) => x.uid === selectedNodeId);
        if (st) {
          e.preventDefault();
          setInlineEditor({
            kind: 'state',
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
            machineKey: activeMachineKey,
            targetUid: st.uid,
            value: st.name,
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isMacro,
    activeMachineKey,
    machine,
    inlineEditor,
    namePrompt,
    selectedNodeId,
    selectedEdgeId,
    selectedMacroIds,
    macroSessionPositions,
    stateDoc,
    rf,
    addManualGroup,
    createForestTab,
    updateNodePosition,
    spawnStateAt,
    deleteEdge,
    deleteState,
    isFlow,
  ]);

  const liveOverlayDiff = useMemo(() => {
    if (!activeMachineKey || !stateDoc) return null;
    if (branchComparing) {
      const baseSnap = changeScope.baseMachines?.[activeMachineKey] ?? null;
      const curSnap = stateDoc.machines[activeMachineKey]?.current ?? null;
      if (!baseSnap || !curSnap) return null;
      return computeWorldlineOverlayDiff(baseSnap, curSnap);
    }
    if (!worldlineComparing || !worldlineCompareAId) return null;
    const tl = stateDoc.timelines[activeMachineKey];
    const snapA = tl?.entries.find((e) => e.id === worldlineCompareAId)?.snapshot ?? null;
    const snapB = stateDoc.machines[activeMachineKey]?.current ?? null;
    return computeWorldlineOverlayDiff(snapA, snapB);
  }, [
    branchComparing,
    changeScope.baseMachines,
    worldlineComparing,
    worldlineCompareAId,
    activeMachineKey,
    stateDoc,
  ]);

  const { flowNodes, flowEdges } = useMemo(() => {
    if (!stateDoc) return { flowNodes: [] as Node[], flowEdges: [] as Edge[] };

    const hoverAdj: Set<string> | null = (() => {
      if (!isMacro || !altHeld || !hoveredNodeId) return null;
      return computeFocusAdjacencySet(hoveredNodeId, macroEdges);
    })();

    if (isMacro) {
      const scopeProj =
        activeTab?.kind === 'macro'
          ? projectMacroSpecsForChangeScope({
              specs,
              edges: macroEdges,
              changeScope,
              mode: changeScopeMode,
              relatedMode: changeScopeRelatedMode,
            })
          : null;
      const scopedSpecs = scopeProj ? scopeProj.visibleSpecs : specs;
      const touchedByCapId = scopeProj
        ? scopeProj.touchedByCapId
        : new Map(changeScope.touchedSpecs.map((t) => [t.capId, t] as const));
      const relatedCapIds = scopeProj ? scopeProj.relatedCapIds : new Set<string>();

      let baseSpecs = scopedSpecs.filter((s) => specMatchesLegendFilter(s, legendKindFilter));
      const externalHopSet = new Set<string>();
      if (activeTab?.kind === 'forest' && activeForestView.includedCapabilities.length > 0) {
        const inc = new Set(activeForestView.includedCapabilities);
        if (activeForestView.showExternalHops) {
          for (const extId of computeOneHopExternalCaps(
            activeForestView.includedCapabilities,
            macroEdges,
          )) {
            externalHopSet.add(extId);
            inc.add(extId);
          }
        }
        baseSpecs = baseSpecs.filter((s) => inc.has(s.id));
      }
      if (focusAdjacencyCapId) {
        const adj = computeFocusAdjacencySet(focusAdjacencyCapId, macroEdges);
        baseSpecs = baseSpecs.filter((s) => adj.has(s.id));
      }

      const visibleSpecs = baseSpecs;
      const { groups, ungroupedIds } = buildExclusiveDomainGroupsWithManual(
        visibleSpecs,
        activeForestView.manualGroups,
        ungroupedDomains,
      );
      const savedPos = macroSessionPositions;
      const expandedLayouts = new Map<string, ReturnType<typeof computeExpandedCapabilityLayout>>();
      const cardSizes: Record<string, { w: number; h: number }> = {};
      for (const sp of visibleSpecs) {
        if (expandedSpecIds.has(sp.id) && isExpandableMultiGraph(sp)) {
          const exp = computeExpandedCapabilityLayout(sp, { kindFilter: legendKindFilter });
          expandedLayouts.set(sp.id, exp);
          cardSizes[sp.id] = { w: exp.width, h: exp.height };
        }
      }
      const layout = layoutMainViewWithGroups(
        visibleSpecs,
        groups,
        ungroupedIds,
        collapsedGroups,
        savedPos,
        cardSizes,
        { maxCols: macroMaxCols, domainLayout: macroDomainLayout },
      );

      const bridgeResult =
        activeForestView.bridgeOnly && groups.length >= 2
          ? computeCrossForestBridges(
              {
                nodes: visibleSpecs.map((s) => ({ ...s, weight: 1 })),
                edges: macroEdges.map((e) => ({
                  ...e,
                  kind: 'spec-ref' as const,
                  evidence: e.evidence ?? [],
                })),
              },
              groups.map((g) => ({ id: g.id, capabilities: g.memberIds })),
            )
          : null;
      const bridgeNodeSet = bridgeResult ? new Set(bridgeResult.bridgeNodeIds) : null;
      const bridgeEdgeSet = bridgeResult ? new Set(bridgeResult.bridgeEdgeIds) : null;

      const hiddenByCollapse = new Set(
        layout.groupBoxes.filter((g) => g.collapsed).flatMap((g) => g.group.memberIds),
      );
      const cardW = 254;
      const cardH = 158;

      const combinedMacroEdges =
        macroEdgeMode === 'hidden'
          ? []
          : [
              ...macroEdges.map((me) => ({ ...me, isManual: false })),
              ...activeForestView.manualLinks.map((ml) => ({
                id: ml.id,
                from: ml.fromCap,
                to: ml.toCap,
                label: ml.label ?? '人工参考',
                kind: 'manual' as const,
                isManual: true,
              })),
            ];
      const macroRects: Record<string, MacroRect> = {};
      for (const sp of visibleSpecs) {
        if (hiddenByCollapse.has(sp.id)) continue;
        const pos = dragPosRef.current[sp.id] ?? layout.specPositions[sp.id];
        if (!pos) continue;
        const sz = cardSizes[sp.id] ?? { w: cardW, h: cardH };
        macroRects[sp.id] = { x: pos.x, y: pos.y, w: sz.w, h: sz.h };
      }
      const visibleMacroEdges = combinedMacroEdges.filter(
        (me) =>
          !hiddenByCollapse.has(me.from) &&
          !hiddenByCollapse.has(me.to) &&
          Boolean(macroRects[me.from]) &&
          Boolean(macroRects[me.to]),
      );
      const { assignments: macroPortAssignments, slotsByNode: macroPortSlotsByCap } =
        assignMacroEdgePorts(
          visibleMacroEdges.map((me) => ({ id: me.id, source: me.from, target: me.to })),
          macroRects,
        );
      const connectedSidesByCap = new Map<string, Set<CardSide>>();
      const addSide = (capId: string, side: CardSide): void => {
        const set = connectedSidesByCap.get(capId) ?? new Set();
        set.add(side);
        connectedSidesByCap.set(capId, set);
      };
      const resolvedMacroEdges: Array<{
        me: (typeof combinedMacroEdges)[number];
        port: NonNullable<ReturnType<typeof macroPortAssignments.get>>;
      }> = [];
      for (const me of visibleMacroEdges) {
        const port = macroPortAssignments.get(me.id);
        if (!port) continue;
        addSide(me.from, port.sourceSide);
        addSide(me.to, port.targetSide);
        resolvedMacroEdges.push({ me, port });
      }
      const routedMacroEdges = routeMacroEdgesBatch(
        resolvedMacroEdges.map(({ me, port }) => ({
          id: me.id,
          source: me.from,
          target: me.to,
          label: me.label,
          sourceSide: port.sourceSide,
          targetSide: port.targetSide,
          sourcePoint: port.sourcePoint,
          targetPoint: port.targetPoint,
          manualOffset: stateDoc.edgeBends?.__macro__?.[me.id],
        })),
        macroRects,
      );

      const groupNodes: Node<DomainGroupNodeData>[] = layout.groupBoxes.map((gb) => ({
        id: `grp:${gb.group.id}`,
        type: 'domainGroup',
        position: { x: gb.x, y: gb.y },
        width: gb.collapsed ? 276 : gb.width,
        height: gb.collapsed ? 128 : gb.height,
        measured: {
          width: gb.collapsed ? 276 : gb.width,
          height: gb.collapsed ? 128 : gb.height,
        },
        draggable: false,
        selectable: false,
        zIndex: gb.collapsed ? 5 : 0,
        style: gb.collapsed
          ? undefined
          : { pointerEvents: 'none', width: gb.width, height: gb.height },
        data: {
          groupId: gb.group.id,
          title: gb.group.title,
          tone: gb.group.tone,
          memberIds: gb.group.memberIds,
          width: gb.width,
          height: gb.height,
          collapsed: gb.collapsed,
          onToggleCollapse: () => toggleCollapseGroup(gb.group.id),
          onUngroup: () => ungroupDomain(gb.group.id),
          onCreateTab: () => {
            const ids = [...gb.group.memberIds];
            setNamePrompt({
              title: `创建专属领域 Tab 视图（${ids.length} 个规格）`,
              placeholder: '输入新 Tab 名称...',
              defaultValue: gb.group.title,
              confirmLabel: '创建并打开 Tab',
              onConfirm: (name) => createForestTab(name, ids),
            });
            setNamePromptValue(gb.group.title);
          },
        },
      }));

      const specNodes: Array<
        Node<SpecNodeData> | Node<CapabilityContainerNodeData> | Node<SubGraphCardNodeData>
      > = [];
      const internalSubEdges: Edge[] = [];

      for (const sp of visibleSpecs) {
        if (hiddenByCollapse.has(sp.id)) continue;
        const pos = dragPosRef.current[sp.id] ?? layout.specPositions[sp.id] ?? { x: 80, y: 80 };
        const cCount = stateDoc.comments.filter(
          (c) => c.status === 'open' && c.anchor.kind === 'forest' && c.anchor.capability === sp.id,
        ).length;
        const dimmed =
          (bridgeNodeSet !== null && !bridgeNodeSet.has(sp.id)) ||
          (hoverAdj !== null && !hoverAdj.has(sp.id));

        const exp = expandedLayouts.get(sp.id);
        if (exp) {
          const capTouchedForFooter = touchedByCapId.get(sp.id);
          const footerDocChangeStatus =
            exp.footerDocItem && capTouchedForFooter && capTouchedForFooter.touchedReqIds.length > 0
              ? capTouchedForFooter.status
              : undefined;
          specNodes.push({
            id: sp.id,
            type: 'capabilityContainer',
            position: pos,
            width: exp.width,
            height: exp.height,
            zIndex: 1,
            draggable: true,
            selectable: false,
            selected:
              selectedMacroIds.includes(sp.id) ||
              (canvasFocus?.kind === 'forest' && canvasFocus.id === sp.id),
            style: dimmed ? { opacity: 0.22 } : undefined,
            data: {
              spec: sp,
              width: exp.width,
              height: exp.height,
              commentCount: cCount,
              activeKinds: legendKindFilter,
              connectedSides: connectedSidesByCap.get(sp.id),
              portSlots: macroPortSlotsByCap.get(sp.id),
              footerDocItem: exp.footerDocItem,
              footerDocChangeStatus,
              onCollapse: () => toggleExpandSpec(sp.id),
              onOpenDoc: () => void openSpecDocTab(sp),
              onComment: (x, y) =>
                openCommentPopover({ kind: 'forest', capability: sp.id }, sp.title, x, y),
            },
          });

          for (const p of exp.placements) {
            const capTouched = touchedByCapId.get(sp.id);
            const subChangeStatus =
              p.item.kind === 'doc'
                ? capTouched && capTouched.touchedReqIds.length > 0
                  ? capTouched.status
                  : undefined
                : capTouched?.graphStatuses?.[p.item.id];
            specNodes.push({
              id: p.nodeId,
              type: 'subGraphCard',
              parentId: sp.id,
              extent: 'parent',
              position: { x: p.dx, y: p.dy },
              width: p.w,
              height: p.h,
              zIndex: 6,
              draggable: false,
              selectable: false,
              data: {
                item: p.item,
                capTitle: sp.title,
                dimmed,
                changeStatus: subChangeStatus,
                onOpen: () => {
                  if (p.item.machineKey) {
                    openMachineTab(p.item.machineKey, sp.title);
                  } else {
                    void openSpecDocTab(sp);
                  }
                },
              },
            });
          }

          for (const ie of exp.internalEdges) {
            internalSubEdges.push({
              id: ie.id,
              source: ie.sourceNodeId,
              target: ie.targetNodeId,
              type: 'smoothstep',
              zIndex: 5,
              label: ie.label,
              markerEnd: { type: 'arrowclosed' as const, color: '#2f54eb', width: 14, height: 14 },
              labelStyle: { fontSize: 10, fill: 'var(--accent)', fontWeight: 600 },
              labelBgStyle: { fill: 'var(--surface)', fillOpacity: 0.94 },
              labelBgPadding: [4, 2] as [number, number],
              labelBgBorderRadius: 4,
              style: {
                stroke: 'var(--accent)',
                strokeWidth: 1.75,
                strokeDasharray: '4 3',
                opacity: dimmed ? 0.2 : 0.92,
              },
            });
          }
          continue;
        }

        const spTouched = touchedByCapId.get(sp.id);
        specNodes.push({
          id: sp.id,
          type: 'specCard',
          position: pos,
          width: cardW,
          height: cardH,
          zIndex: 4,
          draggable: true,
          selectable: false,
          selected:
            selectedMacroIds.includes(sp.id) ||
            (canvasFocus?.kind === 'forest' && canvasFocus.id === sp.id),
          style: dimmed ? { opacity: 0.22 } : undefined,
          data: {
            spec: sp,
            commentCount: cCount,
            dimmed,
            externalHop: externalHopSet.has(sp.id),
            changeStatus: spTouched?.status,
            hasUncommitted: spTouched?.hasUncommitted,
            isRelatedSpec: relatedCapIds.has(sp.id),
            activeKinds: legendKindFilter,
            connectedSides: connectedSidesByCap.get(sp.id),
            portSlots: macroPortSlotsByCap.get(sp.id),
            onOpen: () => void openSpecTab(sp),
            onToggleExpand: isExpandableMultiGraph(sp) ? () => toggleExpandSpec(sp.id) : undefined,
            onComment: (x, y) =>
              openCommentPopover({ kind: 'forest', capability: sp.id }, sp.title, x, y),
          },
        });
      }

      const noteNodes: Node<StickyNoteNodeData>[] = stickyNotes.map((n) => ({
        id: n.id,
        type: 'stickyNote',
        position: { x: n.x, y: n.y },
        width: 210,
        height: 112,
        zIndex: 8,
        data: {
          id: n.id,
          text: n.text,
          onChange: (txt) => updateStickyNote(n.id, txt),
          onDelete: () => deleteStickyNote(n.id),
        },
      }));

      const flowE: Edge<ObstacleEdgeData>[] = [];
      const anyMacroHover = hoveredNodeId !== null;
      for (const { me, port } of resolvedMacroEdges) {
        const bendOffset = stateDoc.edgeBends?.__macro__?.[me.id];
        const routed = routedMacroEdges.get(me.id);
        const isBridge = bridgeEdgeSet !== null && bridgeEdgeSet.has(me.id);
        const isHoveredPath = hoveredNodeId === me.from || hoveredNodeId === me.to;
        const hoverEdgeDimmed =
          (hoverAdj !== null && me.from !== hoveredNodeId && me.to !== hoveredNodeId) ||
          (macroEdgeMode === 'hover' && anyMacroHover && !isHoveredPath);
        const edgeDimmed = (bridgeEdgeSet !== null && !isBridge) || hoverEdgeDimmed;
        const isFocused = canvasFocus?.kind === 'macro-edge' && canvasFocus.id === me.id;
        const isQuietRest = macroEdgeMode === 'hover' && !anyMacroHover && !isBridge && !isFocused;
        const hideLabelAtRest =
          macroEdgeMode === 'hover' && !isHoveredPath && !isBridge && !isFocused;
        flowE.push({
          id: me.id,
          source: me.from,
          target: me.to,
          sourceHandle: port.sourceHandle,
          targetHandle: port.targetHandle,
          type: 'obstacleEdge',
          zIndex: isHoveredPath || isFocused ? 5 : 2,
          selected: isFocused,
          className: isFocused ? 'selected' : undefined,
          style: edgeDimmed ? { opacity: 0.16 } : undefined,
          data: {
            label: me.label,
            displayLabel: routed?.displayLabel ?? me.label,
            dPath: routed?.d ?? '',
            lx: routed?.lx ?? 0,
            ly: routed?.ly ?? 0,
            precomputed: Boolean(routed),
            focused: isFocused,
            quiet: isQuietRest,
            hideLabelAtRest,
            hovered: isHoveredPath,
            onHoverChange: handleEdgeLabelHover,
            stroke: isBridge
              ? '#2f54eb'
              : me.isManual
                ? contrastPalette.edgeManual
                : contrastPalette.edgeDefault,
            dashed: me.isManual,
            machineKey: '__macro__',
            edgeUid: me.id,
            bendOffset,
            onBendDrag: (next) => updateEdgeBend('__macro__', me.id, next),
            onSelect: () => {
              setSelectedEdgeId(me.id);
              setSelectedNodeId(null);
            },
            onContextMenu: (x, y) => openMacroEdgeMenuRef.current(x, y, me.id, me.from, me.to),
          },
        });
      }

      return {
        flowNodes: [...groupNodes, ...specNodes, ...noteNodes],
        flowEdges: [...flowE, ...internalSubEdges],
      };
    }

    if (!machine || !activeMachineKey) {
      return { flowNodes: [] as Node[], flowEdges: [] as Edge[] };
    }

    const activeMachinePref = machineLayoutPrefs[activeMachineKey] ?? {
      direction: 'LR' as MachineLayoutDirection,
      maxNodesPerLine: null,
    };
    const baseLayout = defaultMachineLayout(machine, activeMachinePref);
    const savedLayout = {
      ...stateDoc.layouts[activeMachineKey],
      ...layoutSessionPositions[activeMachineKey],
    };
    const diags = getDiagnosticsForMachine(activeMachineKey);
    const errorUids = new Set(
      diags
        .filter((d) => d.severity === 'error' && d.targetKind === 'state' && d.targetId)
        .map((d) => d.targetId!),
    );
    const outDegree = new Map<string, number>();
    for (const tr of machine.transitions) {
      outDegree.set(tr.fromUid, (outDegree.get(tr.fromUid) ?? 0) + 1);
    }

    const driftOverlay =
      !liveOverlayDiff && activeMachineKey
        ? computeDriftCalibrationOverlay(
            machine,
            getPendingDriftProposals(stateDoc.revisions, activeMachineKey),
          )
        : null;

    const syncOverlay =
      !liveOverlayDiff && !driftOverlay
        ? computeSyncCanvasOverlay(machine, syncItems, syncFocusItemId)
        : null;

    const renderStates = [
      ...machine.states.map((s) => ({ ...s, _removed: false, _drift: false })),
      ...(liveOverlayDiff?.removedStates.map((s) => ({ ...s, _removed: true, _drift: false })) ??
        []),
      ...(driftOverlay?.addedStates.map((s) => ({ ...s, _removed: false, _drift: true })) ?? []),
      ...(syncOverlay?.theirsGhostStates.map((s) => ({ ...s, _removed: false, _drift: true })) ??
        []),
    ];
    const renderEdges = [
      ...machine.transitions.map((t) => ({
        ...t,
        _removed: false,
        _drift: false,
      })),
      ...(liveOverlayDiff?.removedEdges.map((t) => ({ ...t, _removed: true, _drift: false })) ??
        []),
      ...(driftOverlay?.addedEdges.map((t) => ({ ...t, _removed: false, _drift: true })) ?? []),
      ...(syncOverlay?.theirsGhostEdges.map((t) => ({ ...t, _removed: false, _drift: true })) ??
        []),
    ];

    const nodeW = 196;
    const heightOfState = (s: { nestKey?: string }): number => (s.nestKey ? 70 : 42);
    const posByUid = new Map<string, { x: number; y: number }>();
    const sizeByUid = new Map<string, { w: number; h: number }>();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    renderStates.forEach((s, idx) => {
      const p = savedLayout[s.uid] ??
        baseLayout[s.uid] ?? { x: 180 + (idx % 3) * 310, y: 150 + Math.floor(idx / 3) * 195 };
      const h = heightOfState(s);
      posByUid.set(s.uid, p);
      sizeByUid.set(s.uid, { w: nodeW, h });
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + nodeW);
      maxY = Math.max(maxY, p.y + h);
    });

    const topPad = 90;
    let frameX = Number.isFinite(minX) ? minX - 54 : 120;
    let frameY = Number.isFinite(minY) ? minY - topPad : 96;
    let frameW = Number.isFinite(maxX) ? maxX - frameX + 54 : 680;
    let frameH = Number.isFinite(maxY) ? maxY - frameY + 64 : 420;

    const tabRootKey = activeTab?.kind === 'machine' ? activeTab.targetId : '';
    const tabRootDraft = tabRootKey ? stateDoc.machines[tabRootKey] : undefined;
    const tabRootLabel =
      tabRootDraft?.current?.capability ?? tabRootDraft?.current?.ruleTitle ?? tabRootKey;
    const parentCtx = getParentNestContext(
      nestStack,
      tabRootKey,
      tabRootLabel,
      (key) => stateDoc.machines[key]?.current ?? stateDoc.machines[key]?.baseline ?? null,
    );

    const nested = nestStack.length > 0;
    const boundaryNode: Node<MachineBoundaryNodeData> = {
      id: '__machine_boundary__',
      type: 'machineBoundary',
      position: { x: frameX, y: frameY },
      width: frameW,
      height: frameH,
      draggable: false,
      selectable: false,
      zIndex: 1,
      data: {
        title: `${machine.capability} · ${machine.ruleTitle}`,
        file: stateDoc.machines[activeMachineKey]?.sourceFile ?? '',
        width: frameW,
        height: frameH,
        nested,
        hostName: parentCtx?.hostName,
      },
    };

    const upstreamCaps = parentCtx
      ? parentCtx.incoming.map((n) => n.uid)
      : Array.from(
          new Set(macroEdges.filter((e) => e.to === machine.capability).map((e) => e.from)),
        ).slice(0, 3);
    const downstreamCaps = parentCtx
      ? parentCtx.outgoing.map((n) => n.uid)
      : Array.from(
          new Set(macroEdges.filter((e) => e.from === machine.capability).map((e) => e.to)),
        ).slice(0, 3);

    const portalNodes: Node<PortalPillNodeData>[] = [
      ...upstreamCaps.map((cap, idx) => ({
        id: `portal:up:${cap}`,
        type: 'portalPill' as const,
        position: {
          x: frameX - 224,
          y: frameY + Math.max(48, frameH / 2 - ((upstreamCaps.length - 1) * 86) / 2) + idx * 86,
        },
        width: 156,
        height: 52,
        draggable: false,
        selectable: false,
        zIndex: 6,
        data: {
          direction: 'upstream' as const,
          capId: cap,
          label: parentCtx ? (parentCtx.incoming.find((n) => n.uid === cap)?.name ?? cap) : cap,
          edgeLabel: parentCtx
            ? parentCtx.incoming.find((n) => n.uid === cap)?.edgeLabel
            : undefined,
          parentCtx: Boolean(parentCtx),
          onSelect: (altKey: boolean) => {
            const pid = `portal:up:${cap}`;
            setSelectedNodeId(pid);
            setSelectedEdgeId(null);
            if (altKey) {
              setPinnedAltFocus((prev) =>
                prev?.kind === 'node' && prev.id === pid ? null : { kind: 'node', id: pid },
              );
            } else {
              setPinnedAltFocus(null);
            }
          },
          onPreview: (anchorEl: HTMLElement) =>
            setPortalPopover((prev) =>
              prev && prev.capId === cap && prev.direction === 'upstream'
                ? null
                : {
                    capId: cap,
                    direction: 'upstream',
                    anchorEl,
                    evidence: extractPortalEvidence(
                      machine.capability,
                      'upstream',
                      cap,
                      macroEdges,
                    ),
                  },
            ),
          onReturn: parentCtx ? () => jumpNestLevel(parentCtx.parentIdx, cap) : undefined,
        },
      })),
      ...downstreamCaps.map((cap, idx) => ({
        id: `portal:dn:${cap}`,
        type: 'portalPill' as const,
        position: {
          x: frameX + frameW + 64,
          y: frameY + Math.max(48, frameH / 2 - ((downstreamCaps.length - 1) * 86) / 2) + idx * 86,
        },
        width: 156,
        height: 52,
        draggable: false,
        selectable: false,
        zIndex: 6,
        data: {
          direction: 'downstream' as const,
          capId: cap,
          label: parentCtx ? (parentCtx.outgoing.find((n) => n.uid === cap)?.name ?? cap) : cap,
          edgeLabel: parentCtx
            ? parentCtx.outgoing.find((n) => n.uid === cap)?.edgeLabel
            : undefined,
          parentCtx: Boolean(parentCtx),
          onSelect: (altKey: boolean) => {
            const pid = `portal:dn:${cap}`;
            setSelectedNodeId(pid);
            setSelectedEdgeId(null);
            if (altKey) {
              setPinnedAltFocus((prev) =>
                prev?.kind === 'node' && prev.id === pid ? null : { kind: 'node', id: pid },
              );
            } else {
              setPinnedAltFocus(null);
            }
          },
          onPreview: (anchorEl: HTMLElement) =>
            setPortalPopover((prev) =>
              prev && prev.capId === cap && prev.direction === 'downstream'
                ? null
                : {
                    capId: cap,
                    direction: 'downstream',
                    anchorEl,
                    evidence: extractPortalEvidence(
                      machine.capability,
                      'downstream',
                      cap,
                      macroEdges,
                    ),
                  },
            ),
          onReturn: parentCtx ? () => jumpNestLevel(parentCtx.parentIdx, cap) : undefined,
        },
      })),
    ];

    const portalEdges: Edge<ObstacleEdgeData>[] = [
      ...upstreamCaps.map((cap, idx) => {
        const edgeId = `portal-edge:up:${cap}`;
        const py =
          frameY + Math.max(48, frameH / 2 - ((upstreamCaps.length - 1) * 86) / 2) + idx * 86 + 26;
        const sx = frameX - 66;
        const tx = frameX - 3;
        return {
          id: edgeId,
          source: `portal:up:${cap}`,
          target: '__machine_boundary__',
          targetHandle: 'portal-in',
          type: 'obstacleEdge',
          data: {
            label: '',
            dPath: `M ${Math.round(sx)} ${Math.round(py)} L ${Math.round(tx)} ${Math.round(py)}`,
            lx: (sx + tx) / 2,
            ly: py,
            stroke: contrastPalette.edgeDefault,
            dashed: true,
            onSelect: (altKey = false) => {
              setSelectedEdgeId(edgeId);
              setSelectedNodeId(null);
              if (altKey) {
                setPinnedAltFocus((prev) =>
                  prev?.kind === 'edge' && prev.id === edgeId ? null : { kind: 'edge', id: edgeId },
                );
              } else {
                setPinnedAltFocus(null);
              }
            },
          },
        };
      }),
      ...downstreamCaps.map((cap, idx) => {
        const edgeId = `portal-edge:dn:${cap}`;
        const py =
          frameY +
          Math.max(48, frameH / 2 - ((downstreamCaps.length - 1) * 86) / 2) +
          idx * 86 +
          26;
        const sx = frameX + frameW + 3;
        const tx = frameX + frameW + 60;
        return {
          id: edgeId,
          source: '__machine_boundary__',
          sourceHandle: 'portal-out',
          target: `portal:dn:${cap}`,
          type: 'obstacleEdge',
          data: {
            label: '',
            dPath: `M ${Math.round(sx)} ${Math.round(py)} L ${Math.round(tx)} ${Math.round(py)}`,
            lx: (sx + tx) / 2,
            ly: py,
            stroke: contrastPalette.edgeDefault,
            dashed: true,
            onSelect: (altKey = false) => {
              setSelectedEdgeId(edgeId);
              setSelectedNodeId(null);
              if (altKey) {
                setPinnedAltFocus((prev) =>
                  prev?.kind === 'edge' && prev.id === edgeId ? null : { kind: 'edge', id: edgeId },
                );
              } else {
                setPinnedAltFocus(null);
              }
            },
          },
        };
      }),
    ];

    const stateNodes: Node<StateNodeData>[] = renderStates.map((s) => {
      const pos = posByUid.get(s.uid)!;
      const sz = sizeByUid.get(s.uid)!;
      const diffBadge: StateNodeData['diffBadge'] = s._removed
        ? 'removed'
        : s._drift || liveOverlayDiff?.addedStateUids.includes(s.uid)
          ? 'added'
          : liveOverlayDiff?.changedStateUids.includes(s.uid)
            ? 'changed'
            : undefined;
      const cCount = stateDoc.comments.filter(
        (c) =>
          c.status === 'open' &&
          c.anchor.kind === 'state' &&
          c.anchor.machineKey === activeMachineKey &&
          c.anchor.stateUid === s.uid,
      ).length;
      const isInit = machine.initialStateUid === s.uid;
      const heuristicTerminal = !isInit && (outDegree.get(s.uid) ?? 0) === 0;
      const isTerm = s.nodeKind === '终态' || s.nodeKind === '异常终态' || heuristicTerminal;
      const visualRole = resolveNodeVisualRole({
        nodeKind: s.nodeKind,
        initial: isInit,
        heuristicTerminal,
      });
      const isSyncOurs = syncOverlay?.oursStateNames.includes(s.name) === true && !s._drift;
      const isSyncTheirs = Boolean(syncOverlay) && s._drift;
      const isSyncFocus = syncOverlay?.focusStateUid === s.uid;
      const syncPulse: StateNodeData['syncPulse'] = isSyncFocus
        ? 'focus'
        : isSyncTheirs
          ? 'theirs'
          : isSyncOurs
            ? 'ours'
            : undefined;
      return {
        id: s.uid,
        type: 'stateNode',
        position: pos,
        width: sz.w,
        height: sz.h,
        zIndex: 4,
        selected: false,
        data: {
          uid: s.uid,
          label: s.name,
          initial: isInit,
          terminal: isTerm,
          nodeKind: s.nodeKind,
          nestKey: s.nestKey,
          visualRole,
          diffBadge,
          simActive: mode === 'simulate' && simActiveUid === s.uid,
          hasError: errorUids.has(s.uid),
          commentCount: cCount,
          focused:
            focusStateUid === s.uid || (canvasFocus?.kind === 'state' && canvasFocus.id === s.uid),
          syncPulse,
          layoutDirection: activeMachinePref.direction,
          onDive: s.nestKey
            ? () => {
                const sub =
                  stateDoc.machines[s.nestKey!]?.current ?? stateDoc.machines[s.nestKey!]?.baseline;
                diveSubMachine(s.nestKey!, nestStepDisplayLabel(sub, s.name));
              }
            : undefined,
          onTogglePeek: s.nestKey ? () => toggleSubPeek(activeMachineKey, s.uid) : undefined,
          peekOpen: s.nestKey ? peekSubNodeIds.has(`${activeMachineKey}:${s.uid}`) : false,
          subtreeDirty: s.nestKey ? hasSubtreeChanges(s.nestKey, stateDoc.machines) : false,
          diveLabel: s.nestKey
            ? divePillLabel({
                graphKind: (
                  stateDoc.machines[s.nestKey]?.current ?? stateDoc.machines[s.nestKey]?.baseline
                )?.graphKind,
                dirty: hasSubtreeChanges(s.nestKey, stateDoc.machines),
              })
            : undefined,
          diveGraphKind: s.nestKey
            ? (stateDoc.machines[s.nestKey]?.current ?? stateDoc.machines[s.nestKey]?.baseline)
                ?.graphKind
            : undefined,
          peekSvg:
            s.nestKey && peekSubNodeIds.has(`${activeMachineKey}:${s.uid}`)
              ? (() => {
                  const sub =
                    stateDoc.machines[s.nestKey]?.current ?? stateDoc.machines[s.nestKey]?.baseline;
                  if (!sub) return undefined;
                  const lay = stateDoc.layouts[s.nestKey] ?? defaultMachineLayout(sub);
                  return buildSubPeekSvg(sub, lay);
                })()
              : undefined,
          onInlineEdit: (x, y) => {
            if (s._removed || s._drift) return;
            setInlineEditor({
              kind: 'state',
              x,
              y,
              machineKey: activeMachineKey,
              targetUid: s.uid,
              value: s.name,
            });
          },
        },
      };
    });

    const boundaryHeaderText =
      nested && parentCtx?.hostName
        ? `展开内部：${parentCtx.hostName}`
        : `当前状态机边界 · ${machine.capability} · ${machine.ruleTitle}`;
    const boundarySourceFile = stateDoc.machines[activeMachineKey]?.sourceFile ?? '';
    const boundaryHeaderW = Math.min(
      Math.max(240, frameW - 28),
      Math.max(220, estimateEdgeLabelWidth(`${boundaryHeaderText} ${boundarySourceFile}`) + 44),
    );
    const boundaryHeaderBox: RectBox = {
      x1: frameX + 10,
      y1: frameY - 16,
      x2: frameX + 14 + boundaryHeaderW,
      y2: frameY + 16,
    };

    const stateNameByUid = new Map<string, string>();
    const allStateBoxes: RectBox[] = renderStates.map((os) => {
      stateNameByUid.set(os.uid, os.name);
      const p = posByUid.get(os.uid)!;
      const sz = sizeByUid.get(os.uid)!;
      return { x1: p.x - 4, y1: p.y - 4, x2: p.x + sz.w + 4, y2: p.y + sz.h + 4 };
    });
    allStateBoxes.push(boundaryHeaderBox);
    const stateNodeBoxes: Record<string, RectBox> = {};
    for (const os of renderStates) {
      const p = posByUid.get(os.uid);
      const sz = sizeByUid.get(os.uid);
      if (p && sz) {
        stateNodeBoxes[os.uid] = { x1: p.x, y1: p.y, x2: p.x + sz.w, y2: p.y + sz.h };
      }
    }

    const placedLabels: RectBox[] = [];
    const selfLoopGeom = new Map<string, { dPath: string; lx: number; ly: number }>();
    for (const t of renderEdges) {
      if (t.fromUid !== t.toUid) continue;
      const aPos = posByUid.get(t.fromUid);
      const aSz = sizeByUid.get(t.fromUid);
      if (!aPos || !aSz) continue;
      const ax = aPos.x + aSz.w / 2;
      const bendOffset = stateDoc.edgeBends?.[activeMachineKey]?.[t.uid];
      const sx = ax - 24;
      const sy = aPos.y;
      const tx = ax + 24;
      const ty = aPos.y;
      const loopW = 58 + (bendOffset?.dx ?? 0);
      const loopH = 66 - (bendOffset?.dy ?? 0);
      const edgePath = `M ${Math.round(sx)} ${Math.round(sy)} C ${Math.round(sx - loopW)} ${Math.round(sy - loopH)}, ${Math.round(tx + loopW)} ${Math.round(ty - loopH)}, ${Math.round(tx)} ${Math.round(ty)}`;
      const rawLx = ax + (bendOffset?.dx ?? 0) * 0.5;
      const rawLy = sy - Math.max(26, loopH * 0.85);
      const label = formatTransitionLabel(t.event, t.condition);
      const lblW = label.length * 7.2 + 18;
      const lp = resolveLabelPosition(rawLx, rawLy, lblW, 22, placedLabels, allStateBoxes);
      placedLabels.push({
        x1: lp.lx - lblW / 2,
        y1: lp.ly - 11,
        x2: lp.lx + lblW / 2,
        y2: lp.ly + 11,
      });
      const edgeDomId = `${t.uid}${t._removed ? '-rem' : t._drift ? '-drift' : ''}`;
      selfLoopGeom.set(edgeDomId, { dPath: edgePath, lx: lp.lx, ly: lp.ly });
    }

    const batchMachineRouting = routeMachineEdgesBatch({
      nodes: stateNodeBoxes,
      edges: renderEdges
        .filter((t) => t.fromUid !== t.toUid)
        .map((t) => {
          const baseLabel = formatTransitionLabel(t.event, t.condition);
          return {
            id: `${t.uid}${t._removed ? '-rem' : t._drift ? '-drift' : ''}`,
            from: t.fromUid,
            to: t.toUid,
            fromLabel: stateNameByUid.get(t.fromUid) ?? t.fromUid,
            toLabel: stateNameByUid.get(t.toUid) ?? t.toUid,
            label: t._drift ? `[Trace] ${baseLabel}` : baseLabel,
            eventKey: t.event,
          };
        }),
      direction: activeMachinePref.direction,
      preset: edgePreset,
      existingLabelBoxes: placedLabels,
      extraObstacles: [boundaryHeaderBox],
    });

    const edgeLabelById = new Map<string, string>();
    for (const t of renderEdges) {
      const baseLabel = formatTransitionLabel(t.event, t.condition);
      const id = `${t.uid}${t._removed ? '-rem' : t._drift ? '-drift' : ''}`;
      edgeLabelById.set(id, t._drift ? `[Trace] ${baseLabel}` : baseLabel);
    }
    let routeMinX = frameX + 20;
    let routeMaxX = frameX + frameW - 20;
    let routeMinY = frameY + 28;
    let routeMaxY = frameY + frameH - 20;
    for (const route of batchMachineRouting.routes.values()) {
      for (const pt of route.polyline) {
        if (pt[0] < routeMinX) routeMinX = pt[0];
        if (pt[0] > routeMaxX) routeMaxX = pt[0];
        if (pt[1] < routeMinY) routeMinY = pt[1];
        if (pt[1] > routeMaxY) routeMaxY = pt[1];
      }
      const halfW = estimateEdgeLabelWidth(edgeLabelById.get(route.id) ?? '') / 2 + 8;
      if (route.lx - halfW < routeMinX) routeMinX = route.lx - halfW;
      if (route.lx + halfW > routeMaxX) routeMaxX = route.lx + halfW;
      if (route.ly - 14 < routeMinY) routeMinY = route.ly - 14;
      if (route.ly + 14 > routeMaxY) routeMaxY = route.ly + 14;
    }
    const padLeft = routeMinX < frameX + 20 ? Math.ceil(frameX + 20 - routeMinX) : 0;
    const padRight =
      routeMaxX > frameX + frameW - 20 ? Math.ceil(routeMaxX - (frameX + frameW - 20)) : 0;
    const padTop = routeMinY < frameY + 28 ? Math.ceil(frameY + 28 - routeMinY) : 0;
    const padBottom =
      routeMaxY > frameY + frameH - 20 ? Math.ceil(routeMaxY - (frameY + frameH - 20)) : 0;
    if (padLeft > 0 || padRight > 0 || padTop > 0 || padBottom > 0) {
      frameX -= padLeft;
      frameW += padLeft + padRight;
      frameY -= padTop;
      frameH += padTop + padBottom;
      boundaryNode.position = { x: frameX, y: frameY };
      boundaryNode.width = frameW;
      boundaryNode.height = frameH;
      boundaryNode.data = { ...boundaryNode.data, width: frameW, height: frameH };
      for (const pn of portalNodes) {
        if (pn.data.direction === 'upstream' && padLeft > 0) {
          pn.position = { ...pn.position, x: pn.position.x - padLeft };
        } else if (pn.data.direction === 'downstream' && padRight > 0) {
          pn.position = { ...pn.position, x: pn.position.x + padRight };
        }
      }
    }

    for (const node of stateNodes) {
      const slots = batchMachineRouting.nodePorts.get(node.id);
      if (slots && slots.length > 0) {
        (node.data as StateNodeData).portSlots = slots;
      }
    }

    const flowE: Edge<ObstacleEdgeData>[] = [];
    for (const t of renderEdges) {
      const aPos = posByUid.get(t.fromUid);
      const bPos = posByUid.get(t.toUid);
      const aSz = sizeByUid.get(t.fromUid);
      const bSz = sizeByUid.get(t.toUid);
      if (!aPos || !bPos || !aSz || !bSz) continue;
      const bendOffset = stateDoc.edgeBends?.[activeMachineKey]?.[t.uid];
      const label = formatTransitionLabel(t.event, t.condition);
      const edgeDomId = `${t.uid}${t._removed ? '-rem' : t._drift ? '-drift' : ''}`;
      const selfLoop = t.fromUid === t.toUid ? selfLoopGeom.get(edgeDomId) : undefined;
      const preRouted =
        t.fromUid !== t.toUid ? batchMachineRouting.routes.get(edgeDomId) : undefined;
      const edgePath = selfLoop?.dPath ?? preRouted?.d ?? '';
      const lp = selfLoop
        ? { lx: selfLoop.lx, ly: selfLoop.ly }
        : preRouted
          ? { lx: preRouted.lx, ly: preRouted.ly }
          : { lx: 0, ly: 0 };
      const isAdded = liveOverlayDiff?.addedEdgeUids.includes(t.uid) === true || t._drift;
      const simClickable =
        mode === 'simulate' && t.fromUid === simActiveUid && !t._removed && !t._drift;
      const isSyncOursEdge = syncOverlay?.oursEdgeUids.includes(t.uid) === true;
      const isSyncTheirsEdge = Boolean(syncOverlay) && t._drift;
      const isSyncFocusEdge = syncOverlay?.focusEdgeUid === t.uid;
      const syncPulse: ObstacleEdgeData['syncPulse'] = isSyncFocusEdge
        ? 'focus'
        : isSyncTheirsEdge
          ? 'theirs'
          : isSyncOursEdge
            ? 'ours'
            : undefined;
      const isEdgeFocused = canvasFocus?.kind === 'edge' && canvasFocus.id === t.uid;
      const inkColor =
        preRouted?.color ??
        pickMachineEdgeInkColor(
          stateNameByUid.get(t.fromUid) ?? t.fromUid,
          stateNameByUid.get(t.toUid) ?? t.toUid,
          label,
        );
      const normalizedKind = (t.edgeKind ?? '').trim();
      const hasSemanticPriorityStroke = Boolean(
        t._removed ||
        isSyncTheirsEdge ||
        isAdded ||
        isSyncFocusEdge ||
        isSyncOursEdge ||
        simClickable ||
        (normalizedKind !== '' && normalizedKind !== '正常'),
      );
      const edgeKindStyle = edgeStrokeForKind(t.edgeKind, inkColor);
      const edgeStroke = t._removed
        ? '#dc2626'
        : isSyncTheirsEdge || isAdded
          ? '#15803d'
          : isSyncFocusEdge
            ? '#14171f'
            : isSyncOursEdge
              ? '#9a5b13'
              : simClickable
                ? '#2f54eb'
                : edgeKindStyle.stroke;
      const edgeDashed = t._removed || t._drift || edgeKindStyle.dashed;
      flowE.push({
        id: edgeDomId,
        source: t.fromUid,
        target: t.toUid,
        sourceHandle: preRouted?.sourceHandle,
        targetHandle: preRouted?.targetHandle,
        type: 'obstacleEdge',
        zIndex: preRouted?.isBackEdge ? 0 : 1,
        selected: isEdgeFocused,
        className: isEdgeFocused ? 'selected' : undefined,
        data: {
          focused: isEdgeFocused,
          label: t._drift ? `[Trace] ${label}` : label,
          dPath: edgePath,
          lx: lp.lx,
          ly: lp.ly,
          precomputed: Boolean(preRouted),
          onHoverChange: handleEdgeLabelHover,
          isBackEdge: preRouted?.isBackEdge,
          busGroupId: preRouted?.busGroupId,
          accentColor: hasSemanticPriorityStroke ? undefined : inkColor,
          stroke: edgeStroke,
          dashed: edgeDashed,
          machineKey: activeMachineKey,
          edgeUid: t.uid,
          bendOffset,
          labelLane: 0,
          simClickable,
          syncPulse,
          onSimClick: () => triggerSimEvent(t.event),
          onBendDrag:
            !t._removed && !t._drift
              ? (next) => updateEdgeBend(activeMachineKey, t.uid, next)
              : undefined,
          onDoubleClick:
            !t._removed && !t._drift
              ? (x, y) =>
                  setInlineEditor({
                    kind: 'edge',
                    x,
                    y,
                    machineKey: activeMachineKey,
                    targetUid: t.uid,
                    value: label,
                  })
              : undefined,
          onSelect: (altKey = false) => {
            setSelectedEdgeId(edgeDomId);
            setSelectedNodeId(null);
            if (altKey) {
              setPinnedAltFocus((prev) =>
                prev?.kind === 'edge' && prev.id === edgeDomId
                  ? null
                  : { kind: 'edge', id: edgeDomId },
              );
            } else {
              setPinnedAltFocus(null);
            }
          },
          onContextMenu: (x, y) => openMachineEdgeMenuRef.current(x, y, t.uid, label),
        },
      });
    }

    const parentContextNode: Node<ParentContextFrameNodeData> | undefined = nested
      ? (() => {
          const group = nestGroupFrameRect(
            { x: frameX, y: frameY, w: frameW, h: frameH },
            upstreamCaps.length > 0,
            downstreamCaps.length > 0,
          );
          return {
            id: '__parent_context__',
            type: 'parentContext' as const,
            position: { x: group.x, y: group.y },
            width: group.w,
            height: group.h,
            draggable: false,
            selectable: false,
            zIndex: 0,
            data: {
              width: group.w,
              height: group.h,
              levelLabel: nestLevelLabel(nestStack.length),
              crumbs: nestFrameCrumbItems(tabRootKey, tabRootLabel, nestStack, (key) => {
                const draft = stateDoc.machines[key];
                return draft?.current ?? draft?.baseline ?? null;
              }),
              onJumpOut: () => jumpNestLevel(nestStack.length - 2, parentCtx?.hostUid),
              onJumpToLevel: (idx: number) => jumpNestLevel(idx),
            },
          };
        })()
      : undefined;

    return {
      flowNodes: parentContextNode
        ? [parentContextNode, boundaryNode, ...portalNodes, ...stateNodes]
        : [boundaryNode, ...portalNodes, ...stateNodes],
      flowEdges: [...portalEdges, ...flowE],
    };
  }, [
    stateDoc,
    isMacro,
    specs,
    macroEdges,
    changeScope,
    changeScopeMode,
    changeScopeRelatedMode,
    legendKindFilter,
    skin,
    machine,
    activeMachineKey,
    liveOverlayDiff,
    syncItems,
    syncFocusItemId,
    mode,
    simActiveUid,
    collapsedGroups,
    ungroupedDomains,
    expandedSpecIds,
    stickyNotes,
    viewsDoc,
    macroSessionPositions,
    layoutSessionPositions,
    activeTab?.kind,
    activeForestView,
    focusAdjacencyCapId,
    nestStack,
    focusStateUid,
    canvasFocus,
    peekSubNodeIds,
    macroMaxCols,
    macroDomainLayout,
    macroEdgeMode,
    machineLayoutPrefs,
    edgePreset,
    altHeld,
    hoveredNodeId,
    selectedMacroIds,
    openSpecTab,
    openCommentPopover,
    diveSubMachine,
    jumpNestLevel,
    toggleSubPeek,
    updateEdgeBend,
    triggerSimEvent,
    getDiagnosticsForMachine,
    handleEdgeLabelHover,
    toggleCollapseGroup,
    ungroupDomain,
    updateStickyNote,
    deleteStickyNote,
  ]);

  flowNodesRef.current = flowNodes;

  const macroPortSlotsSig = isMacro
    ? flowNodes
        .filter((n) => isMacroCapNodeType(n.type))
        .map((n) => {
          const slots = (n.data as { portSlots?: readonly MacroPortSlot[] } | undefined)?.portSlots;
          if (!slots || slots.length === 0) return '';
          return `${n.id}=${slots.map((s) => `${s.handleId}@${String(s.offsetPct)}`).join(',')}`;
        })
        .filter(Boolean)
        .join('|')
    : '';
  const macroHandlesRefreshKey = isMacro
    ? `${activeTabId}:${macroMaxCols}:${macroDomainLayout}:${macroEdgeMode}:${changeScopeMode}:${changeScopeRelatedMode}:${focusAdjacencyCapId ?? ''}:${String(specs.length)}:${String(macroEdges.length)}:${[...expandedSpecIds].toSorted().join(',')}:${macroPortSlotsSig}`
    : '';
  useEffect(() => {
    if (!isMacro) return;
    const capIds = flowNodesRef.current.filter((n) => isMacroCapNodeType(n.type)).map((n) => n.id);
    if (capIds.length === 0) return;
    const rafId = window.requestAnimationFrame(() => updateNodeInternals(capIds));
    return () => window.cancelAnimationFrame(rafId);
  }, [isMacro, macroHandlesRefreshKey, updateNodeInternals]);

  const activeMachineDir = activeMachineKey
    ? (machineLayoutPrefs[activeMachineKey]?.direction ?? 'LR')
    : 'LR';
  const machinePortSlotsSig = !isMacro
    ? flowNodes
        .filter((n) => n.type === 'stateNode')
        .map((n) => {
          const slots = (n.data as StateNodeData | undefined)?.portSlots;
          if (!slots || slots.length === 0) return '';
          return `${n.id}=${slots.map((s) => `${s.id}@${String(s.pct)}`).join(',')}`;
        })
        .filter(Boolean)
        .join('|')
    : '';
  useEffect(() => {
    if (isMacro || !activeMachineKey) return;
    const stateIds = flowNodesRef.current.filter((n) => n.type === 'stateNode').map((n) => n.id);
    if (stateIds.length === 0) return;
    const rafId = window.requestAnimationFrame(() => updateNodeInternals(stateIds));
    return () => window.cancelAnimationFrame(rafId);
  }, [isMacro, activeMachineKey, activeMachineDir, machinePortSlotsSig, updateNodeInternals]);

  useLayoutEffect(() => {
    if (draggingRef.current) return;
    setLiveNodes((prev) => {
      const session = isMacro
        ? macroSessionPositions
        : activeMachineKey
          ? (layoutSessionPositions[activeMachineKey] ?? {})
          : {};
      if (prev.length === 0 || Object.keys(session).length === 0) return flowNodes;
      const prevById = new Map(prev.map((n) => [n.id, n]));
      const pinnedNodes = flowNodes.map((n) => {
        if (!isMacroCapNodeType(n.type) && n.type !== 'stateNode' && n.type !== 'stickyNote') {
          return n;
        }
        const pinned = session[n.id] ?? prevById.get(n.id)?.position;
        if (!pinned) return n;
        return { ...n, position: pinned };
      });
      if (isMacro) {
        const { w: cardW, h: cardH } = macroCardSize();
        return fitMacroGroupFrames(pinnedNodes, cardW, cardH);
      }
      return pinnedNodes;
    });
  }, [flowNodes, isMacro, activeMachineKey, macroSessionPositions, layoutSessionPositions]);

  const hasNodes = flowNodes.length > 0;
  useEffect(() => {
    if (!hasNodes) return;
    let raf1 = 0;
    let raf2 = 0;
    const saved = useStudioStore.getState().viewports[viewKey];
    if (saved) {
      fittedInitialViewRef.current = viewKey;
      raf1 = requestAnimationFrame(() => {
        void rf.setViewport(saved, { duration: 0 });
        setZoomPercent(Math.round(saved.zoom * 100));
      });
    } else if (fittedInitialViewRef.current !== viewKey) {
      fittedInitialViewRef.current = viewKey;
      const pad = nestStack.length > 0 ? 0.28 : 0.18;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          void rf.fitView({ padding: pad, duration: 220 }).then(() => {
            setZoomPercent(Math.round(rf.getViewport().zoom * 100));
          });
        });
      });
    }
    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      const pending = pendingUserViewportRef.current;
      if (pending && pending.viewKey === viewKey) {
        pendingUserViewportRef.current = null;
        setViewportForView(viewKey, pending.vp);
      }
    };
  }, [viewKey, hasNodes, nestStack.length, rf, setZoomPercent, setViewportForView]);

  useEffect(() => {
    if (!canvasFocus || canvasFocus.kind !== 'forest' || !isMacro) return;
    const id = canvasFocus.id;
    const t = window.setTimeout(() => {
      const node = rf.getNode(id);
      if (!node) return;
      const w = node.measured?.width ?? node.width ?? 220;
      const h = node.measured?.height ?? node.height ?? 120;
      void rf.setCenter(node.position.x + w / 2, node.position.y + h / 2, {
        zoom: 1,
        duration: 180,
      });
    }, 280);
    return () => window.clearTimeout(t);
  }, [canvasFocus, isMacro, rf]);

  useEffect(() => {
    if (!canvasFocus) return;
    if (canvasFocus.kind !== 'macro-edge' && canvasFocus.kind !== 'edge') return;
    const id = canvasFocus.id;
    if (!flowEdges.some((e) => e.id === id)) return;
    const t = window.setTimeout(() => {
      if (rfStore.getState().edgeLookup.get(id)) {
        rfStore.getState().addSelectedEdges([id]);
      }
      const srcTgt = rf.getEdge(id);
      if (!srcTgt) return;
      const src = rf.getNode(srcTgt.source);
      const tgt = rf.getNode(srcTgt.target);
      if (src && tgt) {
        void rf.setCenter(
          (src.position.x + tgt.position.x) / 2 + 80,
          (src.position.y + tgt.position.y) / 2 + 40,
          { zoom: 1, duration: 180 },
        );
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [canvasFocus, flowEdges, rf, rfStore]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const { w: cardW, h: cardH } = macroCardSize();
      const apply = (): void =>
        setLiveNodes((nds) => {
          const base = nds.length > 0 ? nds : flowNodesRef.current;
          const next = applyNodeChanges(changes, base);
          return isMacro ? fitMacroGroupFrames(next, cardW, cardH) : next;
        });
      if (draggingRef.current && changes.some((c) => c.type === 'position')) {
        flushSync(apply);
      } else {
        apply();
      }
      for (const ch of changes) {
        if (ch.type === 'select' && ch.selected) {
          setSelectedNodeId(ch.id);
          setSelectedEdgeId(null);
        }
      }
    },
    [isMacro],
  );

  const handleSelectionChange = useCallback(
    ({ nodes: selNodes }: { nodes: Node[]; edges: Edge[] }) => {
      const next = isMacro
        ? selNodes.filter((n) => isMacroCapNodeType(n.type)).map((n) => n.id)
        : [];
      setSelectedMacroIds((prev) =>
        prev.length === next.length && prev.every((id, idx) => id === next[idx]) ? prev : next,
      );
    },
    [isMacro],
  );

  const onConnect = useCallback(
    (conn: Connection) => {
      connectingFromRef.current = null;
      if (!conn.source || !conn.target) return;
      if (isMacro) {
        addManualLink(conn.source, conn.target, '人工参考');
        return;
      }
      if (!activeMachineKey) return;
      connectStates(activeMachineKey, conn.source, conn.target, '流转');
    },
    [isMacro, activeMachineKey, connectStates, addManualLink],
  );

  const onConnectEnd = useCallback(
    (event: globalThis.MouseEvent | TouchEvent) => {
      const fromUid = connectingFromRef.current;
      connectingFromRef.current = null;
      if (!fromUid) return;
      const targetEl = event.target as HTMLElement | null;
      if (!targetEl?.classList.contains('react-flow__pane')) return;
      const clientX =
        'clientX' in event ? event.clientX : (event.changedTouches[0]?.clientX ?? 400);
      const clientY =
        'clientY' in event ? event.clientY : (event.changedTouches[0]?.clientY ?? 300);
      const flowPos = rf.screenToFlowPosition({ x: clientX, y: clientY });
      if (isMacro) {
        setRadialMenu({
          x: clientX,
          y: clientY,
          items: [
            {
              id: 'draft-machine',
              label: '+ 状态机草稿',
              icon: <Workflow size={12} />,
              onSelect: () => recordMacroDraftNote(`新建状态机规格草稿（由 ${fromUid} 关联引出）`),
            },
            {
              id: 'draft-flow',
              label: '+ 流程图草稿',
              icon: <GitMerge size={12} />,
              onSelect: () => recordMacroDraftNote(`新建流程图规格草稿（由 ${fromUid} 关联引出）`),
            },
            {
              id: 'draft-decision',
              label: '+ 决策表草稿',
              icon: <Table2 size={12} />,
              onSelect: () => recordMacroDraftNote(`新建决策表规格草稿（由 ${fromUid} 关联引出）`),
            },
            {
              id: 'draft-doc',
              label: '+ 规则草稿',
              icon: <FileText size={12} />,
              onSelect: () => recordMacroDraftNote(`新建规则文档草稿（由 ${fromUid} 关联引出）`),
            },
            {
              id: 'draft-note',
              label: '+ 贴便签',
              icon: <StickyNote size={12} />,
              onSelect: () => addStickyNote(Math.round(flowPos.x), Math.round(flowPos.y)),
            },
          ],
        });
        return;
      }
      if (!activeMachineKey || !machine) return;
      setRadialMenu({
        x: clientX,
        y: clientY,
        items: isFlow
          ? [
              {
                id: 'spawn-step',
                label: '新步骤',
                icon: <Plus size={12} />,
                onSelect: () =>
                  spawnStateAt(activeMachineKey, '新步骤', flowPos, {
                    connectFromUid: fromUid,
                    event: '继续',
                  }),
              },
              {
                id: 'spawn-gw',
                label: '条件判断',
                icon: <Diamond size={12} />,
                onSelect: () =>
                  spawnStateAt(activeMachineKey, '条件判断', flowPos, {
                    nodeKind: '判断',
                    connectFromUid: fromUid,
                    event: '判断',
                  }),
              },
              {
                id: 'spawn-end',
                label: '结束节点',
                icon: <Target size={12} />,
                onSelect: () =>
                  spawnStateAt(activeMachineKey, '已完成', flowPos, {
                    connectFromUid: fromUid,
                    event: '完成',
                  }),
              },
            ]
          : [
              {
                id: 'spawn-state',
                label: '普通状态',
                icon: <CircleDot size={12} />,
                onSelect: () =>
                  spawnStateAt(activeMachineKey, '新状态', flowPos, {
                    connectFromUid: fromUid,
                    event: '流转',
                  }),
              },
              {
                id: 'spawn-condition',
                label: '条件分支',
                icon: <GitBranch size={12} />,
                onSelect: () =>
                  spawnStateAt(activeMachineKey, '分支状态', flowPos, {
                    connectFromUid: fromUid,
                    event: '条件触发',
                    condition: '条件成立',
                  }),
              },
              {
                id: 'spawn-term',
                label: '终态节点',
                icon: <Target size={12} />,
                onSelect: () =>
                  spawnStateAt(activeMachineKey, '已结束', flowPos, {
                    connectFromUid: fromUid,
                    event: '完成',
                  }),
              },
            ],
      });
    },
    [isMacro, activeMachineKey, machine, rf, spawnStateAt, recordMacroDraftNote, addStickyNote],
  );

  const handlePaneContextMenu = (e: MouseEvent | globalThis.MouseEvent): void => {
    e.preventDefault();
    const flowPos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    if (isMacro) {
      setRadialMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            id: 'add-note',
            label: '贴便签',
            icon: <StickyNote size={12} />,
            onSelect: () => addStickyNote(Math.round(flowPos.x), Math.round(flowPos.y)),
          },
          {
            id: 'fit-view',
            label: '整理并适配',
            icon: <Maximize2 size={12} />,
            onSelect: () => {
              resetLayoutForScope('__macro__');
              clearViewportForView('macro');
              setTimeout(() => void rf.fitView({ padding: 0.18, duration: 220 }), 40);
            },
          },
          {
            id: 'open-dag',
            label: '变更依赖',
            icon: <Network size={12} />,
            onSelect: () => setDagPanelOpen(true),
          },
          {
            id: 'share-macro',
            label: '分享状态',
            icon: <Share2 size={12} />,
            onSelect: () => openShareModal({ kind: 'macro', targetId: 'default', title: '主视图' }),
          },
        ],
      });
      return;
    }

    if (!activeMachineKey || !machine) return;
    setRadialMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'new-node',
          label: isFlow ? '+ 步骤' : '+ 状态',
          icon: <Plus size={12} />,
          onSelect: () => spawnStateAt(activeMachineKey, isFlow ? '新步骤' : '新状态', flowPos),
        },
        {
          id: 'new-gw-term',
          label: isFlow ? '+ 条件判断' : '+ 终态',
          icon: isFlow ? <Diamond size={12} /> : <Target size={12} />,
          onSelect: () =>
            spawnStateAt(activeMachineKey, isFlow ? '条件判断' : '已结束', flowPos, {
              nodeKind: isFlow ? '判断' : '终态',
            }),
        },
        {
          id: 'comment-machine',
          label: '留评论',
          icon: <MessageSquare size={12} />,
          onSelect: () =>
            openCommentPopover(
              { kind: 'machine', machineKey: activeMachineKey },
              activeMachineKey,
              e.clientX,
              e.clientY,
            ),
        },
        {
          id: 'reset-machine-layout',
          label: '整理布局',
          icon: <RotateCcw size={12} />,
          onSelect: () => {
            resetLayoutForScope(activeMachineKey);
            clearViewportForView(viewKey);
            setTimeout(() => void rf.fitView({ padding: 0.18, duration: 220 }), 40);
          },
        },
        {
          id: 'share-machine',
          label: '分享状态',
          icon: <Share2 size={12} />,
          onSelect: () =>
            openShareModal({
              kind: 'machine',
              targetId: activeMachineKey,
              title: activeMachineKey,
            }),
        },
      ],
    });
  };

  const paintMarqueeBox = (x1: number, y1: number, x2: number, y2: number): void => {
    const box = marqueeElRef.current;
    if (!box) return;
    box.classList.remove('is-hidden');
    box.style.left = `${Math.min(x1, x2)}px`;
    box.style.top = `${Math.min(y1, y2)}px`;
    box.style.width = `${Math.abs(x2 - x1)}px`;
    box.style.height = `${Math.abs(y2 - y1)}px`;
  };

  const hideMarqueeBox = (): void => {
    const box = marqueeElRef.current;
    if (!box) return;
    box.classList.add('is-hidden');
    box.style.width = '0px';
    box.style.height = '0px';
  };

  /** Demo stage mousedown: Shift+empty → marquee; empty → pan. Cards never reach here. */
  const handleMacroPaneMouseDown = (e: MouseEvent): void => {
    if (!isMacro || e.button !== 0) return;
    const target = e.target;
    if (!(target instanceof HTMLElement) || !target.classList.contains('react-flow__pane')) {
      return;
    }
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;

    if (e.shiftKey) {
      const base = new Set(selectedMacroIds);
      let moved = false;
      paintMarqueeBox(sx, sy, sx, sy);
      startDragSession(
        (m) => {
          if (Math.hypot(m.clientX - sx, m.clientY - sy) > 4) moved = true;
          const x1 = Math.min(sx, m.clientX);
          const y1 = Math.min(sy, m.clientY);
          const x2 = Math.max(sx, m.clientX);
          const y2 = Math.max(sy, m.clientY);
          paintMarqueeBox(x1, y1, x2, y2);
          if (!moved) return;
          const next = new Set(base);
          document
            .querySelectorAll<HTMLElement>(
              '.react-flow__node-specCard, .react-flow__node-capabilityContainer',
            )
            .forEach((el) => {
              const id = el.dataset.id;
              if (!id) return;
              if (marqueeOverlaps({ x1, y1, x2, y2 }, el.getBoundingClientRect())) next.add(id);
            });
          setSelectedMacroIds([...next]);
        },
        () => {
          hideMarqueeBox();
          if (moved) skipMacroPaneClearRef.current = true;
        },
      );
      return;
    }

    const vp = rf.getViewport();
    let moved = false;
    startDragSession(
      (m) => {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) > 3) moved = true;
        void rf.setViewport({
          x: vp.x + (m.clientX - sx),
          y: vp.y + (m.clientY - sy),
          zoom: vp.zoom,
        });
      },
      () => {
        if (moved) {
          const next = rf.getViewport();
          setViewportForView(viewKey, { x: next.x, y: next.y, zoom: next.zoom });
        }
      },
    );
  };

  const commitInlineEditor = (): void => {
    if (!inlineEditor) return;
    const raw = inlineEditor.value.trim();
    if (inlineEditor.kind === 'state') {
      if (raw) renameState(inlineEditor.machineKey, inlineEditor.targetUid, raw);
    } else {
      const m = /^([^[\]]+?)(?:\s*\[([^\]]*)\])?$/u.exec(raw);
      const ev = m?.[1]?.trim() || raw || '流转';
      const gd = m?.[2]?.trim() || undefined;
      editEdge(inlineEditor.machineKey, inlineEditor.targetUid, ev, gd);
    }
    setInlineEditor(null);
  };

  openMachineNodeMenuRef.current = (clientX, clientY, stateUid) => {
    if (!activeMachineKey || !machine) return;
    const st = machine.states.find((x) => x.uid === stateUid);
    if (!st) return;
    const anchor: SemanticAnchor = {
      kind: 'state',
      machineKey: activeMachineKey,
      stateUid: st.uid,
    };
    const curPos = stateDoc?.layouts[activeMachineKey]?.[st.uid] ??
      defaultMachineLayout(machine)[st.uid] ?? { x: 240, y: 180 };
    setRadialMenu({
      x: clientX,
      y: clientY,
      items: [
        {
          id: 'inspect',
          label: '查看属性',
          icon: <Eye size={12} />,
          onSelect: () => {
            setSelectedNodeId(st.uid);
            setSelectedEdgeId(null);
            setCanvasFocus({ kind: 'state', id: st.uid });
          },
        },
        {
          id: 'rename',
          label: '就地改名',
          icon: <Pencil size={12} />,
          onSelect: () =>
            setInlineEditor({
              kind: 'state',
              x: clientX,
              y: clientY,
              machineKey: activeMachineKey,
              targetUid: st.uid,
              value: st.name,
            }),
        },
        {
          id: 'spawn-downstream',
          label: '速建下游',
          icon: <ArrowRight size={12} />,
          onSelect: () =>
            spawnStateAt(
              activeMachineKey,
              isFlow ? '下游步骤' : '新状态',
              { x: curPos.x + 280, y: curPos.y },
              { connectFromUid: st.uid, event: '流转' },
            ),
        },
        {
          id: 'set-init',
          label: '设为初态',
          icon: <Flag size={12} />,
          onSelect: () => setInitialState(activeMachineKey, st.uid),
        },
        {
          id: 'toggle-gw',
          label: st.nodeKind === '判断' ? '转为状态' : '转为判断',
          icon: <Diamond size={12} />,
          onSelect: () => toggleGateway(activeMachineKey, st.uid),
        },
        {
          id: 'comment-state',
          label: '留评论',
          icon: <MessageSquare size={12} />,
          onSelect: () => openCommentPopover(anchor, st.name, clientX, clientY),
        },
        {
          id: 'share-state',
          label: '分享状态',
          icon: <Share2 size={12} />,
          onSelect: () => openShareModal({ kind: 'state', targetId: st.uid, title: st.name }),
        },
        {
          id: 'del-state',
          label: '删除节点',
          icon: <Trash2 size={12} />,
          danger: true,
          onSelect: () => deleteState(activeMachineKey, st.uid),
        },
      ],
    });
  };

  openMacroEdgeMenuRef.current = (clientX, clientY, edgeId, source, target) => {
    const isManual = activeForestView.manualLinks.some((l) => l.id === edgeId);
    setRadialMenu({
      x: clientX,
      y: clientY,
      items: [
        {
          id: 'comment-macro-edge',
          label: '留评论',
          icon: <MessageSquare size={12} />,
          onSelect: () =>
            openCommentPopover(
              { kind: 'macro-edge', edgeId },
              `${source} -> ${target}`,
              clientX,
              clientY,
            ),
        },
        {
          id: 'reset-macro-bend',
          label: '重置弧度',
          icon: <RotateCcw size={12} />,
          onSelect: () => resetEdgeBend('__macro__', edgeId),
        },
        ...(isManual
          ? [
              {
                id: 'del-manual-link',
                label: '删除参考虚线',
                icon: <Trash2 size={12} />,
                danger: true,
                onSelect: () => removeManualLink(edgeId),
              },
            ]
          : []),
      ],
    });
  };

  openMachineEdgeMenuRef.current = (clientX, clientY, edgeUid, label) => {
    if (!activeMachineKey) return;
    const midPos = rf.screenToFlowPosition({ x: clientX, y: clientY });
    setRadialMenu({
      x: clientX,
      y: clientY,
      items: [
        {
          id: 'inspect',
          label: '查看属性',
          icon: <Eye size={12} />,
          onSelect: () => {
            setSelectedEdgeId(edgeUid);
            setSelectedNodeId(null);
            setCanvasFocus({ kind: 'edge', id: edgeUid });
          },
        },
        {
          id: 'edit-edge',
          label: '改事件/条件',
          icon: <Pencil size={12} />,
          onSelect: () =>
            setInlineEditor({
              kind: 'edge',
              x: clientX,
              y: clientY,
              machineKey: activeMachineKey,
              targetUid: edgeUid,
              value: label,
            }),
        },
        {
          id: 'insert-mid',
          label: '插中间态',
          icon: <Plus size={12} />,
          onSelect: () => insertStateOnEdge(activeMachineKey, edgeUid, midPos),
        },
        {
          id: 'reverse-edge',
          label: '反转方向',
          icon: <ArrowLeftRight size={12} />,
          onSelect: () => reverseEdge(activeMachineKey, edgeUid),
        },
        {
          id: 'reset-bend',
          label: '重置弧度',
          icon: <RotateCcw size={12} />,
          onSelect: () => resetEdgeBend(activeMachineKey, edgeUid),
        },
        {
          id: 'comment-edge',
          label: '留评论',
          icon: <MessageSquare size={12} />,
          onSelect: () =>
            openCommentPopover(
              { kind: 'edge', machineKey: activeMachineKey, edgeUid },
              label,
              clientX,
              clientY,
            ),
        },
        {
          id: 'del-edge',
          label: '删除转移',
          icon: <Trash2 size={12} />,
          danger: true,
          onSelect: () => deleteEdge(activeMachineKey, edgeUid),
        },
      ],
    });
  };

  useEffect(() => {
    setPinnedAltFocus(null);
  }, [viewKey]);

  const machineAltFocus = (() => {
    if (isMacro || mode === 'simulate') return null;
    const activeTarget: MachineAltFocusTarget | null = altHeld
      ? hoveredEdgeId !== null
        ? { kind: 'edge', id: hoveredEdgeId }
        : hoveredNodeId !== null
          ? { kind: 'node', id: hoveredNodeId }
          : pinnedAltFocus
      : pinnedAltFocus;
    if (!activeTarget) return null;
    return computeMachineAdjacencyFocus(
      activeTarget,
      flowEdges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        busGroupId: (e.data as ObstacleEdgeData | undefined)?.busGroupId,
      })),
    );
  })();

  const baseNodes = liveNodes.length > 0 ? liveNodes : flowNodes;
  const trimmedFindQuery = panelFindOpen ? panelFindQuery.trim() : '';
  const visibleNodeIdSet =
    trimmedFindQuery !== ''
      ? new Set(
          baseNodes
            .filter((n) =>
              isMacro
                ? n.type === 'specCard' || n.type === 'capabilityContainer'
                : n.type === 'stateNode',
            )
            .map((n) => n.id),
        )
      : null;
  const visibleNodeMatchSet =
    visibleNodeIdSet !== null
      ? new Set(panelFindMatchIds.filter((id) => visibleNodeIdSet.has(id)))
      : new Set<string>();
  const visibleEdgeUidSet =
    !isMacro && trimmedFindQuery !== ''
      ? new Set(flowEdges.map((e) => (e.data as ObstacleEdgeData | undefined)?.edgeUid ?? e.id))
      : null;
  const visibleEdgeMatchSet =
    visibleEdgeUidSet !== null
      ? new Set(panelFindEdgeMatchIds.filter((id) => visibleEdgeUidSet.has(id)))
      : new Set<string>();
  const hasCanvasFindMatches = isMacro
    ? trimmedFindQuery !== '' && visibleNodeMatchSet.size > 0
    : trimmedFindQuery !== '' && (visibleNodeMatchSet.size > 0 || visibleEdgeMatchSet.size > 0);
  const macroFindMatchSet = hasCanvasFindMatches && isMacro ? visibleNodeMatchSet : null;
  const activeNodeFindId = !isMacro && panelFindActiveEdgeId ? null : panelFindActiveId;

  const displayedNodes = (() => {
    return baseNodes.map((n) => {
      if (n.type === 'specCard' || n.type === 'capabilityContainer') {
        const findState = resolvePanelFindState(n.id, {
          open: panelFindOpen,
          query: panelFindQuery,
          matchIds: visibleNodeMatchSet,
          activeId: panelFindActiveId,
          hasAnyCanvasMatch: hasCanvasFindMatches,
        });
        const findQuery = hasCanvasFindMatches ? trimmedFindQuery : undefined;
        const nextZ = findState === 'active' ? 12 : findState === 'match' ? 8 : n.zIndex;
        const existingOpacity = typeof n.style?.opacity === 'number' ? n.style.opacity : undefined;
        const targetOpacity =
          findState === 'dimmed'
            ? existingOpacity !== undefined
              ? Math.min(existingOpacity, 0.48)
              : 0.48
            : existingOpacity;
        const nextStyle =
          targetOpacity === existingOpacity
            ? n.style
            : targetOpacity !== undefined
              ? { ...n.style, opacity: targetOpacity }
              : n.style;
        const prevData = n.data as SpecNodeData | CapabilityContainerNodeData;
        if (
          prevData.findState === findState &&
          prevData.findQuery === findQuery &&
          n.zIndex === nextZ &&
          nextStyle === n.style
        ) {
          return n;
        }
        return {
          ...n,
          zIndex: nextZ,
          style: nextStyle,
          data: { ...prevData, findState, findQuery },
        };
      }
      if (n.type === 'subGraphCard') {
        const dimmedByFind = Boolean(
          macroFindMatchSet && (!n.parentId || !macroFindMatchSet.has(n.parentId)),
        );
        const existingOpacity = typeof n.style?.opacity === 'number' ? n.style.opacity : undefined;
        const targetOpacity = dimmedByFind
          ? existingOpacity !== undefined
            ? Math.min(existingOpacity, 0.48)
            : 0.48
          : existingOpacity;
        if (targetOpacity === existingOpacity) return n;
        return { ...n, style: { ...n.style, opacity: targetOpacity } };
      }
      if (n.type !== 'stateNode' && n.type !== 'portalPill') return n;
      const selected =
        n.id === selectedNodeId ||
        (n.type === 'stateNode' && canvasFocus?.kind === 'state' && canvasFocus.id === n.id);
      const hovered = hoveredNodeId === n.id;
      const findState =
        n.type === 'stateNode'
          ? resolvePanelFindState(n.id, {
              open: panelFindOpen,
              query: panelFindQuery,
              matchIds: visibleNodeMatchSet,
              activeId: activeNodeFindId,
              hasAnyCanvasMatch: hasCanvasFindMatches,
            })
          : hasCanvasFindMatches
            ? 'dimmed'
            : 'none';
      const findQuery = hasCanvasFindMatches ? trimmedFindQuery : undefined;
      const dimmedByAltFocus = machineAltFocus !== null && !machineAltFocus.nodes.has(n.id);
      const dimmedByFind = findState === 'dimmed';
      const nextOpacity = dimmedByAltFocus ? 0.2 : dimmedByFind ? 0.48 : undefined;
      const nextStyle = nextOpacity !== undefined ? { ...n.style, opacity: nextOpacity } : n.style;
      const nextZ = findState === 'active' ? 12 : findState === 'match' ? 8 : n.zIndex;
      const prevData = n.data as StateNodeData | PortalPillNodeData;
      const prevHovered = Boolean(prevData.hovered);
      const prevSelectedData =
        n.type === 'portalPill' ? Boolean((prevData as PortalPillNodeData).selected) : selected;
      const prevFindState =
        n.type === 'stateNode' ? (prevData as StateNodeData).findState : undefined;
      const prevFindQuery =
        n.type === 'stateNode' ? (prevData as StateNodeData).findQuery : undefined;
      if (
        n.selected === selected &&
        nextStyle === n.style &&
        n.zIndex === nextZ &&
        prevHovered === hovered &&
        prevSelectedData === selected &&
        (n.type !== 'stateNode' || (prevFindState === findState && prevFindQuery === findQuery))
      ) {
        return n;
      }
      const nextData =
        n.type === 'portalPill'
          ? { ...prevData, hovered, selected }
          : { ...prevData, hovered, findState, findQuery };
      return { ...n, selected, zIndex: nextZ, style: nextStyle, data: nextData };
    });
  })();
  const displayedEdges = flowEdges.map((e) => {
    const data = e.data as ObstacleEdgeData | undefined;
    const uid = data?.edgeUid ?? e.id;
    const picked =
      e.id === selectedEdgeId ||
      uid === selectedEdgeId ||
      (canvasFocus?.kind === 'edge' && canvasFocus.id === uid) ||
      (canvasFocus?.kind === 'macro-edge' && canvasFocus.id === e.id);
    const isEdgeHovered = hoveredEdgeId === e.id;
    const isMacroEdge = isMacro && data?.machineKey === '__macro__';
    if (isMacroEdge && hoveredEdgeId !== null) {
      const isThisHovered = e.id === hoveredEdgeId;
      if (isThisHovered) {
        return {
          ...e,
          zIndex: 5,
          selected: picked,
          style: undefined,
          data: {
            ...data,
            focused: picked,
            hovered: true,
            dimOpacity: 1,
            quiet: false,
            hideLabelAtRest: false,
          },
        };
      }
      if (macroEdgeMode === 'hover' && !data?.hovered) {
        return {
          ...e,
          selected: picked,
          style: { opacity: 0.16 },
          data: {
            ...data,
            focused: picked,
            dimOpacity: 0.16,
            quiet: false,
          },
        };
      }
    }
    if (isMacroEdge && macroFindMatchSet !== null) {
      const connectedToMatch = macroFindMatchSet.has(e.source) || macroFindMatchSet.has(e.target);
      if (!connectedToMatch) {
        return {
          ...e,
          selected: picked,
          style: { opacity: 0.3 },
          data: {
            ...data,
            focused: picked,
            dimOpacity: 0.3,
          },
        };
      }
    }
    const edgeFindState: PanelFindState = !isMacro
      ? resolvePanelFindState(uid, {
          open: panelFindOpen,
          query: panelFindQuery,
          matchIds: visibleEdgeMatchSet,
          activeId: panelFindActiveEdgeId,
          hasAnyCanvasMatch: hasCanvasFindMatches,
        })
      : 'none';
    const edgeFindQuery = !isMacro && hasCanvasFindMatches ? trimmedFindQuery : undefined;
    if (!isMacro && machineAltFocus !== null) {
      const isPrimary = machineAltFocus.edges.has(e.id);
      const isSiblingBus = machineAltFocus.siblingBusEdges.has(e.id);
      if (isPrimary) {
        return {
          ...e,
          zIndex: edgeFindState === 'active' ? 12 : picked ? 6 : 5,
          selected: picked,
          style: undefined,
          data: {
            ...data,
            focused: picked,
            hovered: isEdgeHovered || !picked,
            findState: edgeFindState,
            findQuery: edgeFindQuery,
            dimOpacity: 1,
          },
        };
      }
      if (isSiblingBus) {
        return {
          ...e,
          zIndex: 3,
          selected: picked,
          style: { opacity: 0.72 },
          data: {
            ...data,
            focused: picked,
            hovered: false,
            findState: edgeFindState,
            findQuery: edgeFindQuery,
            dimOpacity: 0.72,
          },
        };
      }
      return {
        ...e,
        selected: picked,
        style: { opacity: 0.16 },
        data: {
          ...data,
          focused: picked,
          hovered: false,
          findState: edgeFindState,
          findQuery: edgeFindQuery,
          dimOpacity: 0.16,
        },
      };
    }
    if (!isMacro) {
      const nextZ =
        edgeFindState === 'active'
          ? 12
          : edgeFindState === 'match'
            ? 8
            : picked
              ? 6
              : isEdgeHovered
                ? 4
                : e.zIndex;
      const dimmedByFind = edgeFindState === 'dimmed';
      const nextDimOpacity = dimmedByFind ? 0.34 : 1;
      const nextStyle = dimmedByFind ? { ...e.style, opacity: 0.34 } : e.style;
      if (
        Boolean(e.selected) === picked &&
        Boolean(data?.focused) === picked &&
        Boolean(data?.hovered) === isEdgeHovered &&
        data?.findState === edgeFindState &&
        data?.findQuery === edgeFindQuery &&
        (data?.dimOpacity ?? 1) === nextDimOpacity &&
        nextStyle === e.style &&
        e.zIndex === nextZ
      ) {
        return e;
      }
      return {
        ...e,
        zIndex: nextZ,
        selected: picked,
        style: nextStyle,
        data: {
          ...data,
          focused: picked,
          hovered: isEdgeHovered,
          findState: edgeFindState,
          findQuery: edgeFindQuery,
          dimOpacity: nextDimOpacity,
        },
      };
    }
    if (Boolean(e.selected) === picked && Boolean(data?.focused) === picked) return e;
    return { ...e, selected: picked, data: { ...data, focused: picked } };
  });

  const birdseye =
    (activeTab?.kind === 'macro' || activeTab?.kind === 'forest') && zoomPercent < 42;

  return (
    <div
      ref={canvasRootRef}
      className={`w-full h-full relative ${birdseye ? 'canvas-birdseye' : ''}`}
      data-canvas-focus={canvasFocus ? `${canvasFocus.kind}:${canvasFocus.id}` : undefined}
    >
      <ReactFlow
        nodes={displayedNodes}
        edges={displayedEdges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        onConnectStart={(_ev, params) => {
          connectingFromRef.current = params.nodeId ?? null;
        }}
        onConnectEnd={onConnectEnd}
        onPaneClick={() => {
          setRadialMenu(null);
          setPortalPopover(null);
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
          setPinnedAltFocus(null);
          setCanvasFocus(null);
          if (isMacro && skipMacroPaneClearRef.current) {
            skipMacroPaneClearRef.current = false;
            return;
          }
          if (isMacro) {
            setSelectedMacroIds([]);
            setFocusAdjacencyCapId(null);
          }
        }}
        panOnDrag={!isMacro}
        nodesDraggable
        autoPanOnNodeDrag={false}
        nodeDragThreshold={0}
        selectionOnDrag={false}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        selectionMode={SelectionMode.Partial}
        onSelectionChange={isMacro ? undefined : handleSelectionChange}
        onMouseDown={handleMacroPaneMouseDown}
        onNodeDragStart={() => {
          draggingRef.current = true;
          dragMovedRef.current = false;
          markStudioCanvasPointerBusy(true);
        }}
        onNodeDrag={(_ev, node) => {
          if (
            isMacroCapNodeType(node.type) ||
            node.type === 'stateNode' ||
            node.type === 'stickyNote'
          ) {
            dragPosRef.current[node.id] = node.position;
            dragMovedRef.current = true;
          }
        }}
        onNodeDragStop={(_ev, node) => {
          draggingRef.current = false;
          markStudioCanvasPointerBusy(false);
          delete dragPosRef.current[node.id];
          if (!dragMovedRef.current) return;
          const live = rf.getNodes();
          if (isMacro) {
            const patch: Record<string, { x: number; y: number }> = {};
            for (const n of live) {
              if (!isMacroCapNodeType(n.type)) continue;
              patch[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
            }
            patchMacroSessionPositions(patch);
            return;
          }
          if (!activeMachineKey) return;
          const patch: Record<string, { x: number; y: number }> = {};
          for (const n of live) {
            if (n.type !== 'stateNode') continue;
            patch[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
          }
          patchLayoutSessionPositions(activeMachineKey, patch);
        }}
        onNodeMouseEnter={(_ev, node) => {
          if (draggingRef.current) return;
          if (
            isMacroCapNodeType(node.type) ||
            node.type === 'stateNode' ||
            node.type === 'portalPill'
          ) {
            setHoveredNodeId(node.id);
          }
        }}
        onNodeMouseLeave={() => {
          if (draggingRef.current) return;
          setHoveredNodeId(null);
        }}
        onEdgeMouseEnter={(_ev, edge) => {
          if (draggingRef.current) return;
          setHoveredEdgeId(edge.id);
        }}
        onEdgeMouseLeave={() => {
          if (draggingRef.current) return;
          setHoveredEdgeId(null);
        }}
        onPaneContextMenu={handlePaneContextMenu}
        onMove={(ev, vp) => {
          if (draggingRef.current) return;
          setZoomPercent(Math.round(vp.zoom * 100));
          if (ev && !draggingRef.current) {
            pendingUserViewportRef.current = {
              viewKey,
              vp: { x: vp.x, y: vp.y, zoom: vp.zoom },
            };
          }
        }}
        onMoveEnd={(ev, vp) => {
          setZoomPercent(Math.round(vp.zoom * 100));
          if (ev && !draggingRef.current) {
            pendingUserViewportRef.current = null;
            setViewportForView(viewKey, { x: vp.x, y: vp.y, zoom: vp.zoom });
          }
        }}
        onNodeClick={(ev, node) => {
          if (isMacro) {
            if (!isMacroCapNodeType(node.type)) return;
            if (ev.altKey) {
              setFocusAdjacencyCapId(focusAdjacencyCapId === node.id ? null : node.id);
              setSelectedMacroIds([node.id]);
              return;
            }
            if (ev.shiftKey) {
              setSelectedMacroIds((prev) =>
                prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id],
              );
              return;
            }
            setSelectedMacroIds([node.id]);
            return;
          }
          if (node.type !== 'stateNode' && node.type !== 'portalPill') return;
          setSelectedNodeId(node.id);
          setSelectedEdgeId(null);
          if (ev.altKey) {
            setPinnedAltFocus((prev) =>
              prev?.kind === 'node' && prev.id === node.id ? null : { kind: 'node', id: node.id },
            );
          } else {
            setPinnedAltFocus(null);
          }
        }}
        onEdgeClick={(ev, edge) => {
          setSelectedEdgeId(edge.id);
          setSelectedNodeId(null);
          if (!isMacro && ev.altKey) {
            setPinnedAltFocus((prev) =>
              prev?.kind === 'edge' && prev.id === edge.id ? null : { kind: 'edge', id: edge.id },
            );
          } else if (!isMacro) {
            setPinnedAltFocus(null);
          }
        }}
        onEdgeDoubleClick={(ev, edge) => {
          const d = edge.data as ObstacleEdgeData | undefined;
          if (d?.onDoubleClick) {
            ev.stopPropagation();
            d.onDoubleClick(ev.clientX, ev.clientY);
          }
        }}
        onNodeContextMenu={(e, node) => {
          e.preventDefault();
          e.stopPropagation();
          if (
            node.id.startsWith('grp:') ||
            node.id.startsWith('portal:') ||
            node.id === '__machine_boundary__' ||
            node.id.startsWith('note-')
          ) {
            return;
          }
          if (isMacro) {
            const sp = specs.find((s) => s.id === node.id);
            if (!sp) return;
            setRadialMenu({
              x: e.clientX,
              y: e.clientY,
              items: [
                {
                  id: 'focus-adj',
                  label: focusAdjacencyCapId === sp.id ? '取消聚焦邻接' : '聚焦邻接 (1跳)',
                  icon: <Layers size={12} />,
                  onSelect: () =>
                    setFocusAdjacencyCapId(focusAdjacencyCapId === sp.id ? null : sp.id),
                },
                {
                  id: 'new-tab-from-card',
                  label: '建为 Tab 视图',
                  icon: <Folder size={12} />,
                  onSelect: () => createForestTab(sp.title, [sp.id]),
                },
                {
                  id: 'comment-spec',
                  label: '留评论',
                  icon: <MessageSquare size={12} />,
                  onSelect: () =>
                    openCommentPopover(
                      { kind: 'forest', capability: sp.id },
                      sp.title,
                      e.clientX,
                      e.clientY,
                    ),
                },
                {
                  id: 'share-spec',
                  label: '分享状态',
                  icon: <Share2 size={12} />,
                  onSelect: () =>
                    openShareModal({
                      kind: specOpensOnGraphCanvas(sp) ? 'machine' : 'doc',
                      targetId: sp.machineKeys[0] ?? sp.id,
                      title: sp.title,
                    }),
                },
                {
                  id: 'draft-rename',
                  label: '建议重命名',
                  icon: <Pencil size={12} />,
                  onSelect: () => recordMacroDraftNote(`建议重命名规格「${sp.id}」`),
                },
                {
                  id: 'draft-delete',
                  label: '标记移除草稿',
                  icon: <Trash2 size={12} />,
                  danger: true,
                  onSelect: () => recordMacroDraftNote(`建议下线/移除规格「${sp.id}」`),
                },
              ],
            });
          } else if (activeMachineKey && machine) {
            openMachineNodeMenuRef.current(e.clientX, e.clientY, node.id);
          }
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          e.stopPropagation();
          const label = String((edge.data as ObstacleEdgeData | undefined)?.label ?? edge.id);
          if (isMacro) {
            openMacroEdgeMenuRef.current(e.clientX, e.clientY, edge.id, edge.source, edge.target);
          } else if (activeMachineKey) {
            const edgeUid =
              (edge.data as ObstacleEdgeData | undefined)?.edgeUid ?? edge.id.replace(/-rem$/u, '');
            openMachineEdgeMenuRef.current(e.clientX, e.clientY, edgeUid, label);
          }
        }}
        defaultViewport={initialViewport}
        minZoom={0.28}
        maxZoom={1.9}
        proOptions={{ hideAttribution: true }}
      >
        <svg style={{ position: 'absolute', width: 0, height: 0 }}>
          <defs>
            <marker
              id="studio-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="context-stroke" />
            </marker>
          </defs>
        </svg>
        <Background gap={24} size={1.2} color="var(--grid-dot)" />
        {showMinimap && (
          <MiniMap
            pannable
            zoomable
            nodeBorderRadius={4}
            maskColor="rgba(20, 23, 31, 0.08)"
            nodeColor={(n) => {
              if (
                n.type === 'domainGroup' ||
                n.type === 'machineBoundary' ||
                n.type === 'parentContext'
              ) {
                return 'rgba(148, 163, 184, 0.16)';
              }
              if (n.type === 'portalPill') return '#cbd5e1';
              if (n.type === 'stickyNote') return '#e5d5b5';
              if (isMacroCapNodeType(n.type)) {
                const kind = (n.data as SpecNodeData | CapabilityContainerNodeData | undefined)
                  ?.spec?.kind;
                if (kind === 'composite') return '#0e7490';
                if (kind === 'machine') return '#0d7a6c';
                if (kind === 'flow') return '#6d28d9';
                if (kind === 'decision') return '#2f54eb';
                return '#9a5b13';
              }
              if (n.type === 'stateNode') {
                const d = n.data as StateNodeData | undefined;
                if (!d) return '#94a3b8';
                return nodeVisualColors(d.visualRole).minimap;
              }
              return '#94a3b8';
            }}
            nodeStrokeColor={(n) =>
              n.type === 'domainGroup' || n.type === 'machineBoundary' || n.type === 'parentContext'
                ? '#cbd5e1'
                : 'transparent'
            }
          />
        )}
      </ReactFlow>

      <div ref={marqueeElRef} className="studio-marquee-box is-hidden" />

      {namePrompt && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center"
          style={{ background: 'rgba(20, 23, 31, 0.28)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setNamePrompt(null);
          }}
        >
          <div
            className="studio-float w-[min(420px,92vw)] overflow-hidden"
            role="dialog"
            aria-label={namePrompt.title}
          >
            <div
              className="flex items-center justify-between px-4 py-3 border-b"
              style={{ borderColor: 'var(--border)' }}
            >
              <strong className="text-[13.5px]">{namePrompt.title}</strong>
              <button
                type="button"
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
                onClick={() => setNamePrompt(null)}
                aria-label="关闭"
              >
                <X size={12} />
              </button>
            </div>
            <div className="px-4 py-3.5">
              <input
                className="w-full rounded-md border px-2.5 py-2 text-[13px] outline-none"
                style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                value={namePromptValue}
                placeholder={namePrompt.placeholder}
                autoFocus
                onChange={(e) => setNamePromptValue(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const v = namePromptValue.trim();
                    if (!v) return;
                    const confirm = namePrompt.onConfirm;
                    setNamePrompt(null);
                    confirm(v);
                  } else if (e.key === 'Escape') {
                    setNamePrompt(null);
                  }
                }}
              />
            </div>
            <div
              className="flex items-center justify-between px-4 py-3 border-t"
              style={{ borderColor: 'var(--border)' }}
            >
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                回车确认 · Esc 取消
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="rounded-md border px-2.5 py-1 text-xs cursor-pointer hover:bg-black/5"
                  style={{ borderColor: 'var(--border)' }}
                  onClick={() => setNamePrompt(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--ink)', color: '#ffffff' }}
                  onClick={() => {
                    const v = namePromptValue.trim();
                    if (!v) return;
                    const confirm = namePrompt.onConfirm;
                    setNamePrompt(null);
                    confirm(v);
                  }}
                >
                  {namePrompt.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {}
      {radialMenu && (
        <RadialMenu
          x={radialMenu.x}
          y={radialMenu.y}
          items={radialMenu.items}
          onClose={() => setRadialMenu(null)}
        />
      )}

      {}
      {isMacro && selectedMacroIds.length >= 2 && (
        <div className="fixed top-[92px] left-1/2 -translate-x-1/2 z-40 studio-float px-3 py-1.5 flex items-center gap-2 text-xs flex-wrap justify-center max-w-[92vw]">
          <span className="font-semibold">已选中 {selectedMacroIds.length} 项规格</span>
          <button
            type="button"
            onClick={() => {
              addManualGroup(`自定义域 (${selectedMacroIds.length})`, selectedMacroIds);
              setSelectedMacroIds([]);
            }}
            className="rounded-md border px-2 py-0.5 cursor-pointer hover:bg-black/5"
            style={{ borderColor: 'var(--border)' }}
          >
            打包分组 (G)
          </button>
          <button
            type="button"
            onClick={() => {
              const ids = [...selectedMacroIds];
              setNamePrompt({
                title: `创建专属领域 Tab 视图（${ids.length} 个规格）`,
                placeholder: '输入新 Tab 名称...',
                defaultValue: `组合视图 (${ids.length})`,
                confirmLabel: '创建并打开 Tab',
                onConfirm: (name) => {
                  createForestTab(name, ids);
                  setSelectedMacroIds([]);
                },
              });
              setNamePromptValue(`组合视图 (${ids.length})`);
            }}
            className="rounded-md px-2 py-0.5 font-medium cursor-pointer"
            style={{ background: 'var(--ink)', color: '#ffffff' }}
          >
            新建 Tab 视图 (T)
          </button>
          <div className="w-px h-3.5" style={{ background: 'var(--border)' }} />
          {(
            [
              ['left', '左对齐'],
              ['top', '顶对齐'],
              ['centerY', '水平居中'],
            ] as Array<[AlignMode, string]>
          ).map(([alignMode, label]) => (
            <button
              key={alignMode}
              type="button"
              title="仅更新冷表坐标，不污染语义 Diff"
              onClick={() => {
                const cardW = 254;
                const cardH = 158;
                const boxes: NodeBoxInput[] = selectedMacroIds
                  .map((id) => {
                    const p = rf.getNode(id)?.position ?? macroSessionPositions[id];
                    return p ? { id, x: p.x, y: p.y, width: cardW, height: cardH } : null;
                  })
                  .filter((x): x is NodeBoxInput => x !== null);
                const updated = alignSelectedNodes(boxes, alignMode);
                for (const [id, pos] of Object.entries(updated)) {
                  updateNodePosition('__macro__', id, pos, true);
                }
              }}
              className="rounded-md border px-2 py-0.5 cursor-pointer hover:bg-black/5"
              style={{ borderColor: 'var(--border)' }}
            >
              {label}
            </button>
          ))}
          {selectedMacroIds.length >= 3 &&
            (
              [
                ['horizontal', '水平等距'],
                ['vertical', '垂直等距'],
              ] as Array<[DistributeAxis, string]>
            ).map(([axis, label]) => (
              <button
                key={axis}
                type="button"
                title="仅更新冷表坐标，不污染语义 Diff"
                onClick={() => {
                  const cardW = 254;
                  const cardH = 158;
                  const boxes: NodeBoxInput[] = selectedMacroIds
                    .map((id) => {
                      const p = rf.getNode(id)?.position ?? macroSessionPositions[id];
                      return p ? { id, x: p.x, y: p.y, width: cardW, height: cardH } : null;
                    })
                    .filter((x): x is NodeBoxInput => x !== null);
                  const updated = distributeSelectedNodes(boxes, axis);
                  for (const [id, pos] of Object.entries(updated)) {
                    updateNodePosition('__macro__', id, pos, true);
                  }
                }}
                className="rounded-md border px-2 py-0.5 cursor-pointer hover:bg-black/5"
                style={{ borderColor: 'var(--border)' }}
              >
                {label}
              </button>
            ))}
          <button
            type="button"
            title="局部网格整理（仅冷表坐标）"
            onClick={() => {
              const cardW = 254;
              const cardH = 158;
              const boxes: NodeBoxInput[] = selectedMacroIds
                .map((id) => {
                  const p = rf.getNode(id)?.position ?? macroSessionPositions[id];
                  return p ? { id, x: p.x, y: p.y, width: cardW, height: cardH } : null;
                })
                .filter((x): x is NodeBoxInput => x !== null);
              const updated = tidySelectedGrid(boxes);
              for (const [id, pos] of Object.entries(updated)) {
                updateNodePosition('__macro__', id, pos, true);
              }
            }}
            className="rounded-md border px-2 py-0.5 cursor-pointer hover:bg-black/5"
            style={{ borderColor: 'var(--border)' }}
          >
            整理网格
          </button>
          {batchTagInput !== null ? (
            <div className="inline-flex items-center gap-1">
              <input
                autoFocus
                value={batchTagInput}
                onChange={(e) => setBatchTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    addLocalTagToCapabilities(selectedMacroIds, batchTagInput);
                    setBatchTagInput(null);
                  } else if (e.key === 'Escape') {
                    setBatchTagInput(null);
                  }
                }}
                placeholder="输入 #tag"
                className="w-24 rounded border px-1.5 py-0.5 font-mono text-[11px] outline-none"
                style={{ borderColor: 'var(--border)' }}
              />
              <button
                type="button"
                onClick={() => {
                  addLocalTagToCapabilities(selectedMacroIds, batchTagInput);
                  setBatchTagInput(null);
                }}
                className="rounded border px-1.5 py-0.5 text-[10px] cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                确定
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setBatchTagInput('')}
              className="rounded-md border px-2 py-0.5 cursor-pointer hover:bg-black/5"
              style={{ borderColor: 'var(--border)' }}
            >
              打 Tag
            </button>
          )}
        </div>
      )}

      {}
      {portalPopover && (
        <AnchoredPopover
          open
          onOpenChange={(next) => {
            if (!next) setPortalPopover(null);
          }}
          anchorEl={portalPopover.anchorEl}
          placement="right-start"
          offsetPx={12}
          dataTestId="portal-evidence-popover"
          className="w-80 overflow-y-auto p-3 flex flex-col gap-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-mono font-semibold text-[11.5px]">
              {portalPopover.direction === 'upstream' ? '← 上游约束门户' : '下游契约门户 →'} ·{' '}
              {portalPopover.capId}
            </div>
            <button
              type="button"
              onClick={() => setPortalPopover(null)}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto">
            {portalPopover.evidence.length === 0 ? (
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                通过跨能力规格关联建立上下文门户。
              </div>
            ) : (
              portalPopover.evidence.map((ev, idx) => (
                <div
                  key={`${ev.targetReqId ?? 'ev'}-${String(idx)}`}
                  className="rounded border px-2 py-1.5 text-[11px] leading-snug"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
                >
                  {ev.targetReqId && (
                    <span
                      className="font-mono font-semibold mr-1.5"
                      style={{ color: 'var(--accent)' }}
                    >
                      @req:{ev.targetReqId}
                    </span>
                  )}
                  <span>{ev.summary}</span>
                </div>
              ))
            )}
          </div>
          <div className="flex items-center justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setPortalPopover(null);
                restoreDefaultTabs();
              }}
              className="rounded border px-2.5 py-1 text-[11px] cursor-pointer hover:bg-black/5"
              style={{ borderColor: 'var(--border)' }}
            >
              回到全景
            </button>
            <button
              type="button"
              onClick={() => {
                const sp = specs.find((x) => x.id === portalPopover.capId);
                setPortalPopover(null);
                if (sp) void openSpecTab(sp);
              }}
              className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              <ExternalLink size={11} />
              <span>新 Tab 打开</span>
            </button>
          </div>
        </AnchoredPopover>
      )}

      {}
      {inlineEditor && (
        <div
          className="inline-canvas-editor"
          style={{
            left: Math.min(window.innerWidth - 150, Math.max(150, inlineEditor.x)),
            top: Math.min(window.innerHeight - 90, Math.max(90, inlineEditor.y)),
          }}
        >
          <div
            className="font-mono text-[10px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            {inlineEditor.kind === 'state'
              ? '就地重命名状态（Enter 确认 · Esc 取消）'
              : '就地编辑事件 [可选条件]（Enter 确认）'}
          </div>
          <input
            autoFocus
            value={inlineEditor.value}
            onChange={(e) => setInlineEditor({ ...inlineEditor, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitInlineEditor();
              } else if (e.key === 'Escape') {
                setInlineEditor(null);
              }
            }}
            placeholder={
              inlineEditor.kind === 'state' ? '输入状态名称...' : '如: 批准 [金额<=5000]'
            }
            className="w-full rounded-md border px-2 py-1.5 text-xs outline-none"
            style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setInlineEditor(null)}
              className="rounded border px-2 py-0.5 text-[11px] cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={commitInlineEditor}
              className="rounded px-2.5 py-0.5 text-[11px] font-medium cursor-pointer"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              保存
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function StateMachineCanvas() {
  return (
    <ReactFlowProvider>
      <StateMachineCanvasInner />
    </ReactFlowProvider>
  );
}
