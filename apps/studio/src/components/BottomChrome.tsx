/**
 * Bottom Chrome (Demo Visual Craft):
 * - Bottom-Left: Tinted Legend with counts (Main & Machine views) + Integrated Zoom/Fit + Tier + 4-Group Settings SSOT
 * - Bottom-Center (Context-Pure):
 *   * Doc View: Signature Warm-Cream 5-Level TextFold Capsule (全文 › 简述 › 关键句 › 要点 › 主题)
 *   * Simulate Mode: Clickable outgoing event CTA pills + guard switches + terminal badge
 *   * Machine View: 单步试跑 + 协商建议(N) + 变更依赖 + 生成调整 Prompt + 保存变更
 *   * Main View: Clean minimal contextual actions
 */
import {
  CircleDot,
  Compass,
  Diamond,
  Download,
  FileText,
  GitMerge,
  GitPullRequest,
  Keyboard,
  Layers,
  Maximize2,
  Minus,
  Network,
  Play,
  Plus,
  Save,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Table2,
  Target,
  Workflow,
} from 'lucide-react';
import { useState } from 'react';

import {
  exportStudioCanvasSnapshot,
  type SnapshotFormat,
  type SnapshotScope,
} from '../ergonomics/exportSnapshot.ts';
import type { MacroDomainLayout, MacroMaxCols } from '../routing/domainGroups.ts';
import type { MachineLayoutDirection, MachineMaxPerLine } from '../routing/machineLayout.ts';
import {
  computeLegendKindCounts,
  isExpandableMultiGraph,
  legendFilterMode,
  resolveVisibleMacroScopeSpecs,
  specMatchesLegendFilter,
} from '../routing/multiGraph.ts';
import type { EdgePreset } from '../routing/obstacleRouter.ts';
import {
  useStudioStore,
  type CardTier,
  type MacroEdgeMode,
  type StudioSkin,
} from '../store/studioStore.ts';

const TEXTFOLD_LABELS: Array<{ level: 0 | 1 | 2 | 3 | 4; label: string }> = [
  { level: 0, label: '全文' },
  { level: 1, label: '简述' },
  { level: 2, label: '关键句' },
  { level: 3, label: '要点' },
  { level: 4, label: '主题' },
];

