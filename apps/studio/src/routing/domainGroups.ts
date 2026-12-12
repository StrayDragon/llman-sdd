/**
 * Exclusive Domain Group classifier & spatial band packer for Main View (Axiom 5).
 * Ensures every spec belongs to at most ONE visual domain group with zero overlapping frames.
 */
import type {
  ForestEdgeEvidence,
  SpecIndexEdge,
  SpecIndexItem,
  StudioManualGroup,
} from '@llman-sdd/core/studio';

export type GroupTone = 'blue' | 'teal' | 'violet' | 'amber';

export interface VisualDomainGroup {
  id: string;
  title: string;
  tone: GroupTone;
  memberIds: string[];
}

interface DomainRule {
  id: string;
  title: string;
  tone: GroupTone;
  match: (spec: SpecIndexItem) => boolean;
}

const KNOWN_DOMAIN_RULES: DomainRule[] = [
  {
    id: 'dom-spec',
    title: '规格创作与校验域',
    tone: 'blue',
    match: (s) => s.id.startsWith('spec-'),
  },
  {
    id: 'dom-change',
    title: 'Change 生命周期域',
    tone: 'teal',
    match: (s) => s.id.startsWith('change-'),
  },
  {
    id: 'dom-cli',
    title: 'CLI 面域',
    tone: 'violet',
    match: (s) => s.id.startsWith('cli-'),
  },
  {
    id: 'dom-init',
    title: '初始化与分发域',
    tone: 'amber',
    match: (s) => s.id.startsWith('init-') || s.id.startsWith('skills-'),
  },
  {
    id: 'dom-studio',
    title: 'Studio 协作域',
    tone: 'violet',
    match: (s) => s.id.startsWith('studio-'),
  },
  {
    id: 'dom-governance',
    title: '项目治理域',
    tone: 'teal',
    match: (s) =>
      s.id.startsWith('theorem-') || s.id.startsWith('config-') || s.id.startsWith('scope-'),
  },
  {
    id: 'dom-quality',
    title: '质量与运维域',
    tone: 'blue',
    match: (s) =>
      s.id.startsWith('review-') || s.id.startsWith('eval-') || s.id.startsWith('monorepo-'),
  },
];

const FALLBACK_TONES: GroupTone[] = ['blue', 'teal', 'violet', 'amber'];

/**
 * Partition specs into mutually exclusive domain groups (Axiom 5).
 * Recognizes known llman-sdd domains and automatically groups arbitrary repos by prefix/kind.
 */
export function buildExclusiveDomainGroups(
  specs: SpecIndexItem[],
  ungroupedDomains: Set<string>,
): {
  groups: VisualDomainGroup[];
  ungroupedIds: string[];
} {
  const assigned = new Set<string>();
  const groups: VisualDomainGroup[] = [];

  for (const rule of KNOWN_DOMAIN_RULES) {
    const members = specs.filter((s) => !assigned.has(s.id) && rule.match(s)).map((s) => s.id);
    if (members.length >= 2) {
      for (const id of members) assigned.add(id);
      if (!ungroupedDomains.has(rule.id)) {
        groups.push({ id: rule.id, title: rule.title, tone: rule.tone, memberIds: members });
      }
    }
  }

  const remaining = specs.filter((s) => !assigned.has(s.id));
  const byPrefix = new Map<string, string[]>();
  for (const s of remaining) {
    const prefix = s.id.split('-')[0] ?? s.kind;
    const list = byPrefix.get(prefix) ?? [];
    list.push(s.id);
    byPrefix.set(prefix, list);
  }
  let toneIdx = groups.length;
  for (const [prefix, ids] of byPrefix.entries()) {
    if (ids.length >= 2) {
      const gid = `dom-${prefix}`;
      for (const id of ids) assigned.add(id);
      if (!ungroupedDomains.has(gid)) {
        groups.push({
          id: gid,
          title: `${prefix} 能力域`,
          tone: FALLBACK_TONES[toneIdx % FALLBACK_TONES.length]!,
          memberIds: ids,
        });
        toneIdx += 1;
      }
    }
  }

  const groupedMemberSet = new Set(groups.flatMap((g) => g.memberIds));
  const ungroupedIds = specs.filter((s) => !groupedMemberSet.has(s.id)).map((s) => s.id);
  return { groups, ungroupedIds };
}

