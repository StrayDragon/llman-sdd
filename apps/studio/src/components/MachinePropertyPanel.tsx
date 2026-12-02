/**
 * Machine canvas property panel: zh-Hans column writeback for @nodes / edge optional cols (T3).
 * Text fields use a local draft and commit one aggregated patch on blur or 600ms idle (r196).
 */
import {
  isAnnotationOnlyPatch,
  splitMachineKey,
  type StudioStateNode,
  type StudioTransitionEdge,
} from '@llman-sdd/core/studio';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';

import { ACTOR_OPTIONS, EDGE_KIND_OPTIONS, NODE_KIND_OPTIONS } from '../graph/irVisual.ts';
import { formatNestRefCell, resolveNestRefInput } from '../nest/nestRef.ts';
import { useStudioStore } from '../store/studioStore.ts';
import {
  anchorPropertyPanel,
  clampPanelPosition,
  queryFocusScreenRect,
} from './propertyPanelAnchor.ts';
import { buildMetaPatch, isMetaPatchNoop } from './propertyPanelCommit.ts';

type MetaEntity = 'node' | 'edge';

interface PropertyDraftContext {
  machineKey: string | null;
  entity: MetaEntity | null;
  uid: string | null;
  draft: Record<string, string>;
  dirty: Set<string>;
}

interface NestDraftContext {
  machineKey: string | null;
  stateUid: string | null;
  value: string;
}

function valuesFor(
  state: StudioStateNode | undefined,
  edge: StudioTransitionEdge | undefined,
): Record<string, string> {
  if (state) {
    return {
      summary: state.summary ?? '',
      bind: state.bind ?? '',
      done: state.done ?? '',
    };
  }
  if (edge) {
    return {
      event: edge.event ?? '',
      condition: edge.condition ?? '',
      verify: edge.verify ?? '',
      action: edge.action ?? '',
      meta: edge.meta ?? '',
    };
  }
  return {};
}