export function BottomChrome() {
  const {
    tabs,
    activeTabId,
    specs,
    edges: macroEdges,
    changeScope,
    changeScopeMode,
    changeScopeRelatedMode,
    stateDoc,
    tier,
    skin,
    edgePreset,
    macroMaxCols,
    macroDomainLayout,
    macroEdgeMode,
    machineLayoutPrefs,
    showMinimap,
    showLegend,
    legendKindFilter,
    textfoldEndpoint,
    settingsOpen,
    docFoldLevel,
    zoomPercent,
    mode,
    simSession,
    simGuards,
    focusAdjacencyCapId,
    expandedSpecIds,
    setTier,
    expandSpecsByIds,
    collapseAllSpecs,
    setSkin,
    setEdgePreset,
    setMacroMaxCols,
    setMacroDomainLayout,
    setMacroEdgeMode,
    setMachineLayoutDirection,
    setMachineMaxPerLine,
    setShowMinimap,
    setShowLegend,
    toggleLegendKind,
    soloLegendKind,
    resetLegendKindFilter,
    setTextfoldEndpoint,
    setSettingsOpen,
    setShortcutsOpen,
    startTour,
    showToast,
    setDocFoldLevel,
    triggerZoom,
    setDagPanelOpen,
    setRevisionDrawerOpen,
    setSaveModalOpen,
    openShareModal,
    startSimulation,
    stopSimulation,
    triggerSimEvent,
    toggleSimGuard,
    openPromptWorkbench,
    buildNegotiationPrompt,
    updateActiveForestView,
    setFocusAdjacencyCapId,
    getActiveForestView,
    getActiveMachineKey,
  } = useStudioStore();

  const [tfMode, setTfMode] = useState<'local' | 'serve'>(textfoldEndpoint ? 'serve' : 'local');
  const [exportScope, setExportScope] = useState<SnapshotScope>('canvas');
  const [exportHeader, setExportHeader] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);

  const handleExport = async (format: SnapshotFormat): Promise<void> => {
    if (exporting) return;
    setExporting(true);
    try {
      const active = tabs.find((t) => t.id === activeTabId);
      const res = await exportStudioCanvasSnapshot({
        format,
        scope: exportScope,
        includeHeader: exportHeader,
        skin,
        title: active?.title ?? '主视图',
      });
      showToast(`已导出只读快照：${res.filename}`);
    } catch (error) {
      showToast(`导出失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setExporting(false);
    }
  };

  const activeTab = tabs.find((t) => t.id === activeTabId);
  if (activeTab?.kind === 'new-tab') return null;

  const isForestView = activeTab?.kind === 'macro' || activeTab?.kind === 'forest';
  const activeForestView = getActiveForestView();
  const activeMachineKey = getActiveMachineKey();
  const pendingRevisions = (stateDoc?.revisions ?? []).filter((r) => r.status === 'pending');
  const openCommentsCount = (stateDoc?.comments ?? []).filter((c) => c.status === 'open').length;

  const scopedSpecs = isForestView
    ? resolveVisibleMacroScopeSpecs({
        tabKind: activeTab.kind === 'forest' ? 'forest' : 'macro',
        specs,
        edges: macroEdges,
        changeScope,
        changeScopeMode,
        changeScopeRelatedMode,
        includedCapabilities: activeForestView.includedCapabilities,
        showExternalHops: activeForestView.showExternalHops ?? false,
        focusAdjacencyCapId,
      }).scopedSpecs
    : specs;

  const kindCounts = computeLegendKindCounts(scopedSpecs);
  const filterMode = legendFilterMode(legendKindFilter);
  const matchingExpandableIds = scopedSpecs
    .filter((s) => isExpandableMultiGraph(s) && specMatchesLegendFilter(s, legendKindFilter))
    .map((s) => s.id);
  const collapsedMatchingIds = matchingExpandableIds.filter((id) => !expandedSpecIds.has(id));
  const expandableCount = matchingExpandableIds.length;
  const anyExpanded = expandedSpecIds.size > 0;

  const legendItems = [
    { kind: 'machine' as const, label: '状态机', Icon: Workflow, count: kindCounts.machine },
    { kind: 'flow' as const, label: '流程图', Icon: GitMerge, count: kindCounts.flow },
    { kind: 'decision' as const, label: '决策表', Icon: Table2, count: kindCounts.decision },
    { kind: 'doc' as const, label: '规则', Icon: FileText, count: kindCounts.doc },
  ];

  const outgoingSimTransitions =
    mode === 'simulate' && simSession ? simSession.availableTransitions() : [];

  return (
    <>
      {}
      <div className="fixed bottom-3 left-3 z-30 flex flex-col items-start gap-2">
        {showLegend && isForestView && (
          <div
            className="studio-island flex items-center gap-1 px-2 py-1 text-[11px]"
            data-testid="macro-legend-bar"
            data-legend-mode={filterMode}
          >
            {legendItems.map(({ kind, label, Icon, count }) => {
              const on = legendKindFilter.has(kind);
              const isSolo = filterMode === 'solo' && on;
              return (
                <button
                  key={kind}
                  type="button"
                  data-legend-kind={kind}
                  data-legend-active={on ? 'true' : 'false'}
                  data-legend-solo={isSolo ? 'true' : 'false'}
                  onClick={(e) => {
                    if (e.altKey) soloLegendKind(kind);
                    else toggleLegendKind(kind);
                  }}
                  title={
                    isSolo
                      ? `当前独显「${label}」· 再次 Alt+左键恢复全显，或普通左键加选其他类型`
                      : `左键切换「${label}」显示/隐藏 · Alt+左键仅独显「${label}」`
                  }
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 cursor-pointer transition-opacity"
                  style={{
                    opacity: on ? 1 : 0.38,
                    background: on ? 'var(--surface-subtle)' : 'transparent',
                    color: 'var(--ink)',
                    boxShadow: isSolo ? 'inset 0 0 0 1px var(--ink)' : undefined,
                  }}
                >
                  <span className={`type-icon-box ${kind} w-[18px] h-[18px]`}>
                    <Icon size={11} />
                  </span>
                  <span className="font-medium">{label}</span>
                  <span
                    className="font-mono text-[10px]"
                    data-legend-count={kind}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
            {filterMode !== 'all' && collapsedMatchingIds.length > 0 && (
              <button
                type="button"
                data-testid="legend-expand-matching"
                onClick={() => expandSpecsByIds(collapsedMatchingIds)}
                title="原地展开所有包含命中项的组"
                className="ml-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium cursor-pointer border transition-colors hover:bg-black/5"
                style={{
                  borderColor: 'var(--accent-border)',
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <Layers size={10} />
                <span>展开命中 ({collapsedMatchingIds.length})</span>
              </button>
            )}
            {filterMode !== 'all' && (
              <button
                type="button"
                data-testid="legend-reset-all"
                onClick={resetLegendKindFilter}
                title="恢复全部图例类型显示"
                className="ml-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium cursor-pointer border"
                style={{
                  borderColor: 'var(--border)',
                  background: 'var(--surface)',
                  color: 'var(--text-secondary)',
                }}
              >
                全显
              </button>
            )}
          </div>
        )}

        {showLegend && activeTab?.kind === 'machine' && (
          <div
            className="studio-island flex items-center gap-2.5 px-2.5 py-1 text-[11px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="inline-flex items-center gap-1">
              <Play size={11} style={{ color: 'var(--ink)' }} />
              <span>初态</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <CircleDot size={11} style={{ color: 'var(--accent)' }} />
              <span>状态</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Target size={11} style={{ color: 'var(--t-machine)' }} />
              <span>终态</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Diamond size={11} style={{ color: 'var(--t-flow)' }} />
              <span>条件判断</span>
            </span>
          </div>
        )}

        <div className="relative flex items-center gap-1 studio-island p-[3px] text-xs">
          {}
          {activeTab?.kind !== 'doc' && (
            <>
              <button
                type="button"
                title="缩小"
                onClick={() => triggerZoom('out')}
                className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
              >
                <Minus size={12} />
              </button>
              <button
                type="button"
                title="适配画布"
                onClick={() => triggerZoom('fit')}
                className="h-7 px-1.5 rounded-md font-mono text-[11px] font-semibold hover:bg-black/5 cursor-pointer min-w-[44px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                {zoomPercent}%
              </button>
              <button
                type="button"
                title="放大"
                onClick={() => triggerZoom('in')}
                className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                title="一键适配全图"
                onClick={() => triggerZoom('fit')}
                className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
              >
                <Maximize2 size={11} />
              </button>
              <div className="w-px h-3.5 mx-0.5" style={{ background: 'var(--border)' }} />
            </>
          )}

          {}
          {activeTab?.kind !== 'doc' && (
            <div
              className="inline-flex items-center rounded-md p-0.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              {(
                [
                  ['glyph', '图标'],
                  ['map', '摘要'],
                  ['detail', '详情'],
                ] as Array<[CardTier, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTier(k)}
                  className="rounded px-2 py-0.5 text-[11px] cursor-pointer transition-colors"
                  style={{
                    background: tier === k ? 'var(--surface)' : 'transparent',
                    color: tier === k ? 'var(--ink)' : 'var(--text-muted)',
                    fontWeight: tier === k ? 600 : 400,
                    boxShadow: tier === k ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {}
          {isForestView && (expandableCount > 0 || anyExpanded) && (
            <button
              type="button"
              onClick={() =>
                anyExpanded ? collapseAllSpecs() : expandSpecsByIds(matchingExpandableIds)
              }
              title={anyExpanded ? '将已展开的组全部原地收起' : '原地展开当前可见的所有组'}
              className="inline-flex items-center gap-1 h-7 rounded-md px-2 text-[11px] font-medium cursor-pointer transition-colors hover:bg-black/5"
              style={{
                background: anyExpanded ? 'var(--accent-soft)' : 'transparent',
                color: anyExpanded ? 'var(--accent)' : 'var(--ink)',
              }}
            >
              <Layers size={12} />
              <span>{anyExpanded ? '收起全部组' : `展开全部组 (${expandableCount})`}</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen(!settingsOpen)}
              className="inline-flex items-center gap-1 h-7 rounded-md px-2 text-xs cursor-pointer hover:bg-black/5"
              style={{
                background: settingsOpen ? 'var(--accent-soft)' : 'transparent',
                color: settingsOpen ? 'var(--accent)' : 'var(--ink)',
              }}
            >
              <SlidersHorizontal size={12} />
              <span>画布</span>
            </button>

            {}
            {settingsOpen && (
              <div
                data-testid="canvas-settings-popover"
                className="studio-float absolute bottom-10 right-0 w-76 max-h-[78vh] overflow-y-auto p-3.5 flex flex-col gap-3.5 text-xs z-50"
              >
                <div className="font-semibold text-[12px]">画布设置</div>

                <div>
                  <div className="text-[11px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    主题风格
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['linear', 'Linear 冷静灰', ['#f5f6f8', '#ffffff', '#2f54eb', '#0d7a6c']],
                        ['washi', '和纸暖墨', ['#f9f8f4', '#f7f4ec', '#b54116', '#476f16']],
                      ] as Array<[StudioSkin, string, string[]]>
                    ).map(([val, label, swatches]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSkin(val)}
                        className="rounded-lg border px-2.5 py-2 text-left cursor-pointer flex flex-col gap-1.5"
                        style={{
                          borderColor: skin === val ? 'var(--ink)' : 'var(--border)',
                          background: skin === val ? 'var(--surface-subtle)' : 'var(--surface)',
                        }}
                      >
                        <span className="font-medium text-[11.5px]">{label}</span>
                        <span className="inline-flex items-center gap-1">
                          {swatches.map((hex) => (
                            <span
                              key={hex}
                              className="w-3.5 h-3.5 rounded-full border"
                              style={{ background: hex, borderColor: 'rgba(0,0,0,0.12)' }}
                            />
                          ))}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {isForestView && (
                  <div
                    className="flex flex-col gap-2.5 pt-2 border-t"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="font-medium text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      主视图布局（仅本地会话）
                    </div>
                    <div>
                      <div
                        className="text-[10.5px] mb-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        每行最多卡片数
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            ['auto', '自动'],
                            [3, '3'],
                            [4, '4'],
                            [5, '5'],
                          ] as Array<[MacroMaxCols, string]>
                        ).map(([val, label]) => (
                          <button
                            key={String(val)}
                            type="button"
                            data-testid={'layout-macro-cols-' + String(val)}
                            onClick={() => setMacroMaxCols(val)}
                            className="rounded-md border px-2 py-1 text-center cursor-pointer font-medium"
                            style={{
                              borderColor: macroMaxCols === val ? 'var(--ink)' : 'var(--border)',
                              background: macroMaxCols === val ? 'var(--ink)' : 'var(--surface)',
                              color: macroMaxCols === val ? '#ffffff' : 'var(--text-secondary)',
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div
                        className="text-[10.5px] mb-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        领域排布
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['masonry', '瀑布流'],
                            ['single', '单列'],
                          ] as Array<[MacroDomainLayout, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            data-testid={'layout-macro-domain-' + val}
                            onClick={() => setMacroDomainLayout(val)}
                            className="rounded-md border px-2 py-1 text-center cursor-pointer font-medium"
                            style={{
                              borderColor:
                                macroDomainLayout === val ? 'var(--ink)' : 'var(--border)',
                              background:
                                macroDomainLayout === val ? 'var(--ink)' : 'var(--surface)',
                              color:
                                macroDomainLayout === val ? '#ffffff' : 'var(--text-secondary)',
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div
                        className="text-[10.5px] mb-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        跨能力连线
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            ['hover', '悬浮高亮'],
                            ['always', '常显'],
                            ['hidden', '隐藏'],
                          ] as Array<[MacroEdgeMode, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            data-testid={'layout-macro-edge-' + val}
                            onClick={() => setMacroEdgeMode(val)}
                            className="rounded-md border px-1.5 py-1 text-center cursor-pointer font-medium"
                            style={{
                              borderColor: macroEdgeMode === val ? 'var(--ink)' : 'var(--border)',
                              background: macroEdgeMode === val ? 'var(--ink)' : 'var(--surface)',
                              color: macroEdgeMode === val ? '#ffffff' : 'var(--text-secondary)',
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {activeMachineKey &&
                  (() => {
                    const pref = machineLayoutPrefs[activeMachineKey] ?? {
                      direction: 'LR' as MachineLayoutDirection,
                      maxNodesPerLine: null as MachineMaxPerLine,
                    };
                    return (
                      <div
                        className="flex flex-col gap-2.5 pt-2 border-t"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <div
                          className="font-medium text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          状态机 / 流程图布局（单图记忆）
                        </div>
                        <div>
                          <div
                            className="text-[10.5px] mb-1"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            排列方向
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                ['LR', '横向 LR'],
                                ['TB', '纵向 TB'],
                              ] as Array<[MachineLayoutDirection, string]>
                            ).map(([val, label]) => (
                              <button
                                key={val}
                                type="button"
                                data-testid={'layout-machine-dir-' + val}
                                onClick={() => setMachineLayoutDirection(activeMachineKey, val)}
                                className="rounded-md border px-2 py-1 text-center cursor-pointer font-medium"
                                style={{
                                  borderColor:
                                    pref.direction === val ? 'var(--ink)' : 'var(--border)',
                                  background:
                                    pref.direction === val ? 'var(--ink)' : 'var(--surface)',
                                  color:
                                    pref.direction === val ? '#ffffff' : 'var(--text-secondary)',
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <div
                            className="text-[10.5px] mb-1"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            长链每行/列最多节点数
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {(
                              [
                                [null, '不限'],
                                [4, '4'],
                                [5, '5'],
                                [6, '6'],
                              ] as Array<[MachineMaxPerLine, string]>
                            ).map(([val, label]) => (
                              <button
                                key={val === null ? 'none' : String(val)}
                                type="button"
                                data-testid={
                                  'layout-machine-wrap-' + (val === null ? 'none' : String(val))
                                }
                                onClick={() => setMachineMaxPerLine(activeMachineKey, val)}
                                className="rounded-md border px-2 py-1 text-center cursor-pointer font-medium"
                                style={{
                                  borderColor:
                                    pref.maxNodesPerLine === val ? 'var(--ink)' : 'var(--border)',
                                  background:
                                    pref.maxNodesPerLine === val ? 'var(--ink)' : 'var(--surface)',
                                  color:
                                    pref.maxNodesPerLine === val
                                      ? '#ffffff'
                                      : 'var(--text-secondary)',
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                <div>
                  <div className="text-[11px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    连线形态
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['smoothstep', '正交折线'],
                        ['bezier', '平滑曲线'],
                        ['straight', '直线'],
                      ] as Array<[EdgePreset, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={'layout-edge-preset-' + val}
                        onClick={() => setEdgePreset(val)}
                        className="rounded-md border px-2 py-1 text-center cursor-pointer font-medium"
                        style={{
                          borderColor: edgePreset === val ? 'var(--ink)' : 'var(--border)',
                          background: edgePreset === val ? 'var(--ink)' : 'var(--surface)',
                          color: edgePreset === val ? '#ffffff' : 'var(--text-secondary)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    界面组件
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowMinimap(!showMinimap)}
                      className="inline-flex items-center justify-between rounded-md border px-2.5 py-1.5 cursor-pointer"
                      style={{
                        borderColor: showMinimap ? 'var(--ink)' : 'var(--border)',
                        background: showMinimap ? 'var(--ink)' : 'var(--surface)',
                        color: showMinimap ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      <span>小地图</span>
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ background: showMinimap ? '#4ade80' : 'var(--border-strong)' }}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLegend(!showLegend)}
                      className="inline-flex items-center justify-between rounded-md border px-2.5 py-1.5 cursor-pointer"
                      style={{
                        borderColor: showLegend ? 'var(--ink)' : 'var(--border)',
                        background: showLegend ? 'var(--ink)' : 'var(--surface)',
                        color: showLegend ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      <span>图例筛选</span>
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ background: showLegend ? '#4ade80' : 'var(--border-strong)' }}
                      />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      文档折展引擎
                    </span>
                    <div
                      className="inline-flex rounded p-0.5 text-[10.5px]"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setTfMode('local');
                          setTextfoldEndpoint('');
                        }}
                        className="rounded px-2 py-0.5 cursor-pointer"
                        style={{
                          background: tfMode === 'local' ? 'var(--surface)' : 'transparent',
                          fontWeight: tfMode === 'local' ? 600 : 400,
                        }}
                      >
                        内置折展
                      </button>
                      <button
                        type="button"
                        onClick={() => setTfMode('serve')}
                        className="rounded px-2 py-0.5 cursor-pointer"
                        style={{
                          background: tfMode === 'serve' ? 'var(--surface)' : 'transparent',
                          fontWeight: tfMode === 'serve' ? 600 : 400,
                        }}
                      >
                        本机 Serve
                      </button>
                    </div>
                  </div>
                  {tfMode === 'serve' && (
                    <input
                      type="url"
                      value={textfoldEndpoint}
                      onChange={(e) => setTextfoldEndpoint(e.target.value)}
                      placeholder="http://127.0.0.1:8765"
                      className="w-full rounded-md border px-2 py-1 font-mono text-[11px] outline-none"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
                    />
                  )}
                </div>

                {activeTab?.kind !== 'doc' && (
                  <div
                    className="pt-2 border-t flex flex-col gap-2"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        只读快照导出
                      </span>
                      <div
                        className="inline-flex rounded p-0.5 text-[10.5px]"
                        style={{ background: 'var(--surface-subtle)' }}
                      >
                        {(
                          [
                            ['canvas', '整张画布'],
                            ['selected', '当前选中'],
                          ] as const
                        ).map(([sc, lbl]) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => setExportScope(sc)}
                            className="rounded px-2 py-0.5 cursor-pointer"
                            style={{
                              background: exportScope === sc ? 'var(--surface)' : 'transparent',
                              fontWeight: exportScope === sc ? 600 : 400,
                            }}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label
                      className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <input
                        type="checkbox"
                        checked={exportHeader}
                        onChange={(e) => setExportHeader(e.target.checked)}
                      />
                      <span>附带标题栏</span>
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => void handleExport('svg')}
                        className="inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 cursor-pointer hover:bg-black/5"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <Download size={11} />
                        <span>导出 SVG</span>
                      </button>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => void handleExport('png')}
                        className="inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 cursor-pointer hover:bg-black/5"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <Download size={11} />
                        <span>导出 PNG</span>
                      </button>
                    </div>
                  </div>
                )}

                <div
                  className="pt-2 border-t grid grid-cols-2 gap-1.5"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <button
                    type="button"
                    onClick={startTour}
                    className="inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 cursor-pointer hover:bg-black/5"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Compass size={11} />
                    <span>交互式向导</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setShortcutsOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 cursor-pointer hover:bg-black/5"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Keyboard size={11} />
                    <span>快捷键 (?)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 studio-island flex items-center gap-1.5 px-2 py-1 text-xs">
        {mode === 'simulate' ? (
          <>
            {outgoingSimTransitions.length === 0 ? (
              <span
                className="rounded px-2 py-1 text-[11px] font-semibold"
                style={{ background: 'var(--green-soft)', color: 'var(--green)' }}
              >
                已到达终态
              </span>
            ) : (
              outgoingSimTransitions.map((tr) => (
                <button
                  key={tr.edgeUid}
                  type="button"
                  onClick={() => triggerSimEvent(tr.event)}
                  className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors"
                  style={{
                    borderColor: tr.guardSatisfied ? 'var(--accent)' : 'var(--border)',
                    background: tr.guardSatisfied ? 'var(--accent-soft)' : 'var(--surface-subtle)',
                    color: tr.guardSatisfied ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <Play size={10} />
                  <span>
                    {tr.event}
                    {tr.condition ? ` [${tr.condition}]` : ''}
                  </span>
                </button>
              ))
            )}
            {Object.keys(simGuards).length > 0 && (
              <div className="w-px h-4 mx-0.5" style={{ background: 'var(--border)' }} />
            )}
            {Object.entries(simGuards).map(([gName, val]) => (
              <label
                key={gName}
                className="inline-flex items-center gap-1 rounded px-2 py-1 cursor-pointer text-[11px]"
                style={{ background: 'var(--surface-subtle)' }}
              >
                <input type="checkbox" checked={val} onChange={() => toggleSimGuard(gName)} />
                <span className="font-mono">{gName}</span>
              </label>
            ))}
            <button
              type="button"
              onClick={stopSimulation}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium cursor-pointer"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              <Square size={11} />
              <span>退出试跑</span>
            </button>
          </>
        ) : activeTab?.kind === 'doc' ? (
          <>
            {}
            <div
              className="inline-flex items-center rounded-md p-0.5"
              style={{ background: 'var(--paper-warm)', border: '1px solid var(--paper-border)' }}
            >
              {TEXTFOLD_LABELS.map(({ level, label }) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setDocFoldLevel(level)}
                  className="rounded px-2 py-0.5 text-[11px] cursor-pointer transition-colors"
                  style={{
                    background: docFoldLevel === level ? 'var(--ink)' : 'transparent',
                    color: docFoldLevel === level ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: docFoldLevel === level ? 600 : 400,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="w-px h-4 mx-0.5" style={{ background: 'var(--border)' }} />
            <button
              type="button"
              onClick={() =>
                openShareModal({
                  kind: 'doc',
                  targetId: activeTab.targetId,
                  title: activeTab.title,
                })
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer hover:bg-black/5"
            >
              <Share2 size={12} />
              <span>分享状态</span>
            </button>
            <button
              type="button"
              onClick={() => setSaveModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium cursor-pointer"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              <Save size={12} />
              <span>保存变更</span>
            </button>
          </>
        ) : activeMachineKey ? (
          <>
            <button
              type="button"
              onClick={() => startSimulation(activeMachineKey)}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer hover:bg-black/5 font-medium"
            >
              <Play size={12} />
              <span>单步试跑</span>
            </button>
            {pendingRevisions.length > 0 && (
              <button
                type="button"
                onClick={() => setRevisionDrawerOpen(true)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer font-medium"
                style={{ background: 'var(--green-soft)', color: 'var(--green)' }}
              >
                <GitPullRequest size={12} />
                <span>协商建议 ({pendingRevisions.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDagPanelOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer hover:bg-black/5"
            >
              <Network size={12} />
              <span>变更依赖</span>
            </button>
            <button
              type="button"
              onClick={() =>
                openPromptWorkbench(
                  '生成调整 Prompt',
                  '检查并按需补充上下文后复制给你的编码 Agent',
                  buildNegotiationPrompt(activeMachineKey),
                )
              }
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer hover:bg-black/5"
            >
              <Sparkles size={12} />
              <span>生成调整 Prompt</span>
            </button>
            <button
              type="button"
              onClick={() =>
                openPromptWorkbench(
                  '生成调整 Prompt',
                  '只带我勾的看法',
                  buildNegotiationPrompt(activeMachineKey),
                )
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer hover:bg-black/5"
            >
              <span>只带我勾的看法</span>
            </button>
            <button
              type="button"
              onClick={() => setSaveModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium cursor-pointer"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              <Save size={12} />
              <span>保存变更</span>
            </button>
          </>
        ) : (
          <>
            {activeTab?.kind === 'forest' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveForestView({
                      showExternalHops: !activeForestView.showExternalHops,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] cursor-pointer"
                  style={{
                    borderColor: activeForestView.showExternalHops
                      ? 'var(--accent)'
                      : 'var(--border)',
                    background: activeForestView.showExternalHops
                      ? 'var(--accent-soft)'
                      : 'transparent',
                    color: activeForestView.showExternalHops
                      ? 'var(--accent)'
                      : 'var(--text-secondary)',
                  }}
                >
                  <span>+ 外部 1 跳接口</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveForestView({ bridgeOnly: !activeForestView.bridgeOnly })
                  }
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] cursor-pointer"
                  style={{
                    borderColor: activeForestView.bridgeOnly ? 'var(--ink)' : 'var(--border)',
                    background: activeForestView.bridgeOnly ? 'var(--ink)' : 'transparent',
                    color: activeForestView.bridgeOnly ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  <span>交叉桥</span>
                </button>
                <div className="w-px h-4 mx-0.5" style={{ background: 'var(--border)' }} />
              </>
            )}
            {focusAdjacencyCapId && (
              <button
                type="button"
                onClick={() => setFocusAdjacencyCapId(null)}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] cursor-pointer"
                style={{
                  borderColor: 'var(--accent)',
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <span>+ 展开其余非邻接节点</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDagPanelOpen(true)}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer hover:bg-black/5"
            >
              <Network size={12} />
              <span>变更依赖</span>
            </button>
            <button
              type="button"
              onClick={() =>
                openShareModal({ kind: 'macro', targetId: 'default', title: '主视图' })
              }
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer hover:bg-black/5"
            >
              <Share2 size={12} />
              <span>分享状态</span>
            </button>
            {(openCommentsCount > 0 || pendingRevisions.length > 0) && (
              <>
                <div className="w-px h-4 mx-0.5" style={{ background: 'var(--border)' }} />
                <button
                  type="button"
                  onClick={() =>
                    openPromptWorkbench(
                      '生成调整 Prompt',
                      '汇总当前未解决评论与草稿上下文',
                      buildNegotiationPrompt(),
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium cursor-pointer"
                  style={{ background: 'var(--ink)', color: '#ffffff' }}
                >
                  <Sparkles size={12} />
                  <span>生成调整 Prompt ({openCommentsCount})</span>
                </button>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
