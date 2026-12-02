/**
 * Right-Anchored Multi-Branch Worldline Drawer (Axiom 1: Proximity Anchor to Top-Right Trigger).
 * Supports non-destructive parentId/actor branch tree, Git Worktree peer switching,
 * and 1:1 live interactive canvas overlay diff. Production-pure monochrome SVG UI.
 */
import {
  computeWorldlineOverlayDiff,
  formatStudioDateTime,
  partitionTimelineEntries,
} from '@llman-sdd/core/studio';
import { Check, Clock, GitBranch, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { buildTruthWinsPrompt, getPendingDriftProposals } from '../drift/reconcileOverlay.ts';
import { useStudioStore } from '../store/studioStore.ts';
import { anchorConfirmPopover } from './confirmPopoverAnchor.ts';

export function WorldlineDrawer() {
  const {
    tabs,
    activeTabId,
    worldlineOpen,
    worldlineComparing,
    worldlineCompareAId,
    activeWorkspace,
    peerWorktrees,
    stateDoc,
    setWorldlineOpen,
    setLinterOpen,
    switchWorldlineTo,
    toggleWorldlineCompare,
    clearWorldlineCompare,
    switchWorkspace,
    decideRevision,
    openPromptWorkbench,
    buildNegotiationPrompt,
    getActiveMachineKey,
    getDiagnosticsForMachine,
  } = useStudioStore();

  const [olderOpen, setOlderOpen] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<{
    idx: number;
    anchor: { left: number; top: number; right: number; bottom: number };
  } | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nowIso = useMemo(() => new Date().toISOString(), []);
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const machineKey = getActiveMachineKey() ?? (stateDoc ? Object.keys(stateDoc.machines)[0] : null);
  const timeline = machineKey && stateDoc ? stateDoc.timelines[machineKey] : undefined;
  const entries = timeline?.entries ?? [];
  const { recent, older } = useMemo(
    () => partitionTimelineEntries(entries, nowIso, timeZone, 7),
    [entries, nowIso, timeZone],
  );

  useEffect(() => {
    if (!pendingSwitch) return;
    confirmButtonRef.current?.focus();
  }, [pendingSwitch]);

  useEffect(() => {
    if (!pendingSwitch) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPendingSwitch(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingSwitch]);

  useEffect(() => {
    setPendingSwitch(null);
  }, [machineKey, activeTabId, worldlineOpen]);

  if (!worldlineOpen || !stateDoc || !activeWorkspace || activeTab?.kind === 'new-tab') return null;

  const headIdx = timeline?.headIdx ?? 0;
  const pendingDrift = getPendingDriftProposals(stateDoc.revisions, machineKey);
  const pendingEntry = pendingSwitch ? entries[pendingSwitch.idx] : undefined;
  const currentHeadEntry = entries[headIdx];
  const pendingOverlay = pendingEntry
    ? computeWorldlineOverlayDiff(currentHeadEntry?.snapshot ?? null, pendingEntry.snapshot)
    : null;
  const popoverViewport = {
    width: typeof window === 'undefined' ? 1440 : window.innerWidth,
    height: typeof window === 'undefined' ? 900 : window.innerHeight,
  };
  const popoverPosition = pendingSwitch
    ? anchorConfirmPopover({
        anchor: pendingSwitch.anchor,
        panel: { width: 320, height: 360 },
        viewport: popoverViewport,
      })
    : null;
  const actorLabelOf = (entry: (typeof entries)[number]): string =>
    entry.isBase ? '原规格' : entry.actor === 'agent' ? 'Agent' : '你';

  // Compute branch lane indentation cleanly from parentId
  const laneOf = new Map<string, number>([['BASE', 0]]);
  const firstChildUsed = new Set<string>();
  entries.forEach((e, idx) => {
    if (idx === 0) return;
    const pId = e.parentId && laneOf.has(e.parentId) ? e.parentId : 'BASE';
    const pLane = laneOf.get(pId) ?? 0;
    if (!firstChildUsed.has(pId)) {
      firstChildUsed.add(pId);
      laneOf.set(e.id, pLane);
    } else {
      laneOf.set(e.id, Math.min(2, pLane + 1));
    }
  });

  return (
    <aside
      aria-label="世界线抽屉"
      className="fixed right-3 top-[56px] bottom-3.5 w-[344px] z-40 studio-float flex flex-col overflow-hidden"
    >
      <div
        className="flex items-start justify-between gap-2 px-3 py-2.5 border-b"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Clock size={13} />
            <span className="truncate">世界线 · {machineKey ?? activeWorkspace.repo}</span>
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            点「切到此节点」并确认后切左侧 1:1 真实画布；点「与当前对比」直接在画布上红绿高亮
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭世界线"
          onClick={() => setWorldlineOpen(false)}
          className="p-1 rounded hover:bg-black/5 cursor-pointer"
        >
          <X size={13} />
        </button>
      </div>

      {/* Git Worktree Strip (Monochrome GitBranch SVG, zero emojis) */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] border-b"
        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
      >
        <span
          className="inline-flex items-center gap-1.5 font-mono font-semibold"
          style={{ color: 'var(--ink)' }}
        >
          <GitBranch size={12} />
          <span>{activeWorkspace.branch}</span>
        </span>
        {peerWorktrees.length > 0 ? (
          <div className="inline-flex items-center gap-1">
            {peerWorktrees.map((pw) => (
              <button
                key={pw.wsKey}
                type="button"
                onClick={() => void switchWorkspace(pw.wsKey)}
                className="rounded border px-1.5 py-0.5 text-[10px] cursor-pointer hover:bg-black/5"
                style={{ borderColor: 'var(--border)' }}
              >
                切 {pw.branch}
              </button>
            ))}
          </div>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>单工作树</span>
        )}
      </div>

      {/* Branching Snapshot Tree */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col gap-1.5">
        {pendingDrift.length > 0 && (
          <div className="flex flex-col gap-2 mb-1">
            {pendingDrift.map((rev) => {
              const draft = stateDoc.machines[rev.machineKey];
              return (
                <div
                  key={rev.id}
                  className="rounded-lg border border-dashed p-2.5 text-xs flex flex-col gap-2"
                  style={{
                    borderColor: 'var(--green)',
                    background: 'var(--green-soft)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono text-[10px] font-semibold"
                      style={{ color: 'var(--green)' }}
                    >
                      {rev.id} · Agent · 逻辑漂移校准
                    </span>
                    <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {rev.ops.length} 项观测
                    </span>
                  </div>
                  <div className="text-[11.5px] leading-relaxed">{rev.rationale}</div>
                  <div className="flex items-center justify-end gap-1.5 pt-0.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void decideRevision(rev.id, 'reject')}
                      className="rounded border px-2 py-0.5 text-[10px] cursor-pointer hover:bg-black/5"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                    >
                      忽略
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openPromptWorkbench(
                          '逻辑漂移校准 · 真理胜出',
                          '附 Trace 观测证据与精确对象锚点，确认后复制给编码 Agent 清理违规实现代码',
                          buildTruthWinsPrompt({
                            repo: activeWorkspace.repo,
                            branch: activeWorkspace.branch,
                            wsKey: activeWorkspace.wsKey,
                            stateId: stateDoc.id,
                            machineKey: rev.machineKey,
                            sourceFile: draft?.sourceFile ?? '',
                            proposals: [rev],
                          }),
                        )
                      }
                      className="rounded border px-2 py-0.5 text-[10px] font-medium cursor-pointer hover:bg-black/5"
                      style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}
                    >
                      真理胜出
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void decideRevision(rev.id, 'accept').then(() => {
                          if (getDiagnosticsForMachine(rev.machineKey).length > 0) {
                            setLinterOpen(true);
                          }
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer"
                      style={{ background: 'var(--green)', color: '#ffffff' }}
                    >
                      <Check size={10} />
                      <span>追认新意图</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {entries.length === 0 ? (
          <div className="text-xs p-3 text-center" style={{ color: 'var(--text-muted)' }}>
            打开任意状态机后即可查看和对比分支历史。
          </div>
        ) : (
          <>
            {recent.toReversed().map((entry) => {
              const idx = entries.indexOf(entry);
              const isHead = idx === headIdx;
              const isCmpA = worldlineComparing && worldlineCompareAId === entry.id;
              const lane = laneOf.get(entry.id) ?? 0;
              const actorLabel = entry.isBase ? '原规格' : entry.actor === 'agent' ? 'Agent' : '你';
              return (
                <div
                  key={`${entry.id}-${String(entry.seq)}`}
                  className="rounded-lg border p-2.5 text-xs cursor-default transition-colors"
                  style={{
                    marginLeft: lane * 14,
                    borderColor: isHead
                      ? 'var(--green)'
                      : isCmpA
                        ? 'var(--accent)'
                        : 'var(--border)',
                    background: isHead ? 'var(--green-soft)' : 'var(--surface)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span
                      className="font-mono text-[10px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {entry.isBase
                        ? '原规格'
                        : `${entry.id}${entry.parentId && entry.parentId !== 'BASE' ? ` <- ${entry.parentId}` : ''} · ${actorLabel}`}
                    </span>
                    <div className="inline-flex items-center gap-1">
                      {isHead && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
                          style={{ background: 'var(--green)', color: '#fff' }}
                        >
                          画布当前
                        </span>
                      )}
                      {isCmpA && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold"
                          style={{ background: 'var(--accent)', color: '#fff' }}
                        >
                          对比基准
                        </span>
                      )}
                      {entry.annotation && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px]"
                          style={{
                            background: 'var(--surface-subtle)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          备注
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="font-medium text-[12px]">{entry.label}</div>
                  <div className="flex items-center justify-between mt-1.5">
                    <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      {formatStudioDateTime(entry.createdAt, timeZone)}
                    </span>
                    {!isHead && machineKey && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleWorldlineCompare(entry.id);
                          }}
                          className="rounded border px-1.5 py-0.5 text-[10px] cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          {isCmpA ? '取消对比' : '与当前对比'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setPendingSwitch({
                              idx,
                              anchor: {
                                left: rect.left,
                                top: rect.top,
                                right: rect.right,
                                bottom: rect.bottom,
                              },
                            });
                          }}
                          className="rounded border px-1.5 py-0.5 text-[10px] cursor-pointer"
                          style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                        >
                          切到此节点
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {older.length > 0 && (
              <div className="mt-1">
                <button
                  type="button"
                  onClick={() => setOlderOpen((open) => !open)}
                  className="w-full text-left text-[10px] px-1 py-1 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {olderOpen ? '收起更早' : `更早（${String(older.length)}）`}
                </button>
                {olderOpen
                  ? older.toReversed().map((entry) => {
                      const idx = entries.indexOf(entry);
                      const isHead = idx === headIdx;
                      const isCmpA = worldlineComparing && worldlineCompareAId === entry.id;
                      const lane = laneOf.get(entry.id) ?? 0;
                      const actorLabel = entry.isBase
                        ? '原规格'
                        : entry.actor === 'agent'
                          ? 'Agent'
                          : '你';
                      return (
                        <div
                          key={`older-${entry.id}-${String(entry.seq)}`}
                          className="rounded-lg border p-2.5 text-xs cursor-default transition-colors mb-1"
                          style={{
                            marginLeft: lane * 14,
                            borderColor: 'var(--border)',
                            background: 'var(--surface)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-medium text-[12px]">{entry.label}</div>
                            {entry.annotation && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[9px]"
                                style={{
                                  background: 'var(--surface-subtle)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                备注
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between mt-1.5">
                            <span
                              className="text-[10px] font-mono"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {formatStudioDateTime(entry.createdAt, timeZone)}
                            </span>
                            {!isHead && machineKey && (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleWorldlineCompare(entry.id);
                                  }}
                                  className="rounded border px-1.5 py-0.5 text-[10px] cursor-pointer"
                                  style={{ borderColor: 'var(--border)' }}
                                >
                                  {isCmpA ? '取消对比' : '与当前对比'}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setPendingSwitch({
                                      idx,
                                      anchor: {
                                        left: rect.left,
                                        top: rect.top,
                                        right: rect.right,
                                        bottom: rect.bottom,
                                      },
                                    });
                                  }}
                                  className="rounded border px-1.5 py-0.5 text-[10px] cursor-pointer"
                                  style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                                >
                                  切到此节点
                                </button>
                              </div>
                            )}
                          </div>
                          {isCmpA ? (
                            <span
                              className="mt-1 block text-[9px]"
                              style={{ color: 'var(--accent)' }}
                            >
                              对比基准
                            </span>
                          ) : null}
                          <span className="sr-only">{actorLabel}</span>
                        </div>
                      );
                    })
                  : null}
              </div>
            )}
          </>
        )}
      </div>

      <div
        className="p-2.5 border-t flex flex-col gap-1.5"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
      >
        <button
          type="button"
          onClick={() =>
            openPromptWorkbench(
              '生成调整 Prompt',
              '汇总当前语义差异与未解决评论，确认后复制给编码 Agent',
              buildNegotiationPrompt(machineKey ?? undefined),
            )
          }
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium cursor-pointer"
          style={{ background: 'var(--ink)', color: 'var(--surface)' }}
        >
          <Sparkles size={13} />
          <span>生成调整 Prompt</span>
        </button>
      </div>

      {pendingSwitch && pendingEntry && popoverPosition && typeof document !== 'undefined'
        ? createPortal(
            <>
              <div
                className="fixed inset-0 z-[60] bg-black/10"
                onClick={() => setPendingSwitch(null)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-label="切换世界线节点确认"
                className="fixed z-[70] studio-float w-[320px] max-h-[min(70vh,420px)] overflow-y-auto p-3 text-xs flex flex-col gap-2"
                style={{ left: popoverPosition.left, top: popoverPosition.top }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[12px]">切换世界线节点</div>
                  <button
                    type="button"
                    aria-label="取消切换"
                    onClick={() => setPendingSwitch(null)}
                    className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </div>
                <div
                  className="rounded border p-2"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
                >
                  <div className="font-medium text-[12px]">{pendingEntry.label}</div>
                  <div
                    className="font-mono text-[10px] mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {pendingEntry.id} · {actorLabelOf(pendingEntry)}
                  </div>
                </div>
                <dl className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1 text-[11px]">
                  <dt style={{ color: 'var(--text-muted)' }}>时间</dt>
                  <dd>{formatStudioDateTime(pendingEntry.createdAt, timeZone)}</dd>
                  <dt style={{ color: 'var(--text-muted)' }}>分支</dt>
                  <dd className="font-mono">{pendingEntry.branchRef ?? activeWorkspace.branch}</dd>
                  <dt style={{ color: 'var(--text-muted)' }}>父节点</dt>
                  <dd className="font-mono">{pendingEntry.parentId ?? '原规格'}</dd>
                  <dt style={{ color: 'var(--text-muted)' }}>当前画布</dt>
                  <dd className="font-mono">
                    {currentHeadEntry
                      ? `${currentHeadEntry.id} · ${currentHeadEntry.label}`
                      : '未记录'}
                  </dd>
                  <dt style={{ color: 'var(--text-muted)' }}>差异</dt>
                  <dd>
                    {pendingOverlay
                      ? `+${String(pendingOverlay.addedStateUids.length)} 节点 / -${String(pendingOverlay.removedStates.length)} 节点 / ~${String(pendingOverlay.changedStateUids.length)} 节点；+${String(pendingOverlay.addedEdgeUids.length)} 边 / -${String(pendingOverlay.removedEdges.length)} 边`
                      : '无差异'}
                  </dd>
                </dl>
                <div
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  切换后画布回到该节点，后续修改会从这里分叉。
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPendingSwitch(null)}
                    className="rounded border px-2 py-1 text-[11px] cursor-pointer hover:bg-black/5"
                    style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                  >
                    取消
                  </button>
                  <button
                    ref={confirmButtonRef}
                    type="button"
                    onClick={() => {
                      if (!pendingSwitch || !machineKey) return;
                      switchWorldlineTo(machineKey, pendingSwitch.idx);
                      clearWorldlineCompare();
                      setPendingSwitch(null);
                    }}
                    className="rounded px-2 py-1 text-[11px] font-medium cursor-pointer"
                    style={{ background: 'var(--ink)', color: 'var(--surface)' }}
                  >
                    确认切换
                  </button>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </aside>
  );
}
