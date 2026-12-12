export type PanelFindState = 'active' | 'match' | 'dimmed' | 'none';

export interface PanelFindHighlightInput {
  open: boolean;
  query: string;
  matchIds: ReadonlySet<string> | readonly string[];
  activeId: string | null;
  hasAnyCanvasMatch?: boolean;
}

export interface TextHighlightSegment {
  text: string;
  matched: boolean;
}

export function resolvePanelFindState(id: string, input: PanelFindHighlightInput): PanelFindState {
  if (!input.open || !input.query.trim()) return 'none';
  const { matchIds } = input;
  const count = 'size' in matchIds ? matchIds.size : matchIds.length;
  const hasMatches = input.hasAnyCanvasMatch ?? count > 0;
  if (!hasMatches) return 'none';
  if (input.activeId === id) return 'active';
  if ('has' in matchIds ? matchIds.has(id) : matchIds.includes(id)) return 'match';
  return 'dimmed';
}

export function splitHighlightSegments(text: string, query: string): TextHighlightSegment[] {
  const needle = query.trim();
  if (!text || !needle) return [{ text, matched: false }];
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const segments: TextHighlightSegment[] = [];
  let cursor = 0;
  let found = lowerText.indexOf(lowerNeedle, cursor);
  if (found === -1) return [{ text, matched: false }];
  while (found !== -1) {
    if (found > cursor) {
      segments.push({ text: text.slice(cursor, found), matched: false });
    }
    const end = found + needle.length;
    segments.push({ text: text.slice(found, end), matched: true });
    cursor = end;
    found = lowerText.indexOf(lowerNeedle, cursor);
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }
  return segments;
}
