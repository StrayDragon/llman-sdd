import { parse } from 'smol-toml';

export const UNCOMMENT_CONFIG_CANDIDATES = [
  '.uncomment.toml',
  '.uncommentrc.toml',
  'uncomment.toml',
] as const;

export const LLMAN_UNCOMMENT_PRESERVE_PATTERNS = ['@llmanspec:', 'LLMANSPEC:'] as const;

export const LLMAN_UNCOMMENT_EXCLUDES = [
  'llmanspec/**',
  '.llman-sdd/**',
  '.agents/skills/llman-sdd-*/**',
] as const;

export interface UncommentPatchResult {
  changed: boolean;
  content: string;
  addedPreserve: string[];
  addedExclude: string[];
  warning?: string;
}

type TomlTable = Record<string, unknown>;
type MultilineState = null | '"""' | "'''";

interface TableHeader {
  line: number;
  keys: string[];
  arrayTable: boolean;
}

interface TableScan {
  boundaries: number[];
  headers: TableHeader[];
}

interface ArrayBounds {
  openLine: number;
  openCol: number;
  closeLine: number;
  closeCol: number;
}

interface OffsetSpan {
  start: number;
  end: number;
}

function isTable(value: unknown): value is TomlTable {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    items.push(item);
  }
  return items;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
}

function escapeTomlString(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function leadingWhitespace(line: string): string {
  return /^[ \t]*/u.exec(line)?.[0] ?? '';
}

function dominantEol(content: string): '\r\n' | '\n' {
  let crlf = 0;
  let lf = 0;
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] !== '\n') continue;
    if (index > 0 && content[index - 1] === '\r') crlf += 1;
    else lf += 1;
  }
  return crlf > lf ? '\r\n' : '\n';
}

/** Highest-priority existing config among `.uncomment.toml` > `.uncommentrc.toml` > `uncomment.toml`. */
export function findUncommentConfig(exists: (path: string) => boolean): string | null {
  for (const candidate of UNCOMMENT_CONFIG_CANDIDATES) {
    if (exists(candidate)) return candidate;
  }
  return null;
}

/**
 * Match a TOML 1.0 multi-line closing delimiter (`"""` or `'''`), consuming up
 * to two extra trailing quotes that belong to the string content (e.g. `"""foo""""`).
 */
function consumeMultilineClose(text: string, index: number, quote: '"' | "'"): number {
  const delim = quote.repeat(3);
  if (!text.startsWith(delim, index)) return 0;
  let extra = 0;
  while (extra < 2 && text[index + 3 + extra] === quote) extra += 1;
  return 3 + extra;
}

/**
 * Advance the TOML string state across one line. Only multi-line strings
 * (`"""..."""` and `'''...'''`) survive a line break; basic and literal strings
 * always close on their own line.
 */