export type MacroMaxCols = 'auto' | 3 | 4 | 5;
export type MacroDomainLayout = 'masonry' | 'single';

export interface MainViewLayoutOptions {
  maxCols?: MacroMaxCols;
  domainLayout?: MacroDomainLayout;
}

export interface GroupLayoutResult {
  specPositions: Record<string, { x: number; y: number }>;
  groupBoxes: Array<{
    group: VisualDomainGroup;
    x: number;
    y: number;
    width: number;
    height: number;
    collapsed: boolean;
  }>;
}

/**
 * Deterministic non-overlapping vertical band layout guaranteeing zero group-on-group overlap
 * and clean spacing across glyph / map / detail tiers.
 */
export function layoutMainViewWithGroups(
  specs: SpecIndexItem[],
  groups: VisualDomainGroup[],
  ungroupedIds: string[],
  collapsedGroups: Set<string>,
  savedPositions: Record<string, { x: number; y: number }>,
  tier: 'glyph' | 'map' | 'detail',
  cardSizes?: Record<string, { w: number; h: number }>,
  layoutOpts?: MainViewLayoutOptions,
): GroupLayoutResult {
  const cardW = tier === 'glyph' ? 148 : tier === 'detail' ? 304 : 254;
  const cardH = tier === 'glyph' ? 132 : tier === 'detail' ? 218 : 158;
  const sizeOf = (id: string): { w: number; h: number } =>
    cardSizes?.[id] ?? { w: cardW, h: cardH };
  const colGap = 32;
  const rowGap = 32;
  const maxCols =
    layoutOpts?.maxCols && layoutOpts.maxCols !== 'auto'
      ? layoutOpts.maxCols
      : tier === 'detail'
        ? 4
        : 5;
  const padX = 24;
  const padTop = 36;
  const padBottom = 22;

  const specPositions: Record<string, { x: number; y: number }> = {};
  const groupBoxes: GroupLayoutResult['groupBoxes'] = [];

  const hasAnySaved = Object.keys(savedPositions).length > 0;
  const domainLayout: MacroDomainLayout = layoutOpts?.domainLayout ?? 'masonry';
  const useTwoColMasonry = domainLayout === 'masonry' && groups.length >= 4 && !hasAnySaved;
  const effectiveMaxCols = useTwoColMasonry ? Math.min(maxCols, 4) : maxCols;

  const measureGroup = (
    group: VisualDomainGroup,
  ): { w: number; h: number; cols: number; rows: number } => {
    if (collapsedGroups.has(group.id)) {
      return { w: 280, h: 132, cols: 1, rows: 1 };
    }
    const cols = Math.min(effectiveMaxCols, Math.max(1, group.memberIds.length));
    const rows = Math.ceil(group.memberIds.length / cols);
    let maxRowW = 0;
    let totalH = padTop;
    for (let r = 0; r < rows; r += 1) {
      let rowW = 0;
      let rowMaxH = cardH;
      for (let c = 0; c < cols; c += 1) {
        const id = group.memberIds[r * cols + c];
        if (!id) break;
        const sz = sizeOf(id);
        rowW += sz.w + (c > 0 ? colGap : 0);
        rowMaxH = Math.max(rowMaxH, sz.h);
      }
      maxRowW = Math.max(maxRowW, rowW);
      totalH += rowMaxH + (r < rows - 1 ? rowGap : 0);
    }
    return { w: maxRowW + padX * 2, h: totalH + padBottom, cols, rows };
  };

  const measured = groups.map((g) => ({ group: g, dim: measureGroup(g) }));
  const leftColWidth = useTwoColMasonry
    ? Math.max(...measured.map((m) => m.dim.w), 4 * (cardW + colGap) + padX * 2)
    : 0;
  const bandColX = [48, 48 + leftColWidth + 56];
  const bandColY = [72, 72];

  for (const { group, dim } of measured) {
    const lane = useTwoColMasonry ? (bandColY[0]! <= bandColY[1]! ? 0 : 1) : 0;
    const originX = bandColX[lane]!;
    const originY = bandColY[lane]!;
    const collapsed = collapsedGroups.has(group.id);
    if (collapsed) {
      groupBoxes.push({
        group,
        x: originX,
        y: originY,
        width: 280,
        height: 132,
        collapsed: true,
      });
      bandColY[lane] = originY + 168;
      continue;
    }

    const { cols, rows } = dim;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    let curRowY = originY + padTop;
    for (let r = 0; r < rows; r += 1) {
      let curColX = originX + padX;
      let rowMaxH = cardH;
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        const id = group.memberIds[idx];
        if (!id) break;
        const sz = sizeOf(id);
        const defaultPos = { x: curColX, y: curRowY };
        const pos = savedPositions[id] ?? defaultPos;
        specPositions[id] = pos;
        minX = Math.min(minX, pos.x);
        minY = Math.min(minY, pos.y);
        maxX = Math.max(maxX, pos.x + sz.w);
        maxY = Math.max(maxY, pos.y + sz.h);
        curColX += sz.w + colGap;
        rowMaxH = Math.max(rowMaxH, sz.h);
      }
      curRowY += rowMaxH + rowGap;
    }

    const boxX = Number.isFinite(minX) ? minX - padX : originX;
    const boxY = Number.isFinite(minY) ? minY - padTop : originY;
    const boxW = Number.isFinite(maxX) ? maxX - boxX + padX : cols * (cardW + colGap) + padX * 2;
    const boxH = Number.isFinite(maxY)
      ? maxY - boxY + padBottom
      : padTop + rows * (cardH + rowGap) + padBottom;

    groupBoxes.push({
      group,
      x: boxX,
      y: boxY,
      width: boxW,
      height: boxH,
      collapsed: false,
    });
    bandColY[lane] = Math.max(curRowY - rowGap + padBottom, boxY + boxH) + 46;
  }
  const cursorY = useTwoColMasonry ? Math.max(bandColY[0]!, bandColY[1]!) : bandColY[0]!;

  const specSet = new Set(specs.map((s) => s.id));
  const validUngrouped = ungroupedIds.filter((id) => specSet.has(id));
  const ungroupedRows = Math.ceil(validUngrouped.length / maxCols);
  let ungroupedY = cursorY;
  for (let r = 0; r < ungroupedRows; r += 1) {
    let curColX = 48 + padX;
    let rowMaxH = cardH;
    for (let c = 0; c < maxCols; c += 1) {
      const idx = r * maxCols + c;
      const id = validUngrouped[idx];
      if (!id) break;
      const sz = sizeOf(id);
      specPositions[id] = savedPositions[id] ?? { x: curColX, y: ungroupedY };
      curColX += sz.w + colGap;
      rowMaxH = Math.max(rowMaxH, sz.h);
    }
    ungroupedY += rowMaxH + rowGap;
  }

  enforceExclusiveGroupSpaces(specPositions, groupBoxes, cardW, cardH, 20, cardSizes);

  return { specPositions, groupBoxes };
}

