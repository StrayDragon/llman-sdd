/**
 * Studio graph dialect visuals derived from nodeKind / edgeKind (replace-graph-dsl T3).
 */
import type { LucideIcon } from 'lucide-react';
import { AlertOctagon, CircleDot, Diamond, GitMerge, Play, Split, Target } from 'lucide-react';

export const NODE_KIND_OPTIONS = ['常规', '判断', '并行', '汇聚', '终态', '异常终态'] as const;
export const EDGE_KIND_OPTIONS = ['正常', '异常', '回退', '超时'] as const;
export const ACTOR_OPTIONS = ['人类', 'Agent', '系统', '外部'] as const;

export type NodeVisualRole =
  | 'initial'
  | 'judgment'
  | 'parallel'
  | 'join'
  | 'terminal'
  | 'errorTerminal'
  | 'normal';

export function resolveNodeVisualRole(opts: {
  nodeKind?: string;
  initial: boolean;
  heuristicTerminal: boolean;
}): NodeVisualRole {
  const k = (opts.nodeKind ?? '').trim();
  if (k === '判断') return 'judgment';
  if (k === '并行') return 'parallel';
  if (k === '汇聚') return 'join';
  if (k === '异常终态') return 'errorTerminal';
  if (k === '终态') return 'terminal';
  if (opts.initial) return 'initial';
  if (opts.heuristicTerminal) return 'terminal';
  return 'normal';
}

export function nodeVisualIcon(role: NodeVisualRole): LucideIcon {
  switch (role) {
    case 'initial':
      return Play;
    case 'judgment':
      return Diamond;
    case 'parallel':
      return Split;
    case 'join':
      return GitMerge;
    case 'terminal':
      return Target;
    case 'errorTerminal':
      return AlertOctagon;
    default:
      return CircleDot;
  }
}

export function nodeVisualColors(role: NodeVisualRole): {
  icon: string;
  border: string;
  bg: string;
  minimap: string;
} {
  switch (role) {
    case 'initial':
      return {
        icon: 'var(--ink)',
        border: 'var(--border)',
        bg: 'var(--surface)',
        minimap: '#14171f',
      };
    case 'judgment':
      return {
        icon: 'var(--t-flow)',
        border: 'var(--t-flow-bd)',
        bg: 'var(--t-flow-bg)',
        minimap: '#6d28d9',
      };
    case 'parallel':
      return {
        icon: '#2f54eb',
        border: '#bfd4ff',
        bg: '#f0f5ff',
        minimap: '#2f54eb',
      };
    case 'join':
      return {
        icon: '#0d7a6c',
        border: '#9ae6d5',
        bg: '#f0fdfa',
        minimap: '#0d7a6c',
      };
    case 'terminal':
      return {
        icon: 'var(--t-machine)',
        border: 'var(--border)',
        bg: 'var(--surface)',
        minimap: '#0d7a6c',
      };
    case 'errorTerminal':
      return {
        icon: 'var(--red)',
        border: '#fecaca',
        bg: 'var(--red-soft)',
        minimap: '#dc2626',
      };
    default:
      return {
        icon: 'var(--accent)',
        border: 'var(--border)',
        bg: 'var(--surface)',
        minimap: '#2f54eb',
      };
  }
}

export function nodeKindBadgeLabel(role: NodeVisualRole): string {
  switch (role) {
    case 'initial':
      return 'INITIAL';
    case 'judgment':
      return 'JUDGMENT';
    case 'parallel':
      return 'FORK';
    case 'join':
      return 'JOIN';
    case 'terminal':
      return 'TERMINAL';
    case 'errorTerminal':
      return 'ABORT';
    default:
      return 'STATE';
  }
}

export function edgeStrokeForKind(
  edgeKind: string | undefined,
  fallback: string,
): { stroke: string; dashed: boolean } {
  const k = (edgeKind ?? '').trim();
  if (k === '异常') return { stroke: 'var(--red)', dashed: true };
  if (k === '回退') return { stroke: 'var(--amber)', dashed: true };
  if (k === '超时') return { stroke: 'var(--text-muted)', dashed: true };
  return { stroke: fallback, dashed: false };
}

export function formatTransitionLabel(event: string, condition?: string): string {
  const c = condition?.trim();
  return c ? `${event} [${c}]` : event;
}