export function MachinePropertyPanel() {
  const {
    tabs,
    activeTabId,
    stateDoc,
    canvasFocus,
    worldlineOpen,
    theoremsOpen,
    getActiveMachineKey,
    updateStateMeta,
    updateEdgeMeta,
    setCanvasFocus,
  } = useStudioStore();

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const machineKey = getActiveMachineKey();
  const machine = machineKey ? stateDoc?.machines[machineKey]?.current : null;

  const focus =
    activeTab?.kind === 'machine' &&
    canvasFocus &&
    (canvasFocus.kind === 'state' || canvasFocus.kind === 'edge')
      ? canvasFocus
      : null;

  const state =
    focus?.kind === 'state' && machine ? machine.states.find((s) => s.uid === focus.id) : undefined;
  const edge =
    focus?.kind === 'edge' && machine
      ? machine.transitions.find((t) => t.uid === focus.id)
      : undefined;

  const [nestDraft, setNestDraft] = useState('');
  const [metaDraft, setMetaDraft] = useState<Record<string, string>>(() => valuesFor(state, edge));
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(new Set());
  const focusKey = focus ? `${focus.kind}:${focus.id}` : '';
  const panelRef = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState({ left: 24, top: 76 });
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contextRef = useRef<PropertyDraftContext>({
    machineKey: null,
    entity: null,
    uid: null,
    draft: {},
    dirty: new Set(),
  });
  const nestRef = useRef<NestDraftContext>({ machineKey: null, stateUid: null, value: '' });
  const commitRef = useRef<() => void>(() => {});

  const commitMetaDraft = (): void => {
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    const ctx = contextRef.current;
    if (!ctx.machineKey || !ctx.entity || !ctx.uid || ctx.dirty.size === 0) return;
    const patch = buildMetaPatch([...ctx.dirty], ctx.draft);
    const live = useStudioStore.getState();
    const doc = live.stateDoc;
    const machine = ctx.machineKey ? doc?.machines[ctx.machineKey]?.current : null;
    if (!machine) return;
    const current =
      ctx.entity === 'node'
        ? machine.states.find((s) => s.uid === ctx.uid)
        : machine.transitions.find((t) => t.uid === ctx.uid);
    if (!current) {
      setDirtyFields(new Set());
      return;
    }
    if (isMetaPatchNoop(current as unknown as Record<string, string | undefined>, patch)) {
      setDirtyFields(new Set());
      return;
    }
    const annotation = isAnnotationOnlyPatch(ctx.entity, patch);
    if (ctx.entity === 'node') {
      live.updateStateMeta(
        ctx.machineKey,
        ctx.uid,
        patch as { summary?: string; bind?: string; done?: string },
        { annotation },
      );
    } else {
      live.updateEdgeMeta(
        ctx.machineKey,
        ctx.uid,
        patch as {
          event?: string;
          condition?: string;
          verify?: string;
          action?: string;
          meta?: string;
        },
        { annotation },
      );
    }
    setDirtyFields(new Set());
  };

  const commitNestDraft = (): void => {
    const ctx = nestRef.current;
    if (!ctx.machineKey || !ctx.stateUid) return;
    const live = useStudioStore.getState();
    const doc = live.stateDoc;
    const machine = doc?.machines[ctx.machineKey]?.current;
    if (!machine) return;
    const st = machine.states.find((s) => s.uid === ctx.stateUid);
    if (!st) return;
    const raw = ctx.value.trim();
    let next: string | undefined;
    if (raw === '') {
      next = undefined;
    } else {
      const resolved = resolveNestRefInput(ctx.value, doc?.machines ?? {});
      if (resolved) next = resolved;
      else if (doc?.machines[raw]) next = raw;
      else return;
    }
    if ((st.nestKey ?? '') === (next ?? '')) return;
    live.updateStateMeta(ctx.machineKey, ctx.stateUid, { nestKey: next }, { annotation: false });
  };

  const flushDraft = (): void => {
    commitMetaDraft();
    commitNestDraft();
  };

  // Defer blur commits so a right-click on the canvas can open its radial menu
  // before the state-doc re-render replaces the edge-label DOM node.
  const deferFlushDraft = (): void => {
    setTimeout(() => {
      commitRef.current();
    }, 0);
  };

  const setField = (field: string, value: string): void => {
    setMetaDraft((prev) => ({ ...prev, [field]: value }));
    setDirtyFields((prev) => {
      const next = new Set(prev);
      next.add(field);
      return next;
    });
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => {
      commitTimer.current = null;
      commitRef.current();
    }, 600);
  };

  useEffect(() => {
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    setMetaDraft(valuesFor(state, edge));
    setDirtyFields(new Set());
  }, [state?.uid, edge?.uid, machineKey]);

  useEffect(() => {
    if (state?.nestKey) setNestDraft(formatNestRefCell(state.nestKey));
    else setNestDraft('');
  }, [state?.uid, state?.nestKey]);

  useEffect(() => {
    if (dirtyFields.size > 0) return;
    const next = valuesFor(state, edge);
    setMetaDraft((prev) => {
      let changed = false;
      const merged = { ...prev };
      for (const [key, value] of Object.entries(next)) {
        if (merged[key] !== value) {
          merged[key] = value;
          changed = true;
        }
      }
      return changed ? merged : prev;
    });
  }, [
    state?.summary,
    state?.bind,
    state?.done,
    edge?.event,
    edge?.condition,
    edge?.verify,
    edge?.action,
    edge?.meta,
    dirtyFields.size,
  ]);

  useEffect(() => {
    contextRef.current = {
      machineKey: machineKey ?? null,
      entity: state ? 'node' : edge ? 'edge' : null,
      uid: state?.uid ?? edge?.uid ?? null,
      draft: metaDraft,
      dirty: dirtyFields,
    };
    nestRef.current = {
      machineKey: machineKey ?? null,
      stateUid: state?.uid ?? null,
      value: nestDraft,
    };
  });

  useEffect(() => {
    commitRef.current = flushDraft;
  });

  useEffect(() => {
    useStudioStore.getState().registerPropertyDraftFlusher(() => commitRef.current());
    return () => useStudioStore.getState().registerPropertyDraftFlusher(null);
  }, []);

  useEffect(() => {
    return () => {
      commitRef.current();
    };
  }, [focusKey]);

  useEffect(() => {
    commitRef.current();
  }, [activeTabId]);

  useEffect(() => {
    if (worldlineOpen || theoremsOpen) commitRef.current();
  }, [worldlineOpen, theoremsOpen]);

  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
  }, [focusKey]);

  useLayoutEffect(() => {
    if (!focus) return;
    const rect = queryFocusScreenRect(focus.kind, focus.id);
    if (!rect) return;
    const box = panelRef.current?.getBoundingClientRect();
    const panel = { width: box?.width || 300, height: box?.height || 420 };
    const next = anchorPropertyPanel({
      focus: rect,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      panel,
    });
    setAnchor(next);
  }, [focus, focusKey, state?.uid, edge?.uid]);

  const hidden =
    !focus || !machineKey || !machine || worldlineOpen || theoremsOpen || (!state && !edge);

  const title = useMemo(() => {
    if (state) return `节点 · ${state.name}`;
    if (edge) {
      const from = machine?.states.find((s) => s.uid === edge.fromUid)?.name ?? edge.fromUid;
      const to = machine?.states.find((s) => s.uid === edge.toUid)?.name ?? edge.toUid;
      return `转移 · ${from} → ${to}`;
    }
    return '属性';
  }, [state, edge, machine?.states]);

  if (hidden) return null;

  const fieldCls =
    'w-full rounded-md border px-2 py-1.5 text-xs outline-none focus:border-[var(--ink)]';
  const labelCls = 'text-[10px] font-semibold font-mono tracking-wide';
  const labelStyle = { color: 'var(--text-muted)' } as const;
  const panelSize = {
    width: panelRef.current?.offsetWidth || 300,
    height: panelRef.current?.offsetHeight || 420,
  };
  const viewport = {
    width: typeof window === 'undefined' ? 1440 : window.innerWidth,
    height: typeof window === 'undefined' ? 900 : window.innerHeight,
  };
  const pos = clampPanelPosition(
    { left: anchor.left + dragOffset.x, top: anchor.top + dragOffset.y },
    viewport,
    panelSize,
  );

  const onHeaderPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY };
  };
  const onHeaderPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    dragRef.current = { ...drag, startX: e.clientX, startY: e.clientY };
    setDragOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
  };
  const onHeaderPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  return (
    <aside
      ref={panelRef}
      className="fixed z-30 studio-float w-[min(100vw-24px,300px)] p-3 flex flex-col gap-2.5 text-xs max-h-[min(72vh,calc(100vh-24px))] overflow-y-auto"
      aria-label="节点与转移属性面板"
      data-testid="machine-property-panel"
      style={{ left: pos.left, top: pos.top }}
    >
      <div
        className="flex items-start justify-between gap-2 cursor-grab active:cursor-grabbing select-none"
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
        onPointerCancel={onHeaderPointerUp}
        title="拖动移动面板"
      >
        <div className="font-semibold text-[11.5px] leading-snug pr-1">{title}</div>
        <button
          type="button"
          title="关闭"
          onClick={() => setCanvasFocus(null)}
          className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
        >
          <X size={12} />
        </button>
      </div>

      {state && (
        <>
          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              类型
            </label>
            <select
              value={state.nodeKind ?? ''}
              onChange={(e) => {
                const v = e.target.value.trim();
                updateStateMeta(
                  machineKey!,
                  state.uid,
                  { nodeKind: v === '' ? undefined : v },
                  { annotation: false },
                );
              }}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            >
              <option value="">（未指定）</option>
              {NODE_KIND_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              人类说明
            </label>
            <textarea
              aria-label="人类说明"
              rows={3}
              value={metaDraft.summary ?? ''}
              onChange={(e) => setField('summary', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)', resize: 'vertical' }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              引用
            </label>
            <input
              value={nestDraft}
              onChange={(e) => setNestDraft(e.target.value)}
              onBlur={deferFlushDraft}
              placeholder="@req:r10#场景名"
              className={`${fieldCls} font-mono`}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
            {state.nestKey && (
              <div
                className="text-[10px] font-mono truncate"
                style={{ color: 'var(--text-muted)' }}
              >
                {splitMachineKey(state.nestKey)?.scenarioName ?? state.nestKey}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              执行方
            </label>
            <select
              value={state.actor ?? ''}
              onChange={(e) => {
                const v = e.target.value.trim();
                updateStateMeta(
                  machineKey!,
                  state.uid,
                  { actor: v === '' ? undefined : v },
                  { annotation: true },
                );
              }}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            >
              <option value="">（未指定）</option>
              {ACTOR_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              落地锚点
            </label>
            <input
              value={metaDraft.bind ?? ''}
              onChange={(e) => setField('bind', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              完成标准
            </label>
            <input
              value={metaDraft.done ?? ''}
              onChange={(e) => setField('done', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
          </div>
        </>
      )}

      {edge && (
        <>
          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              触发
            </label>
            <input
              value={metaDraft.event ?? ''}
              onChange={(e) => setField('event', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
          </div>

          {machine?.graphKind === 'flow' && (
            <div className="flex flex-col gap-1">
              <label className={labelCls} style={labelStyle}>
                验证
              </label>
              <input
                aria-label="验证"
                value={metaDraft.verify ?? ''}
                onChange={(e) => setField('verify', e.target.value)}
                onBlur={deferFlushDraft}
                placeholder="@req:rN"
                className={fieldCls}
                style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              条件
            </label>
            <input
              aria-label="条件"
              value={metaDraft.condition ?? ''}
              onChange={(e) => setField('condition', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              边类型
            </label>
            <select
              value={edge.edgeKind ?? ''}
              onChange={(e) => {
                const v = e.target.value.trim();
                updateEdgeMeta(
                  machineKey!,
                  edge.uid,
                  { edgeKind: v === '' ? undefined : v },
                  { annotation: false },
                );
              }}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            >
              <option value="">（未指定）</option>
              {EDGE_KIND_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              执行方
            </label>
            <select
              value={edge.actor ?? ''}
              onChange={(e) => {
                const v = e.target.value.trim();
                updateEdgeMeta(
                  machineKey!,
                  edge.uid,
                  { actor: v === '' ? undefined : v },
                  { annotation: true },
                );
              }}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            >
              <option value="">（未指定）</option>
              {ACTOR_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              动作
            </label>
            <input
              value={metaDraft.action ?? ''}
              onChange={(e) => setField('action', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className={labelCls} style={labelStyle}>
              元信息
            </label>
            <input
              value={metaDraft.meta ?? ''}
              onChange={(e) => setField('meta', e.target.value)}
              onBlur={deferFlushDraft}
              className={fieldCls}
              style={{ borderColor: 'var(--border)', background: 'var(--bg)' }}
            />
          </div>
        </>
      )}
    </aside>
  );
}
