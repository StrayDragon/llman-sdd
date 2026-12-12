import { describe, expect, test } from 'bun:test';

import {
  computeMachineAdjacencyFocus,
  resolveGraphVisualState,
} from '../../../apps/studio/src/routing/machineFocus.js';

describe('machineFocus (graph tab tri-state & Alt 1-hop adjacency)', () => {
  const sampleEdges = [
    { id: 'e1', source: 's0', target: 's1' },
    { id: 'e2', source: 's1', target: 's2' },
    { id: 'b1', source: 's2', target: 's0', busGroupId: 's0|reset|top' },
    { id: 'b2', source: 's3', target: 's0', busGroupId: 's0|reset|top' },
    { id: 'pe-up', source: 'portal:up:cap-a', target: '__machine_boundary__' },
  ];

  test('resolveGraphVisualState preserves strict precedence selected > hover > rest', () => {
    expect(resolveGraphVisualState({ selected: false, hovered: false })).toBe('rest');
    expect(resolveGraphVisualState({ selected: false, hovered: true })).toBe('hover');
    expect(resolveGraphVisualState({ selected: true, hovered: false })).toBe('selected');
    expect(resolveGraphVisualState({ selected: true, hovered: true })).toBe('selected');
  });

  test('computes 1-hop adjacency for state node without pulling unrelated nodes', () => {
    const res = computeMachineAdjacencyFocus({ kind: 'node', id: 's1' }, sampleEdges);
    expect(res).not.toBeNull();
    expect(res!.kind).toBe('node');
    expect([...res!.nodes].sort()).toEqual(['s0', 's1', 's2']);
    expect([...res!.edges].sort()).toEqual(['e1', 'e2']);
    expect(res!.nodes.has('s3')).toBe(false);
    expect(res!.edges.has('b1')).toBe(false);
  });

  test('computes edge 1-hop adjacency including sibling bus edges', () => {
    const res = computeMachineAdjacencyFocus({ kind: 'edge', id: 'b1' }, sampleEdges);
    expect(res).not.toBeNull();
    expect(res!.kind).toBe('edge');
    expect([...res!.nodes].sort()).toEqual(['s0', 's2']);
    expect([...res!.edges]).toEqual(['b1']);
    expect([...res!.siblingBusEdges]).toEqual(['b2']);
  });

  test('computes 1-hop adjacency for external boundary portal pill and ignores structural frames', () => {
    const portalRes = computeMachineAdjacencyFocus(
      { kind: 'node', id: 'portal:up:cap-a' },
      sampleEdges,
    );
    expect(portalRes).not.toBeNull();
    expect(portalRes!.nodes.has('portal:up:cap-a')).toBe(true);
    expect(portalRes!.edges.has('pe-up')).toBe(true);
    expect(portalRes!.nodes.has('s0')).toBe(false);

    expect(
      computeMachineAdjacencyFocus({ kind: 'node', id: '__machine_boundary__' }, sampleEdges),
    ).toBeNull();
    expect(
      computeMachineAdjacencyFocus({ kind: 'node', id: '__parent_context__' }, sampleEdges),
    ).toBeNull();
  });
});
