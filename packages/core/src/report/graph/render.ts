import { renderMermaidASCII } from 'beautiful-mermaid';

import { connectedComponents } from './analysis.ts';
import { resolveGraphNodesAndEdges } from './graphData.ts';
import type { DepEdge, GraphFsIo, GraphNode, GraphOptions } from './types.ts';

export const GRAPH_OUTPUT_MODES = ['code', 'human'] as const;
export type GraphOutputMode = (typeof GRAPH_OUTPUT_MODES)[number];

const DEFERRED_CLASS_DEF =
  '    classDef deferred fill:#f1f3f5,stroke:#6c757d,stroke-dasharray: 5 5,color:#495057';
const MISSING_CLASS_DEF = '    classDef missing fill:#f8d7da,stroke:#dc3545,color:#333';

function componentLabel(nodes: GraphNode[], ids: Set<string>): string {
  const comp = nodes.filter((n) => ids.has(n.id));
  if (comp.length > 0 && comp.every((n) => n.status === 'active')) return '活跃';
  if (comp.length > 0 && comp.every((n) => n.status === 'deferred')) return '延后';
  return '混合';
}

const sanitize = (id: string): string => id.replaceAll('-', '_');

export function graphMermaid(io: GraphFsIo, root: string, opts: GraphOptions = {}): string[] {
  const { scope, nodes, edges } = resolveGraphNodesAndEdges(io, root, opts);

  if (nodes.length === 0) {
    return [
      'flowchart TD',
      opts.seed !== undefined
        ? `    empty["未找到变更 (change) '${opts.seed}' 或其无依赖关系"]`
        : `    empty["作用域 '${scope}' 内没有变更 (changes)"]`,
    ];
  }

  const nodeIds = nodes.map((n) => n.id);
  const components = connectedComponents(nodeIds, edges);
  const hasDeferred = nodes.some((n) => n.status === 'deferred');
  const hasMissing = nodes.some((n) => !n.present);

  const lines = ['flowchart TD'];
  if (components.length > 1) {
    components.forEach((comp, idx) => {
      const ids = new Set(comp);
      const label = componentLabel(nodes, ids);
      lines.push(`    subgraph sg${idx + 1}["${label}"]`);
      renderNodesAndEdges(nodes, edges, ids, lines, true);
      lines.push('    end');
    });
  } else {
    renderNodesAndEdges(nodes, edges, new Set(nodeIds), lines, false);
  }
  if (hasDeferred) lines.push(DEFERRED_CLASS_DEF);
  if (hasMissing) lines.push(MISSING_CLASS_DEF);
  return lines;
}

function renderNodesAndEdges(
  nodes: GraphNode[],
  edges: DepEdge[],
  ids: Set<string>,
  lines: string[],
  indented: boolean,
): void {
  const pad = indented ? '        ' : '    ';
  for (const node of nodes) {
    if (!ids.has(node.id)) continue;
    if (!node.present) lines.push(`${pad}${sanitize(node.id)}["${node.id} ⚠ 缺失"]:::missing`);
    else if (node.status === 'deferred')
      lines.push(`${pad}${sanitize(node.id)}["${node.id} [延后]"]:::deferred`);
    else lines.push(`${pad}${sanitize(node.id)}["${node.id}"]`);
  }
  for (const edge of edges) {
    if (!ids.has(edge.from)) continue;
    lines.push(`${pad}${sanitize(edge.from)} -->|依赖| ${sanitize(edge.to)}`);
  }
}

const LBRACKET_SENTINEL = '\uE001';
const RBRACKET_SENTINEL = '\uE002';

/** Strip style-only `classDef` lines, `:::class` suffixes, and escape inner brackets inside quoted labels. */
function sanitizeMermaidForAscii(mermaidLines: readonly string[]): string {
  return mermaidLines
    .filter((line) => !/^\s*classDef\s+/u.test(line))
    .map((line) =>
      line
        .replace(/:::[A-Za-z0-9_-]+\s*$/u, '')
        .replace(
          /\["([^"]*)"\]/gu,
          (_match, label: string) =>
            `["${label.replaceAll('[', LBRACKET_SENTINEL).replaceAll(']', RBRACKET_SENTINEL)}"]`,
        ),
    )
    .join('\n');
}

/** Synchronously render Mermaid flowchart lines into terminal Unicode/ASCII box art (cli-output r217). */
export function renderMermaidToHumanAscii(mermaidLines: readonly string[]): string {
  const source = sanitizeMermaidForAscii(mermaidLines);
  return renderMermaidASCII(source, { colorMode: 'none' })
    .replaceAll(LBRACKET_SENTINEL, '[')
    .replaceAll(RBRACKET_SENTINEL, ']');
}

/** Generate the human-readable terminal box-art dependency graph for `llman-sdd graph --output human`. */
export function graphHuman(io: GraphFsIo, root: string, opts: GraphOptions = {}): string {
  return renderMermaidToHumanAscii(graphMermaid(io, root, opts));
}