/**
 * Merge workspace manual groups with auto-detected exclusive domain groups (manual groups win first).
 */
export function buildExclusiveDomainGroupsWithManual(
  specs: SpecIndexItem[],
  manualGroups: readonly StudioManualGroup[],
  ungroupedDomains: Set<string>,
): {
  groups: VisualDomainGroup[];
  ungroupedIds: string[];
} {
  const specIds = new Set(specs.map((s) => s.id));
  const assigned = new Set<string>();
  const custom: VisualDomainGroup[] = [];

  manualGroups.forEach((mg, idx) => {
    const members = mg.capabilities.filter((id) => specIds.has(id) && !assigned.has(id));
    if (members.length === 0) return;
    for (const id of members) assigned.add(id);
    const tone: GroupTone =
      mg.tone === 'blue' || mg.tone === 'teal' || mg.tone === 'violet' || mg.tone === 'amber'
        ? mg.tone
        : FALLBACK_TONES[idx % FALLBACK_TONES.length]!;
    if (!ungroupedDomains.has(mg.id)) {
      custom.push({ id: mg.id, title: mg.title, tone, memberIds: members });
    }
  });

  const remainingSpecs = specs.filter((s) => !assigned.has(s.id));
  const auto = buildExclusiveDomainGroups(remainingSpecs, ungroupedDomains);
  return {
    groups: [...custom, ...auto.groups],
    ungroupedIds: auto.ungroupedIds,
  };
}

