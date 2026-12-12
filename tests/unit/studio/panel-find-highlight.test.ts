import { describe, expect, test } from 'bun:test';

import { buildDemoStudioWebDrafts, createStudioStateDoc } from '@llman-sdd/core';

import { collectInPanelMatches } from '../../../apps/studio/src/components/InPanelFindBar.tsx';
import {
  contrastRatio,
  MIN_NON_TEXT_CONTRAST,
  STUDIO_CONTRAST_PALETTES,
} from '../../../apps/studio/src/ergonomics/contrast.ts';
import {
  resolvePanelFindState,
  splitHighlightSegments,
} from '../../../apps/studio/src/routing/panelFindHighlight.ts';
import { useStudioStore } from '../../../apps/studio/src/store/studioStore.ts';

// @llmanspec:req:r159
describe('studio panel find highlight (r159)', () => {
  test('resolvePanelFindState distinguishes active, match, dimmed, and none', () => {
    expect(
      resolvePanelFindState('studio-worldline', {
        open: false,
        query: 'world',
        matchIds: ['studio-worldline'],
        activeId: 'studio-worldline',
      }),
    ).toBe('none');

    expect(
      resolvePanelFindState('studio-worldline', {
        open: true,
        query: '   ',
        matchIds: ['studio-worldline'],
        activeId: 'studio-worldline',
      }),
    ).toBe('none');

    expect(
      resolvePanelFindState('studio-worldline', {
        open: true,
        query: 'nonexistent',
        matchIds: [],
        activeId: null,
      }),
    ).toBe('none');

    const input = {
      open: true,
      query: 'studio',
      matchIds: ['studio-worldline', 'studio-workbench'],
      activeId: 'studio-worldline',
    };
    expect(resolvePanelFindState('studio-worldline', input)).toBe('active');
    expect(resolvePanelFindState('studio-workbench', input)).toBe('match');
    expect(resolvePanelFindState('cli-output', input)).toBe('dimmed');

    expect(
      resolvePanelFindState('st-1', {
        open: true,
        query: 'submit',
        matchIds: [],
        activeId: null,
        hasAnyCanvasMatch: true,
      }),
    ).toBe('dimmed');

    const matchSet = new Set(['studio-worldline', 'studio-workbench']);
    expect(
      resolvePanelFindState('studio-workbench', {
        open: true,
        query: 'studio',
        matchIds: matchSet,
        activeId: 'studio-worldline',
      }),
    ).toBe('match');
  });

  test('find highlight border tokens meet >= 3.0:1 non-text contrast on both linear and washi skins', () => {
    for (const skin of ['linear', 'washi'] as const) {
      const palette = STUDIO_CONTRAST_PALETTES[skin];
      expect(contrastRatio(palette.findActiveBorder, palette.canvasBg)).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_CONTRAST,
      );
      expect(contrastRatio(palette.findMatchBorder, palette.canvasBg)).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_CONTRAST,
      );
      expect(contrastRatio(palette.findActiveBorder, '#ffffff')).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_CONTRAST,
      );
      expect(contrastRatio(palette.findMatchBorder, '#ffffff')).toBeGreaterThanOrEqual(
        MIN_NON_TEXT_CONTRAST,
      );
    }
  });

  test('splitHighlightSegments splits case-insensitively and preserves original casing', () => {
    expect(splitHighlightSegments('studio-Worldline', 'world')).toEqual([
      { text: 'studio-', matched: false },
      { text: 'World', matched: true },
      { text: 'line', matched: false },
    ]);

    expect(splitHighlightSegments('alpha-Alpha-ALPHA', 'alpha')).toEqual([
      { text: 'alpha', matched: true },
      { text: '-', matched: false },
      { text: 'Alpha', matched: true },
      { text: '-', matched: false },
      { text: 'ALPHA', matched: true },
    ]);

    expect(splitHighlightSegments('超时退回并解锁', '退回')).toEqual([
      { text: '超时', matched: false },
      { text: '退回', matched: true },
      { text: '并解锁', matched: false },
    ]);

    expect(splitHighlightSegments('studio-hub', '')).toEqual([
      { text: 'studio-hub', matched: false },
    ]);
    expect(splitHighlightSegments('studio-hub', 'missing')).toEqual([
      { text: 'studio-hub', matched: false },
    ]);
  });

  test('collectInPanelMatches attaches edgeUid on transition matches and store resets on close', () => {
    const drafts = buildDemoStudioWebDrafts();
    const stateDoc = createStudioStateDoc({
      id: 'demo',
      title: 'Demo',
      drafts,
      createdAt: '2026-12-12T00:00:00.000Z',
    });
    const rootKey = Object.keys(stateDoc.machines)[0]!;
    const firstTr = stateDoc.machines[rootKey]!.current!.transitions[0]!;
    const matches = collectInPanelMatches({
      tabKind: 'machine',
      specs: [],
      stateDoc,
      activeMachineKey: rootKey,
      specDetail: undefined,
      query: firstTr.event,
    });
    const edgeHit = matches.find((m) => m.kind === 'edge' && m.edgeUid === firstTr.uid);
    expect(edgeHit).toBeDefined();
    expect(edgeHit?.targetId).toBe(firstTr.fromUid);

    const store = useStudioStore.getState();
    store.setPanelFindOpen(true);
    store.setPanelFindQuery(firstTr.event);
    store.setPanelFindMatches(['st1'], 'st1', [firstTr.uid], firstTr.uid);
    expect(useStudioStore.getState().panelFindEdgeMatchIds).toEqual([firstTr.uid]);
    expect(useStudioStore.getState().panelFindActiveEdgeId).toBe(firstTr.uid);

    store.setPanelFindOpen(false);
    expect(useStudioStore.getState().panelFindMatchIds).toEqual([]);
    expect(useStudioStore.getState().panelFindActiveId).toBeNull();
    expect(useStudioStore.getState().panelFindEdgeMatchIds).toEqual([]);
    expect(useStudioStore.getState().panelFindActiveEdgeId).toBeNull();
  });
});