function advanceLineState(line: string, start: MultilineState): MultilineState {
  let state = start;
  let index = 0;
  while (index < line.length) {
    if (state === '"""') {
      if (line[index] === '\\') {
        index += 2;
        continue;
      }
      const closeLen = consumeMultilineClose(line, index, '"');
      if (closeLen > 0) {
        state = null;
        index += closeLen;
        continue;
      }
      index += 1;
      continue;
    }
    if (state === "'''") {
      const closeLen = consumeMultilineClose(line, index, "'");
      if (closeLen > 0) {
        state = null;
        index += closeLen;
        continue;
      }
      index += 1;
      continue;
    }
    const char = line[index];
    if (char === '#') break;
    if (char === '"') {
      if (line.startsWith('"""', index)) {
        state = '"""';
        index += 3;
        continue;
      }
      index += 1;
      while (index < line.length) {
        if (line[index] === '\\') {
          index += 2;
          continue;
        }
        if (line[index] === '"') {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    if (char === "'") {
      if (line.startsWith("'''", index)) {
        state = "'''";
        index += 3;
        continue;
      }
      index += 1;
      while (index < line.length) {
        if (line[index] === "'") {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    index += 1;
  }
  return state;
}

/** Multi-line string state at the start of each line. */
function scanLineStates(lines: readonly string[]): MultilineState[] {
  const states: MultilineState[] = [];
  let state: MultilineState = null;
  for (const line of lines) {
    states.push(state);
    state = advanceLineState(line, state);
  }
  return states;
}

/** Parse `[a.b]`, `[[a]]`, `["global"]`, `[patterns."foo[bar]"]` into its key path. */
function parseTableHeader(line: string): { keys: string[]; arrayTable: boolean } | null {
  let index = 0;
  while (index < line.length && (line[index] === ' ' || line[index] === '\t')) index += 1;
  if (line[index] !== '[') return null;
  const arrayTable = line[index + 1] === '[';
  index += arrayTable ? 2 : 1;
  const keys: string[] = [];
  for (;;) {
    while (index < line.length && (line[index] === ' ' || line[index] === '\t')) index += 1;
    if (index >= line.length) return null;
    const char = line[index];
    if (char === '"') {
      index += 1;
      let key = '';
      while (index < line.length) {
        const inner = line[index];
        if (inner === '\\') {
          const escape = line[index + 1];
          if (escape === undefined) return null;
          key += escape === 'n' ? '\n' : escape === 't' ? '\t' : escape;
          index += 2;
          continue;
        }
        if (inner === '"') {
          index += 1;
          break;
        }
        key += inner;
        index += 1;
      }
      keys.push(key);
    } else if (char === "'") {
      index += 1;
      let key = '';
      while (index < line.length) {
        if (line[index] === "'") {
          index += 1;
          break;
        }
        key += line[index];
        index += 1;
      }
      keys.push(key);
    } else {
      const start = index;
      while (index < line.length && /[A-Za-z0-9_-]/u.test(line[index] ?? '')) index += 1;
      if (index === start) return null;
      keys.push(line.slice(start, index));
    }
    while (index < line.length && (line[index] === ' ' || line[index] === '\t')) index += 1;
    if (index >= line.length) return null;
    if (line[index] === '.') {
      index += 1;
      continue;
    }
    if (line[index] !== ']') return null;
    index += 1;
    if (arrayTable) {
      if (line[index] !== ']') return null;
      index += 1;
    }
    break;
  }
  while (index < line.length && (line[index] === ' ' || line[index] === '\t')) index += 1;
  if (index >= line.length) return { keys, arrayTable };
  return line[index] === '#' ? { keys, arrayTable } : null;
}

/**
 * Track bracket nesting across one line outside strings and comments so
 * multi-line nested arrays (e.g. `matrix = [\n  [1, 2],\n]`) are never mistaken
 * for top-level table headers.
 */
function advanceBracketDepth(line: string, startState: MultilineState, startDepth: number): number {
  let state = startState;
  let depth = startDepth;
  let index = 0;
  while (index < line.length) {
    if (state === '"""') {
      if (line[index] === '\\') {
        index += 2;
        continue;
      }
      const closeLen = consumeMultilineClose(line, index, '"');
      if (closeLen > 0) {
        state = null;
        index += closeLen;
        continue;
      }
      index += 1;
      continue;
    }
    if (state === "'''") {
      const closeLen = consumeMultilineClose(line, index, "'");
      if (closeLen > 0) {
        state = null;
        index += closeLen;
        continue;
      }
      index += 1;
      continue;
    }
    const char = line[index];
    if (char === '#') break;
    if (char === '"') {
      if (line.startsWith('"""', index)) {
        state = '"""';
        index += 3;
        continue;
      }
      index += 1;
      while (index < line.length) {
        if (line[index] === '\\') {
          index += 2;
          continue;
        }
        if (line[index] === '"') {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    if (char === "'") {
      if (line.startsWith("'''", index)) {
        state = "'''";
        index += 3;
        continue;
      }
      index += 1;
      while (index < line.length) {
        if (line[index] === "'") {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    if (char === '[' || char === '{') depth += 1;
    else if (char === ']' || char === '}') depth = Math.max(0, depth - 1);
    index += 1;
  }
  return depth;
}

/**
 * Top-level table boundaries and parsed headers. Lines inside multi-line
 * strings or nested arrays/inline-tables are skipped so `[1, 2]` on its own
 * line cannot truncate the enclosing table.
 */
function scanTableStructure(
  lines: readonly string[],
  states: readonly MultilineState[],
): TableScan {
  const boundaries: number[] = [];
  const headers: TableHeader[] = [];
  let depth = 0;
  for (let line = 0; line < lines.length; line += 1) {
    const startState = states[line] ?? null;
    const text = lines[line] ?? '';
    if (startState === null && depth === 0) {
      const first = text.trimStart()[0];
      if (first === '[') {
        boundaries.push(line);
        const parsed = parseTableHeader(text);
        if (parsed !== null) headers.push({ line, ...parsed });
        continue;
      }
    }
    depth = advanceBracketDepth(text, startState, depth);
  }
  return { boundaries, headers };
}

function locateGlobalHeader(scan: TableScan): number {
  for (const header of scan.headers) {
    if (!header.arrayTable && header.keys.length === 1 && header.keys[0] === 'global') {
      return header.line;
    }
  }
  return -1;
}

function locateBlockEnd(scan: TableScan, headerIndex: number, lineCount: number): number {
  for (const boundary of scan.boundaries) {
    if (boundary > headerIndex) return boundary;
  }
  return lineCount;
}

function locateKeyLine(
  lines: readonly string[],
  states: readonly MultilineState[],
  headerIndex: number,
  blockEnd: number,
  key: string,
): number {
  if (headerIndex === -1) return -1;
  const escaped = escapeRegExp(key);
  const pattern = new RegExp(`^[ \\t]*(?:"${escaped}"|'${escaped}'|${escaped})[ \\t]*=`, 'u');
  for (let index = headerIndex + 1; index < blockEnd; index += 1) {
    if (states[index] !== null) continue;
    if (pattern.test(lines[index] ?? '')) return index;
  }
  return -1;
}

/** Index of the assignment `=` on a key line, ignoring string contents and comments. */
function assignmentEquals(line: string): number {
  let state: 'code' | 'basic' | 'literal' = 'code';
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (state === 'basic') {
      if (char === '\\') {
        index += 1;
        continue;
      }
      if (char === '"') state = 'code';
      continue;
    }
    if (state === 'literal') {
      if (char === "'") state = 'code';
      continue;
    }
    if (char === '#') return -1;
    if (char === '"') {
      state = 'basic';
      continue;
    }
    if (char === "'") {
      state = 'literal';
      continue;
    }
    if (char === '=') return index;
  }
  return -1;
}

/** Bounds of the array value assigned on `keyLine`, tracking multi-line strings. */
function locateArray(
  lines: readonly string[],
  states: readonly MultilineState[],
  keyLine: number,
  blockEnd: number,
): ArrayBounds | null {
  const keyLineText = lines[keyLine] ?? '';
  const equals = assignmentEquals(keyLineText);
  if (equals === -1) return null;
  let openCol = -1;
  let depth = 0;
  let state: MultilineState = null;
  let line = keyLine;
  let column = equals + 1;
  while (line < blockEnd) {
    const text = lines[line] ?? '';
    while (column < text.length) {
      const char = text[column];
      if (state === '"""') {
        if (char === '\\') {
          column += 2;
          continue;
        }
        const closeLen = consumeMultilineClose(text, column, '"');
        if (closeLen > 0) {
          state = null;
          column += closeLen;
          continue;
        }
        column += 1;
        continue;
      }
      if (state === "'''") {
        const closeLen = consumeMultilineClose(text, column, "'");
        if (closeLen > 0) {
          state = null;
          column += closeLen;
          continue;
        }
        column += 1;
        continue;
      }
      if (char === '#') break;
      if (char === '"') {
        if (text.startsWith('"""', column)) {
          state = '"""';
          column += 3;
          continue;
        }
        column += 1;
        while (column < text.length) {
          if (text[column] === '\\') {
            column += 2;
            continue;
          }
          if (text[column] === '"') {
            column += 1;
            break;
          }
          column += 1;
        }
        continue;
      }
      if (char === "'") {
        if (text.startsWith("'''", column)) {
          state = "'''";
          column += 3;
          continue;
        }
        column += 1;
        while (column < text.length) {
          if (text[column] === "'") {
            column += 1;
            break;
          }
          column += 1;
        }
        continue;
      }
      if (char === '[') {
        if (openCol === -1) {
          openCol = column;
          depth = 0;
        }
        depth += 1;
        column += 1;
        continue;
      }
      if (char === ']') {
        if (openCol === -1) {
          column += 1;
          continue;
        }
        depth -= 1;
        if (depth === 0) return { openLine: keyLine, openCol, closeLine: line, closeCol: column };
        column += 1;
        continue;
      }
      column += 1;
    }
    line += 1;
    if (line >= blockEnd) break;
    state = states[line] ?? null;
    column = 0;
  }
  return null;
}

/** Array text between the brackets plus the start offset of every source line. */
function arrayContent(
  lines: readonly string[],
  bounds: ArrayBounds,
): { text: string; starts: number[] } {
  const parts: string[] = [];
  const starts: number[] = [];
  let offset = 0;
  for (let line = bounds.openLine; line <= bounds.closeLine; line += 1) {
    const text = lines[line] ?? '';
    const from = line === bounds.openLine ? bounds.openCol + 1 : 0;
    const to = line === bounds.closeLine ? bounds.closeCol : text.length;
    const piece = text.slice(from, to);
    starts.push(offset);
    parts.push(piece);
    offset += piece.length + 1;
  }
  return { text: parts.join('\n'), starts };
}

/**
 * Top-level element spans of an array body. Commas at depth zero separate
 * elements; strings, multi-line strings, comments and nested arrays are opaque.
 * A trailing comment closes the element before the comment text.
 */
function splitArrayElements(text: string): OffsetSpan[] {
  const spans: OffsetSpan[] = [];
  let state: 'code' | 'comment' | 'basic' | 'literal' | 'multiBasic' | 'multiLiteral' = 'code';
  let depth = 0;
  let elementStart = -1;
  let index = 0;
  const closeElement = (end: number): void => {
    if (elementStart === -1) return;
    let stop = end;
    while (stop > elementStart && /\s/u.test(text[stop - 1] ?? '')) stop -= 1;
    spans.push({ start: elementStart, end: stop });
    elementStart = -1;
  };
  while (index < text.length) {
    const char = text[index] ?? '';
    if (state === 'comment') {
      if (char === '\n') state = 'code';
      index += 1;
      continue;
    }
    if (state === 'multiBasic') {
      if (char === '\\') {
        index += 2;
        continue;
      }
      const closeLen = consumeMultilineClose(text, index, '"');
      if (closeLen > 0) {
        state = 'code';
        index += closeLen;
        continue;
      }
      index += 1;
      continue;
    }
    if (state === 'multiLiteral') {
      const closeLen = consumeMultilineClose(text, index, "'");
      if (closeLen > 0) {
        state = 'code';
        index += closeLen;
        continue;
      }
      index += 1;
      continue;
    }
    if (state === 'basic') {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '"') state = 'code';
      index += 1;
      continue;
    }
    if (state === 'literal') {
      if (char === "'") state = 'code';
      index += 1;
      continue;
    }
    if (/\s/u.test(char)) {
      index += 1;
      continue;
    }
    if (char === '#') {
      closeElement(index);
      state = 'comment';
      index += 1;
      continue;
    }
    if (char === ',' && depth === 0) {
      closeElement(index);
      index += 1;
      continue;
    }
    if (char === ']' || char === '}') {
      depth -= 1;
      index += 1;
      continue;
    }
    if (elementStart === -1) elementStart = index;
    if (char === '"') {
      if (text.startsWith('"""', index)) {
        state = 'multiBasic';
        index += 3;
        continue;
      }
      state = 'basic';
      index += 1;
      continue;
    }
    if (char === "'") {
      if (text.startsWith("'''", index)) {
        state = 'multiLiteral';
        index += 3;
        continue;
      }
      state = 'literal';
      index += 1;
      continue;
    }
    if (char === '[' || char === '{') {
      depth += 1;
      index += 1;
      continue;
    }
    index += 1;
  }
  closeElement(text.length);
  return spans;
}

/** Offset of the separating comma after an element (skipping blanks/comments), or -1. */
function findSeparatorAfter(text: string, from: number): number {
  let index = from;
  while (index < text.length) {
    const char = text[index];
    if (char === ' ' || char === '\t' || char === '\r' || char === '\n') {
      index += 1;
      continue;
    }
    if (char === '#') {
      while (index < text.length && text[index] !== '\n') index += 1;
      continue;
    }
    return char === ',' ? index : -1;
  }
  return -1;
}

function arrayBlock(key: string, items: readonly string[]): string[] {
  return [`${key} = [`, ...items.map((item) => `  ${escapeTomlString(item)},`), ']'];
}

function eofLineIndex(lines: readonly string[]): number {
  return lines.length > 0 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

function appendGlobalTable(
  lines: readonly string[],
  key: string,
  items: readonly string[],
): string[] {
  const eof = eofLineIndex(lines);
  const previous = lines[eof - 1] ?? '';
  const separator = eof > 0 && previous.trim() !== '' ? [''] : [];
  const block = ['[global]', ...arrayBlock(key, items)];
  return [...lines.slice(0, eof), ...separator, ...block, ...lines.slice(eof)];
}

function insertKeyBlock(
  lines: readonly string[],
  headerIndex: number,
  blockEnd: number,
  key: string,
  items: readonly string[],
): string[] {
  let insertAt = Math.min(blockEnd, eofLineIndex(lines));
  while (insertAt > headerIndex + 1 && (lines[insertAt - 1] ?? '').trim() === '') insertAt -= 1;
  return [...lines.slice(0, insertAt), ...arrayBlock(key, items), ...lines.slice(insertAt)];
}

/**
 * Insert missing entries into an existing array without reformatting it: the
 * last real element gains a comma when needed (before its trailing comment) and
 * every new element is emitted with a trailing comma.
 */
function insertArrayItems(
  lines: readonly string[],
  bounds: ArrayBounds,
  items: readonly string[],
): string[] {
  const rendered = items.map((item) => escapeTomlString(item));
  const closeLineText = lines[bounds.closeLine] ?? '';
  if (bounds.closeLine === bounds.openLine) {
    const inner = closeLineText.slice(bounds.openCol + 1, bounds.closeCol);
    const trimmed = inner.replace(/[ \t]+$/u, '');
    const inserted =
      trimmed.trim() === ''
        ? rendered.join(', ')
        : trimmed.endsWith(',')
          ? ` ${rendered.join(', ')}`
          : `, ${rendered.join(', ')}`;
    const nextLine = `${closeLineText.slice(0, bounds.openCol + 1)}${inner}${inserted}${closeLineText.slice(bounds.closeCol)}`;
    return [...lines.slice(0, bounds.closeLine), nextLine, ...lines.slice(bounds.closeLine + 1)];
  }
  const { text, starts } = arrayContent(lines, bounds);
  const spans = splitArrayElements(text);
  const positionOf = (offset: number): { line: number; col: number } => {
    let lineIndex = 0;
    while (lineIndex + 1 < starts.length && (starts[lineIndex + 1] ?? 0) <= offset) lineIndex += 1;
    const line = bounds.openLine + lineIndex;
    const base = line === bounds.openLine ? bounds.openCol + 1 : 0;
    return { line, col: offset - (starts[lineIndex] ?? 0) + base };
  };
  const nextLines = [...lines];
  let insertLine: number;
  let indent: string;
  const last = spans[spans.length - 1];
  if (last === undefined) {
    insertLine = bounds.closeLine;
    indent = `${leadingWhitespace(lines[bounds.openLine] ?? '')}  `;
  } else {
    const sepOffset = findSeparatorAfter(text, last.end);
    const position = positionOf(last.end);
    const sepPos = sepOffset === -1 ? null : positionOf(sepOffset);
    if (position.line === bounds.closeLine || sepPos?.line === bounds.closeLine) {
      const target = nextLines[bounds.closeLine] ?? '';
      const beforeClose = target.slice(0, bounds.closeCol);
      const inserted = sepOffset === -1 ? `, ${rendered.join(', ')}` : ` ${rendered.join(', ')}`;
      nextLines[bounds.closeLine] = `${beforeClose}${inserted}${target.slice(bounds.closeCol)}`;
      return nextLines;
    }
    if (sepPos === null) {
      const target = nextLines[position.line] ?? '';
      nextLines[position.line] = `${target.slice(0, position.col)},${target.slice(position.col)}`;
      insertLine = position.line + 1;
    } else {
      insertLine = sepPos.line + 1;
    }
    indent =
      position.line === bounds.openLine
        ? `${leadingWhitespace(lines[bounds.openLine] ?? '')}  `
        : leadingWhitespace(nextLines[position.line] ?? '');
  }
  const added = rendered.map((item) => `${indent}${item},`);
  return [...nextLines.slice(0, insertLine), ...added, ...nextLines.slice(insertLine)];
}

function ensureGlobalTableEntry(
  lines: readonly string[],
  key: string,
  items: readonly string[],
): string[] {
  const states = scanLineStates(lines);
  const scan = scanTableStructure(lines, states);
  const headerIndex = locateGlobalHeader(scan);
  if (headerIndex === -1) return appendGlobalTable(lines, key, items);
  const blockEnd = locateBlockEnd(scan, headerIndex, lines.length);
  const keyLine = locateKeyLine(lines, states, headerIndex, blockEnd, key);
  if (keyLine === -1) return insertKeyBlock(lines, headerIndex, blockEnd, key, items);
  const bounds = locateArray(lines, states, keyLine, blockEnd);
  if (bounds === null) return insertKeyBlock(lines, headerIndex, blockEnd, key, items);
  return insertArrayItems(lines, bounds, items);
}

function verifyPatched(content: string): void {
  const parsed = parse(content) as TomlTable;
  const globalTable = parsed['global'];
  if (!isTable(globalTable)) throw new Error('uncomment config patch lost the [global] table');
  const preserve = asStringArray(globalTable['preserve_patterns']) ?? [];
  const exclude = asStringArray(globalTable['exclude']) ?? [];
  for (const item of LLMAN_UNCOMMENT_PRESERVE_PATTERNS) {
    if (!preserve.includes(item))
      throw new Error(`uncomment config patch lost preserve entry ${item}`);
  }
  for (const item of LLMAN_UNCOMMENT_EXCLUDES) {
    if (!exclude.includes(item))
      throw new Error(`uncomment config patch lost exclude entry ${item}`);
  }
}

/**
 * Idempotent, format-preserving patch of an existing uncomment config: ensure the
 * llman-sdd preserve patterns and exclude globs without rewriting the user's
 * schema directive, comments, other tables or array layout. Returns the raw
 * content untouched (with a warning) whenever the file cannot be patched safely.
 */
export function patchUncommentConfig(rawContent: string): UncommentPatchResult {
  const unchanged = (warning?: string): UncommentPatchResult => ({
    changed: false,
    content: rawContent,
    addedPreserve: [],
    addedExclude: [],
    ...(warning === undefined ? {} : { warning }),
  });
  let parsed: TomlTable;
  try {
    parsed = parse(rawContent) as TomlTable;
  } catch (error) {
    return unchanged(`existing config is not valid TOML (${errorMessage(error)})`);
  }
  const globalValue = parsed['global'];
  if (globalValue !== undefined && !isTable(globalValue)) {
    return unchanged("existing 'global' is not a table");
  }
  const globalTable = isTable(globalValue) ? globalValue : {};
  const preserveValue = globalTable['preserve_patterns'];
  const preserveList = preserveValue === undefined ? [] : asStringArray(preserveValue);
  if (preserveList === null) {
    return unchanged("existing 'global.preserve_patterns' is not an array of strings");
  }
  const excludeValue = globalTable['exclude'];
  const excludeList = excludeValue === undefined ? [] : asStringArray(excludeValue);
  if (excludeList === null) {
    return unchanged("existing 'global.exclude' is not an array of strings");
  }
  const missingPreserve = LLMAN_UNCOMMENT_PRESERVE_PATTERNS.filter(
    (item) => !preserveList.includes(item),
  );
  const missingExclude = LLMAN_UNCOMMENT_EXCLUDES.filter((item) => !excludeList.includes(item));
  if (missingPreserve.length === 0 && missingExclude.length === 0) return unchanged();
  const eol = dominantEol(rawContent);
  const lines = rawContent.split(/\r?\n/u);
  const states = scanLineStates(lines);
  const scan = scanTableStructure(lines, states);
  const headerIndex = locateGlobalHeader(scan);
  if (globalValue !== undefined && headerIndex === -1) {
    return unchanged("'global' is defined without a [global] table header");
  }
  const blockEnd =
    headerIndex === -1 ? lines.length : locateBlockEnd(scan, headerIndex, lines.length);
  for (const [key, present] of [
    ['preserve_patterns', preserveValue !== undefined],
    ['exclude', excludeValue !== undefined],
  ] as const) {
    if (present && locateKeyLine(lines, states, headerIndex, blockEnd, key) === -1) {
      return unchanged(`cannot locate the existing '${key}' key in the [global] table`);
    }
  }
  let nextLines = [...lines];
  if (missingPreserve.length > 0)
    nextLines = ensureGlobalTableEntry(nextLines, 'preserve_patterns', missingPreserve);
  if (missingExclude.length > 0)
    nextLines = ensureGlobalTableEntry(nextLines, 'exclude', missingExclude);
  const nextContent = nextLines.join(eol);
  try {
    verifyPatched(nextContent);
  } catch (error) {
    return unchanged(`patched config failed verification (${errorMessage(error)})`);
  }
  return {
    changed: true,
    content: nextContent,
    addedPreserve: missingPreserve,
    addedExclude: missingExclude,
  };
}
