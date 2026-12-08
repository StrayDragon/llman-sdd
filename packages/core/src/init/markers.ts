/**
 * Managed `<!-- LLMANSPEC:START/END -->` marker-block helpers (init-templates r93).
 * Pure string transforms — zero I/O, zero `node:*` imports.
 */

const MARKER_START = '<!-- LLMANSPEC:START -->';
const MARKER_END = '<!-- LLMANSPEC:END -->';

function separatorAfterEndMarker(suffix: string): string {
  const br = /^\r?\n/u.exec(suffix);
  if (br === null) return suffix === '' ? '\n' : `\n\n${suffix}`;
  const rest = suffix.slice(br[0].length);
  if (rest === '' || /^\r?\n/u.test(rest)) return suffix;
  return `${br[0]}${suffix}`;
}

/**
 * Marker-block update: replace block body if present, else prepend the block.
 * Formatter-friendly (0.0.78 parity): exactly one blank line after START and
 * after END; on the END boundary an existing blank line is preserved verbatim
 * and a missing one is inserted, so repeated updates never accumulate blanks.
 */
export function updateFileWithMarkers(content: string, body: string): string {
  if (content === '') {
    return `${MARKER_START}\n\n${body}\n${MARKER_END}\n`;
  }
  const start = content.indexOf(MARKER_START);
  const end = content.indexOf(MARKER_END);
  if (start !== -1 && end !== -1) {
    if (end < start)
      throw new Error('Invalid marker state: end marker appears before start marker.');
    const suffix = content.slice(end + MARKER_END.length);
    return `${content.slice(0, start)}${MARKER_START}\n\n${body}\n${MARKER_END}${separatorAfterEndMarker(suffix)}`;
  }
  return `${MARKER_START}\n\n${body}\n${MARKER_END}\n\n${content}`;
}

/** Drop a root AGENTS.md managed block. `null` means the file should be removed. */
export function stripManagedBlock(content: string): string | null {
  const start = content.indexOf(MARKER_START);
  const end = content.indexOf(MARKER_END);
  if (start === -1 && end === -1) return content;
  if (start === -1 || end === -1 || end < start) {
    if (start !== -1 && end !== -1 && end < start) {
      throw new Error('Invalid marker state: end marker appears before start marker.');
    }
    return content;
  }
  const before = content.slice(0, start);
  let after = content.slice(end + MARKER_END.length);
  if (before === '') after = after.replace(/^(?:\r?\n)+/u, '');
  else after = after.replace(/^(?:\r?\n)/u, '');
  const rest = before + after;
  if (rest.trim() === '') return null;
  return rest.endsWith('\n') ? rest : `${rest}\n`;
}