/**
 * Exclusive Space Guard (studio-web r155):
 * Ensures no domain group bounding box ever overlaps or mistakenly encloses any non-member spec card.
 * Displaces offending non-member cards cleanly below all conflicting group frames.
 */
export function enforceExclusiveGroupSpaces(
  specPositions: Record<string, { x: number; y: number }>,
  groupBoxes: GroupLayoutResult['groupBoxes'],
  cardW: number,
  cardH: number,
  margin = 20,
  cardSizes?: Record<string, { w: number; h: number }>,
): void {
  const expandedBoxes = groupBoxes.filter((gb) => !gb.collapsed);
  if (expandedBoxes.length === 0) return;

  const overlapsBox = (
    pos: { x: number; y: number },
    size: { w: number; h: number },
    gb: GroupLayoutResult['groupBoxes'][number],
  ): boolean =>
    pos.x < gb.x + gb.width + margin &&
    pos.x + size.w > gb.x - margin &&
    pos.y < gb.y + gb.height + margin &&
    pos.y + size.h > gb.y - margin;

  for (const [specId, pos] of Object.entries(specPositions)) {
    const size = cardSizes?.[specId] ?? { w: cardW, h: cardH };
    let cur = { ...pos };
    for (let pass = 0; pass < 6; pass += 1) {
      const hit = expandedBoxes.find(
        (gb) => !gb.group.memberIds.includes(specId) && overlapsBox(cur, size, gb),
      );
      if (!hit) break;
      cur = { x: cur.x, y: Math.round(hit.y + hit.height + margin + 12) };
    }
    specPositions[specId] = cur;
  }
}

/**
 * Compute 1-hop external capability ids connected to a custom Forest Tab's included subset.
 */
export function computeOneHopExternalCaps(
  includedIds: readonly string[],
  macroEdges: readonly SpecIndexEdge[],
): string[] {
  const base = new Set(includedIds);
  const ext = new Set<string>();
  for (const e of macroEdges) {
    if (base.has(e.from) && !base.has(e.to)) ext.add(e.to);
    if (base.has(e.to) && !base.has(e.from)) ext.add(e.from);
  }
  return Array.from(ext);
}

/**
 * Compute direct 1-hop adjacency set around a focal capability for large-graph Focus Adjacency mode.
 */
export function computeFocusAdjacencySet(
  focalCapId: string,
  macroEdges: readonly SpecIndexEdge[],
): Set<string> {
  const set = new Set<string>([focalCapId]);
  for (const e of macroEdges) {
    if (e.from === focalCapId) set.add(e.to);
    if (e.to === focalCapId) set.add(e.from);
  }
  return set;
}

/**
 * Extract cross-spec contract evidence list for an upstream/downstream Boundary Portal pill.
 */
export function extractPortalEvidence(
  currentCapId: string,
  direction: 'upstream' | 'downstream',
  portalCapId: string,
  macroEdges: readonly SpecIndexEdge[],
): ForestEdgeEvidence[] {
  const matched = macroEdges.filter((e) =>
    direction === 'upstream'
      ? e.from === portalCapId && e.to === currentCapId
      : e.from === currentCapId && e.to === portalCapId,
  );
  const out: ForestEdgeEvidence[] = [];
  for (const edge of matched) {
    if (edge.evidence && edge.evidence.length > 0) {
      out.push(...edge.evidence);
    } else {
      out.push({ summary: `${edge.from} -> ${edge.to} (${edge.label})` });
    }
  }
  return out;
}
