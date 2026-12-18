/**
 * Cross-language `@llmanspec:req:` comment anchor scanner, workspace validator,
 * idempotent injector, and scenario-rename sync engine (spec-validation r224,
 * spec-authoring r225, studio-drift r149).
 *
 * Pure — zero I/O, zero `node:*`, zero wall-clock calls (core-zero-io).
 */
import { specIdOf, type CapabilityDoc } from './ir.ts';
import { parseReqRef } from './reqRef.ts';
import { buildReqRegistry } from './reqRegistry.ts';

export interface AnchorSpecEntry {
  fileName: string;
  specId?: string;
  doc: CapabilityDoc;
}

export interface LlmanspecAnchorMatch {
  file: string;
  line: number;
  /** `req` pins a rule; `scenario` pins a graph, plain scenario or decision table. */
  kind: 'req' | 'scenario';
  target: string;
  rawLine: string;
}

export interface MalformedAnchorMatch {
  file: string;
  line: number;
  rawToken: string;
  rawLine: string;
}

export interface ScanAnchorsDetailedResult {
  anchors: LlmanspecAnchorMatch[];
  malformed: MalformedAnchorMatch[];
}

export type AnchorDiagnosticReason = 'malformed' | 'missing_req' | 'missing_scene';

export interface AnchorDiagnostic {
  file: string;
  line: number;
  req: string | null;
  scene: string | null;
  reason: AnchorDiagnosticReason;
  level: 'WARNING' | 'ERROR';
  message: string;
  rawLine: string;
}

export interface AnchorValidationResult {
  ok: boolean;
  strict: boolean;
  scannedFiles: number;
  totalAnchors: number;
  issues: AnchorDiagnostic[];
}

export interface WorkspaceTextFile {
  file: string;
  content: string;
}

export interface AnchorRenamePair {
  reqId: string;
  oldScene: string;
  newScene: string;
  source: 'auto' | 'map';
}

export interface AnchorSyncAmbiguous {
  reqId: string;
  removed: string[];
  added: string[];
}

export interface AnchorSyncRemoved {
  reqId: string;
  removed: string[];
}

export interface AnchorSyncMapInput {
  reqId?: string;
  oldScene: string;
  newScene: string;
}

export interface DetectScenarioRenamesResult {
  pairs: AnchorRenamePair[];
  ambiguous: AnchorSyncAmbiguous[];
  removedOnly: AnchorSyncRemoved[];
}

export interface AnchorRewriteChange {
  line: number;
  reqId: string;
  oldScene: string;
  newScene: string;
  before: string;
  after: string;
}

export interface AnchorFileRewrite {
  file: string;
  nextContent: string;
  changes: AnchorRewriteChange[];
}

const ANCHOR_PREFIX = '@llmanspec:req:';

/** Comment syntax profile for one source language. */
interface CommentProfile {
  readonly line: readonly string[];
  readonly block: readonly (readonly [string, string])[];
  readonly docQuotes: readonly string[];
  readonly quoteChars: readonly string[];
}

const C_STYLE: CommentProfile = {
  line: ['//'],
  block: [['/*', '*/']],
  docQuotes: [],
  quoteChars: ['"', "'", '`'],
};

const HASH_STYLE: CommentProfile = {
  line: ['#'],
  block: [],
  docQuotes: [],
  quoteChars: ['"', "'"],
};

const DASH_STYLE: CommentProfile = {
  line: ['--'],
  block: [],
  docQuotes: [],
  quoteChars: ['"', "'"],
};

const PY_STYLE: CommentProfile = {
  line: ['#'],
  block: [],
  docQuotes: ['"""', "'''"],
  quoteChars: ['"', "'"],
};

const HTML_STYLE: CommentProfile = {
  line: [],
  block: [['<!--', '-->']],
  docQuotes: [],
  quoteChars: [],
};

const CSS_STYLE: CommentProfile = {
  line: [],
  block: [['/*', '*/']],
  docQuotes: [],
  quoteChars: ['"', "'"],
};

const ZIG_STYLE: CommentProfile = {
  line: ['//'],
  block: [],
  docQuotes: [],
  quoteChars: ['"'],
};

const C_STYLE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'mts',
  'cts',
  'rs',
  'go',
  'java',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'hpp',
  'cs',
  'kt',
  'kts',
  'swift',
  'scala',
  'dart',
  'php',
  'm',
  'mm',
  'jsonc',
  'zig',
]);

const HASH_STYLE_EXTENSIONS = new Set([
  'py',
  'pyi',
  'sh',
  'bash',
  'zsh',
  'rb',
  'yaml',
  'yml',
  'toml',
  'ini',
  'conf',
  'mk',
  'graphql',
  'gql',
]);

const DASH_STYLE_EXTENSIONS = new Set(['sql', 'lua', 'hs']);

const HTML_STYLE_EXTENSIONS = new Set([
  'html',
  'htm',
  'xml',
  'svg',
  'vue',
  'svelte',
  'astro',
  'md',
  'markdown',
  'mdx',
]);

const CSS_STYLE_EXTENSIONS = new Set(['css', 'scss', 'sass', 'less']);

function extensionOf(filePath: string): string {
  const slash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const base = filePath.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot + 1).toLowerCase();
}

function basenameOf(filePath: string): string {
  const slash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return filePath.slice(slash + 1);
}

function isMarkdownFile(filePath: string): boolean {
  const ext = extensionOf(filePath);
  return ext === 'md' || ext === 'markdown' || ext === 'mdx';
}

function isFrontmatterFile(filePath: string): boolean {
  const ext = extensionOf(filePath);
  return ext === 'md' || ext === 'markdown' || ext === 'mdx' || ext === 'astro';
}

function isAstroFile(filePath: string): boolean {
  return extensionOf(filePath) === 'astro';
}

function hasHtmlScript(filePath: string): boolean {
  const ext = extensionOf(filePath);
  return ext === 'html' || ext === 'htm' || ext === 'vue' || ext === 'svelte' || ext === 'astro';
}

const HASH_BASENAMES = new Set([
  'Makefile',
  'makefile',
  'GNUmakefile',
  'Dockerfile',
  'Containerfile',
  'Rakefile',
  'Gemfile',
  'Vagrantfile',
  'Brewfile',
  'Podfile',
]);

/** Pick the comment profile for a file; `null` means the format has no comment syntax. */
function profileFor(filePath: string): CommentProfile | null {
  if (HASH_BASENAMES.has(basenameOf(filePath))) return HASH_STYLE;
  const ext = extensionOf(filePath);
  if (ext === 'py' || ext === 'pyi') return PY_STYLE;
  if (ext === 'zig') return ZIG_STYLE;
  if (C_STYLE_EXTENSIONS.has(ext)) return C_STYLE;
  if (HASH_STYLE_EXTENSIONS.has(ext)) return HASH_STYLE;
  if (DASH_STYLE_EXTENSIONS.has(ext)) return DASH_STYLE;
  if (HTML_STYLE_EXTENSIONS.has(ext)) return HTML_STYLE;
  if (CSS_STYLE_EXTENSIONS.has(ext)) return CSS_STYLE;
  return null;
}

/** Fall back to the shebang when the file has no extension or unknown extension. */
function profileFromShebang(content: string): CommentProfile | null {
  const first = content.split(/\r?\n/u, 1)[0] ?? '';
  if (!first.startsWith('#!')) return null;
  if (/\b(?:python|pypy)/u.test(first)) return PY_STYLE;
  if (/\b(?:node|deno|bun)/u.test(first)) return C_STYLE;
  if (/\b(?:bash|sh|zsh|ksh|dash|ruby|perl)/u.test(first)) return HASH_STYLE;
  return null;
}

/**
 * Read one anchor target token after `@llmanspec:req:`. A quoted scenario name
 * may contain spaces; a bare token stops at whitespace or comment terminators
 * (`*\/`, `-->`, `"""`, `'''`) and must not swallow trailing punctuation (`;`, `,`, `)`, `]`, `*`).
 */
function readAnchorToken(rest: string): string {
  let out = '';
  let i = 0;
  while (i < rest.length) {
    const ch = rest[i]!;
    if (ch === '"' && out.endsWith('#')) {
      const close = rest.indexOf('"', i + 1);
      if (close === -1) {
        out += rest.slice(i);
        break;
      }
      out += rest.slice(i, close + 1);
      i = close + 1;
      const after = rest.slice(i);
      if (after === '' || /^(?:\s|\*\/|-->|"""|'''|[,;)\]])/u.test(after)) break;
      continue;
    }
    if (/\s/u.test(ch)) break;
    if (
      rest.startsWith('*/', i) ||
      rest.startsWith('-->', i) ||
      rest.startsWith('"""', i) ||
      rest.startsWith("'''", i)
    ) {
      break;
    }
    out += ch;
    i += 1;
  }
  if (!out.includes('"')) out = out.replace(/[*;,)\]]+$/u, '');
  return out;
}

interface ScanState {
  blockClose: string | null;
  template: boolean;
  pyString: string | null;
  heredoc: string | null;
  yamlScalarIndent: number | null;
  fence: string | null;
  inScript: boolean;
  astroFrontmatter: boolean;
}

interface CommentSegment {
  readonly text: string;
  readonly start: number;
}

type CommentStart =
  | { kind: 'line'; index: number }
  | { kind: 'block'; index: number; close: string }
  | { kind: 'unterminated'; index: number }
  | null;

function skipQuoted(line: string, start: number): number {
  const quote = line[start]!;
  let i = start + 1;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      if (line[i + 1] === quote) {
        i += 2;
        continue;
      }
      return i + 1;
    }
    i += 1;
  }
  return -1;
}

function matchDocQuote(line: string, index: number, profile: CommentProfile): string | null {
  for (const quote of profile.docQuotes) {
    if (line.startsWith(quote, index)) return quote;
  }
  return null;
}

function isPythonDocstringPosition(line: string, index: number): boolean {
  const prefix = line.slice(0, index).trimEnd();
  if (prefix === '') return true;
  return prefix.endsWith(':') && !/[{[()]/u.test(prefix);
}

function isLifetimeContext(line: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0 && /\s/u.test(line[j]!)) j -= 1;
  if (j < 0) return false;
  const ch = line[j]!;
  return ch === '&' || ch === '<';
}

const REGEX_PRECEDERS = new Set([
  '=',
  '(',
  ':',
  ',',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  ';',
  '+',
  '-',
  '*',
  '%',
  '^',
  '~',
  '<',
  '>',
  '/',
]);

const REGEX_KEYWORDS = new Set([
  'return',
  'typeof',
  'case',
  'delete',
  'void',
  'in',
  'of',
  'yield',
  'await',
  'else',
  'do',
  'throw',
  'instanceof',
  'new',
]);

const CONTROL_KEYWORDS = new Set(['if', 'while', 'for', 'with', 'switch', 'catch']);

function isRegexStart(line: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0 && /\s/u.test(line[j]!)) j -= 1;
  if (j < 0) return true;
  const ch = line[j]!;
  if (REGEX_PRECEDERS.has(ch)) return true;
  if (ch === ')') {
    let depth = 0;
    for (let k = j; k >= 0; k -= 1) {
      if (line[k] === ')') depth += 1;
      else if (line[k] === '(') {
        depth -= 1;
        if (depth === 0) {
          let m = k - 1;
          while (m >= 0 && /\s/u.test(line[m]!)) m -= 1;
          let w = m;
          while (w >= 0 && /[A-Za-z_$]/u.test(line[w]!)) w -= 1;
          return CONTROL_KEYWORDS.has(line.slice(w + 1, m + 1));
        }
      }
    }
    return false;
  }
  if (/[A-Za-z0-9_$]/u.test(ch)) {
    let k = j;
    while (k >= 0 && /[A-Za-z_$]/u.test(line[k]!)) k -= 1;
    if (REGEX_KEYWORDS.has(line.slice(k + 1, j + 1))) return true;
    const end = skipRegexLiteral(line, index);
    if (end === -1) return false;
    return /[[\\()|*+?^$.]/u.test(line.slice(index + 1, end - 1));
  }
  return false;
}

function skipRegexLiteral(line: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      i += 1;
      continue;
    }
    if (ch === ']') {
      inClass = false;
      i += 1;
      continue;
    }
    if (ch === '/' && !inClass) {
      if (line.startsWith('//', i) || line.startsWith('/*', i)) return -1;
      return i + 1;
    }
    i += 1;
  }
  return -1;
}

function findHeredoc(line: string): string | null {
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '"' || ch === "'") {
      const end = skipQuoted(line, i);
      if (end === -1) return null;
      i = end;
      continue;
    }
    if (ch === '#') return null;
    if (line.startsWith('<<', i)) {
      const match = /^<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/u.exec(line.slice(i));
      if (match !== null) return match[2]!;
    }
    i += 1;
  }
  return null;
}

function findCommentStart(line: string, from: number, profile: CommentProfile): CommentStart {
  let i = from;
  while (i < line.length) {
    const docQuote = matchDocQuote(line, i, profile);
    if (docQuote !== null) {
      if (isPythonDocstringPosition(line, i)) {
        return { kind: 'block', index: i, close: docQuote };
      }
      const end = line.indexOf(docQuote, i + docQuote.length);
      if (end === -1) return { kind: 'unterminated', index: i };
      i = end + docQuote.length;
      continue;
    }
    if (
      profile === C_STYLE &&
      line[i] === '/' &&
      !line.startsWith('//', i) &&
      !line.startsWith('/*', i) &&
      isRegexStart(line, i)
    ) {
      const end = skipRegexLiteral(line, i);
      if (end !== -1) {
        i = end;
        continue;
      }
    }
    if (profile === C_STYLE && line[i] === "'") {
      const lifetime = /^'[A-Za-z_]\w*/u.exec(line.slice(i));
      if (lifetime !== null && isLifetimeContext(line, i)) {
        i += lifetime[0].length;
        continue;
      }
    }
    if (profile.quoteChars.includes(line[i]!)) {
      const end = skipQuoted(line, i);
      if (end === -1) return { kind: 'unterminated', index: i };
      i = end;
      continue;
    }
    for (const [open, close] of profile.block) {
      if (line.startsWith(open, i)) return { kind: 'block', index: i, close };
    }
    for (const marker of profile.line) {
      if (line.startsWith(marker, i)) return { kind: 'line', index: i };
    }
    i += 1;
  }
  return null;
}

/**
 * Split one physical line into comment slices, carrying block-comment state across
 * lines. When a block closes mid-line the remainder is scanned again, so a trailing
 * `// @llmanspec:req:` on the closing line is not lost.
 */
function extractCommentSegments(
  rawLine: string,
  state: ScanState,
  profile: CommentProfile,
  start = 0,
): CommentSegment[] {
  const segments: CommentSegment[] = [];
  let pos = start;
  while (pos < rawLine.length) {
    if (state.blockClose !== null) {
      const close = state.blockClose;
      const end = rawLine.indexOf(close, pos);
      if (end === -1) {
        segments.push({ text: rawLine.slice(pos), start: pos });
        return segments;
      }
      segments.push({ text: rawLine.slice(pos, end + close.length), start: pos });
      pos = end + close.length;
      state.blockClose = null;
      continue;
    }
    const found = findCommentStart(rawLine, pos, profile);
    if (found === null) return segments;
    if (found.kind === 'line') {
      segments.push({ text: rawLine.slice(found.index), start: found.index });
      return segments;
    }
    if (found.kind === 'unterminated') {
      if (rawLine[found.index] === '`') {
        state.template = true;
      } else if (rawLine.startsWith('"""', found.index)) {
        state.pyString = '"""';
      } else if (rawLine.startsWith("'''", found.index)) {
        state.pyString = "'''";
      }
      return segments;
    }
    const end = rawLine.indexOf(found.close, found.index + 1);
    if (end === -1) {
      segments.push({ text: rawLine.slice(found.index), start: found.index });
      state.blockClose = found.close;
      return segments;
    }
    segments.push({
      text: rawLine.slice(found.index, end + found.close.length),
      start: found.index,
    });
    pos = end + found.close.length;
  }
  return segments;
}

/** Only tokens that look like an attempted `rN[#scene]` reference are anchor attempts. */
function isAnchorAttempt(target: string): boolean {
  return /^r\d/u.test(target) || /^@?req:/u.test(target);
}

function isDocumentationCodeSpan(segment: string, at: number): boolean {
  return at > 0 && segment[at - 1] === '`';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function inlineCodeRanges(line: string): Array<readonly [number, number]> {
  const ranges: Array<readonly [number, number]> = [];
  const re = /(`+)([\s\S]*?)\1/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(line)) !== null) {
    ranges.push([match.index, match.index + match[0].length] as const);
  }
  return ranges;
}

function isInsideInlineCode(line: string, at: number): boolean {
  return inlineCodeRanges(line).some(([start, end]) => at >= start && at < end);
}

function isInsideHtmlComment(line: string, at: number): boolean {
  const open = line.lastIndexOf('<!--', at);
  if (open === -1) return false;
  const close = line.indexOf('-->', open);
  return close === -1 || close > at;
}

function findUnescaped(line: string, from: number, ch: string): number {
  let i = from;
  while (i < line.length) {
    if (line[i] === '\\') {
      i += 2;
      continue;
    }
    if (line[i] === ch) return i;
    i += 1;
  }
  return -1;
}

function isShellFile(filePath: string, content: string): boolean {
  const ext = extensionOf(filePath);
  if (ext === 'sh' || ext === 'bash' || ext === 'zsh') return true;
  const first = content.split(/\r?\n/u, 1)[0] ?? '';
  return /^#!.*\b(?:bash|sh|zsh)\b/u.test(first);
}

function isYamlFile(filePath: string): boolean {
  const ext = extensionOf(filePath);
  return ext === 'yaml' || ext === 'yml';
}

function scanAnchorSegment(
  segment: CommentSegment,
  file: string,
  line: number,
  rawLine: string,
  markdown: boolean,
  anchors: LlmanspecAnchorMatch[],
  malformed: MalformedAnchorMatch[],
): void {
  let cursor = 0;
  for (;;) {
    const at = segment.text.indexOf(ANCHOR_PREFIX, cursor);
    if (at === -1) break;
    cursor = at + ANCHOR_PREFIX.length;
    if (isDocumentationCodeSpan(segment.text, at)) continue;
    if (markdown && isInsideInlineCode(rawLine, segment.start + at)) continue;
    const target = readAnchorToken(segment.text.slice(cursor));
    if (!isAnchorAttempt(target)) continue;
    const full = `${ANCHOR_PREFIX}${target}`;
    const ref = parseReqRef(full, 'anchor');
    if (ref === null || ref.reqId === '') {
      malformed.push({ file, line, rawToken: full, rawLine });
      continue;
    }
    anchors.push({
      file,
      line,
      kind: ref.scenarioName === null ? 'req' : 'scenario',
      target,
      rawLine,
    });
  }
}

/**
 * Scan cross-language comment anchors `@llmanspec:req:rN`, `@llmanspec:req:rN#<场景名>`
 * and `@llmanspec:req:rN#"带空格 场景"` across TS/JS, Rust, Python docstrings, Shell,
 * SQL, HTML/Markdown and shebang-detected scripts, returning valid anchors and
 * malformed `@llmanspec:req:` occurrences.
 */
export function scanLlmanspecAnchorsDetailed(
  filePath: string,
  content: string,
): ScanAnchorsDetailedResult {
  const anchors: LlmanspecAnchorMatch[] = [];
  const malformed: MalformedAnchorMatch[] = [];
  const profile = profileFor(filePath) ?? profileFromShebang(content);
  if (profile === null) return { anchors, malformed };
  const lines = content.split(/\r?\n/u);
  const markdown = isMarkdownFile(filePath);
  const astro = isAstroFile(filePath);
  const htmlScript = hasHtmlScript(filePath);
  const shell = isShellFile(filePath, content);
  const yaml = isYamlFile(filePath);
  const state: ScanState = {
    blockClose: null,
    template: false,
    pyString: null,
    heredoc: null,
    yamlScalarIndent: null,
    fence: null,
    inScript: false,
    astroFrontmatter: false,
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const scanSlice = (from: number, to: number, sliceProfile: CommentProfile): void => {
      const text = rawLine.slice(from, to);
      const segments = extractCommentSegments(text, state, sliceProfile, 0);
      for (const segment of segments) {
        scanAnchorSegment(
          { text: segment.text, start: from + segment.start },
          filePath,
          i + 1,
          rawLine,
          markdown,
          anchors,
          malformed,
        );
      }
    };
    if (astro) {
      if (state.astroFrontmatter) {
        if (rawLine.trim() === '---') {
          state.astroFrontmatter = false;
          continue;
        }
        scanSlice(0, rawLine.length, C_STYLE);
        continue;
      }
      if (i === 0 && rawLine.trim() === '---') {
        state.astroFrontmatter = true;
        continue;
      }
    }
    if (markdown) {
      if (state.fence !== null) {
        if (rawLine.trim().startsWith(state.fence)) state.fence = null;
        continue;
      }
      const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/u.exec(rawLine);
      if (fenceMatch !== null) {
        state.fence = fenceMatch[1]!;
        continue;
      }
    }
    if (state.heredoc !== null) {
      if (rawLine.trim() === state.heredoc) state.heredoc = null;
      continue;
    }
    if (state.yamlScalarIndent !== null) {
      if (rawLine.trim() === '') continue;
      const indent = /^\s*/u.exec(rawLine)?.[0].length ?? 0;
      if (indent > state.yamlScalarIndent) continue;
      state.yamlScalarIndent = null;
    }
    let start = 0;
    if (state.template) {
      const close = findUnescaped(rawLine, 0, '`');
      if (close === -1) continue;
      state.template = false;
      start = close + 1;
    }
    if (state.pyString !== null) {
      const delim = state.pyString;
      const close = rawLine.indexOf(delim, start);
      if (close === -1) continue;
      state.pyString = null;
      start = close + delim.length;
    }
    if (shell) {
      const heredoc = findHeredoc(rawLine);
      if (heredoc !== null) {
        state.heredoc = heredoc;
        continue;
      }
    }
    if (yaml) {
      const scalarIndicator = String.raw`[|>](?:[1-9][-+]?|[-+]?[1-9]?|[-+]?)`;
      const keyScalar = new RegExp(
        String.raw`^(\s*)(?:-\s+)?.*:\s*${scalarIndicator}\s*(?:#.*)?$`,
        'u',
      ).exec(rawLine);
      const seqScalar = new RegExp(String.raw`^(\s*)-\s+${scalarIndicator}\s*(?:#.*)?$`, 'u').exec(
        rawLine,
      );
      const scalar = keyScalar ?? seqScalar;
      if (scalar !== null) {
        state.yamlScalarIndent = scalar[1]!.length;
        continue;
      }
    }
    if (htmlScript) {
      const closeRe = /<\/script\s*>/iu;
      const openRe = /<script\b/iu;
      if (state.blockClose === '-->') {
        scanSlice(0, rawLine.length, HTML_STYLE);
      } else if (state.inScript) {
        const close = closeRe.exec(rawLine);
        const end = close === null ? rawLine.length : close.index;
        scanSlice(0, end, C_STYLE);
        if (close !== null) {
          state.inScript = false;
          scanSlice(close.index + close[0].length, rawLine.length, HTML_STYLE);
        }
      } else {
        const open = openRe.exec(rawLine);
        if (open === null || isInsideHtmlComment(rawLine, open.index)) {
          scanSlice(0, rawLine.length, HTML_STYLE);
        } else {
          scanSlice(0, open.index, HTML_STYLE);
          const openEnd = rawLine.indexOf('>', open.index);
          const from = openEnd === -1 ? open.index + open[0].length : openEnd + 1;
          const close = closeRe.exec(rawLine.slice(from));
          const end = close === null ? rawLine.length : from + close.index;
          scanSlice(from, end, C_STYLE);
          if (close === null) {
            state.inScript = true;
          } else {
            scanSlice(from + close.index + close[0].length, rawLine.length, HTML_STYLE);
          }
        }
      }
    } else {
      scanSlice(start, rawLine.length, profile);
    }
  }

  return { anchors, malformed };
}

/**
 * Scan valid `@llmanspec:req:` comment anchors (silently skipping malformed tokens,
 * preserving studio-drift r149 slice contract).
 */
export function scanLlmanspecAnchors(filePath: string, content: string): LlmanspecAnchorMatch[] {
  return scanLlmanspecAnchorsDetailed(filePath, content).anchors;
}

/** Format a canonical `@llmanspec:req:rN[#<scene>]` anchor token (auto-quoting spaces). */
export function formatLlmanspecAnchor(reqId: string, scenarioName?: string | null): string {
  const cleanReq = reqId.trim();
  if (scenarioName === undefined || scenarioName === null || scenarioName.trim() === '') {
    return `${ANCHOR_PREFIX}${cleanReq}`;
  }
  const cleanScene = scenarioName.trim();
  if (/["\r\n]/u.test(cleanScene)) {
    throw new Error(`场景名不能包含双引号或换行：${cleanScene}`);
  }
  if (/\s/u.test(cleanScene)) {
    return `${ANCHOR_PREFIX}${cleanReq}#"${cleanScene}"`;
  }
  return `${ANCHOR_PREFIX}${cleanReq}#${cleanScene}`;
}

/** Format a language-appropriate comment line; `null` means the format has no comment syntax. */
export function formatAnchorComment(
  filePath: string,
  reqId: string,
  scenarioName?: string | null,
): string | null {
  const token = formatLlmanspecAnchor(reqId, scenarioName);
  if (HASH_BASENAMES.has(basenameOf(filePath))) return `# ${token}`;
  const ext = extensionOf(filePath);
  if (HASH_STYLE_EXTENSIONS.has(ext)) return `# ${token}`;
  if (DASH_STYLE_EXTENSIONS.has(ext)) return `-- ${token}`;
  if (CSS_STYLE_EXTENSIONS.has(ext)) return `/* ${token} */`;
  if (HTML_STYLE_EXTENSIONS.has(ext)) return `<!-- ${token} -->`;
  if (C_STYLE_EXTENSIONS.has(ext)) return `// ${token}`;
  return null;
}

/**
 * Idempotently insert an anchor comment at the top of a file (after a shebang or
 * YAML frontmatter when present). Returns `null` for formats without comment syntax.
 */
export function insertAnchorCommentIdempotent(
  filePath: string,
  content: string,
  reqId: string,
  scenarioName?: string | null,
): { changed: boolean; content: string; comment: string } | null {
  const comment = formatAnchorComment(filePath, reqId, scenarioName);
  if (comment === null) return null;
  const targetScene = scenarioName?.trim() || null;
  const existing = scanLlmanspecAnchors(filePath, content);
  for (const hit of existing) {
    const parsed = parseReqRef(`${ANCHOR_PREFIX}${hit.target}`, 'anchor');
    if (parsed && parsed.reqId === reqId.trim() && parsed.scenarioName === targetScene) {
      return { changed: false, content, comment };
    }
  }

  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  if (content === '') {
    return { changed: true, content: `${comment}${eol}`, comment };
  }
  const lines = content.split(/\r?\n/u);
  if (isFrontmatterFile(filePath) && lines[0]?.trim() === '---') {
    const close = lines.findIndex((line, idx) => idx > 0 && line.trim() === '---');
    if (close !== -1) {
      lines.splice(close + 1, 0, comment);
      return { changed: true, content: lines.join(eol), comment };
    }
  }
  const shebang = lines[0]?.startsWith('#!') === true;
  const prologueIndex = shebang ? 1 : 0;
  if (extensionOf(filePath) === 'xml' && lines[prologueIndex]?.trimStart().startsWith('<?xml')) {
    lines.splice(prologueIndex + 1, 0, comment);
    return { changed: true, content: lines.join(eol), comment };
  }
  if (extensionOf(filePath) === 'php' && lines[prologueIndex]?.trimStart().startsWith('<?php')) {
    lines.splice(prologueIndex + 1, 0, comment);
    return { changed: true, content: lines.join(eol), comment };
  }
  if (shebang) {
    lines.splice(1, 0, comment);
    return { changed: true, content: lines.join(eol), comment };
  }
  return { changed: true, content: `${comment}${eol}${content}`, comment };
}

/** Build a lookup map of `reqId -> Set<scenarioName>` across all rules (plain & graph scenarios). */
export function buildSpecScenarioIndex(
  specEntries: readonly AnchorSpecEntry[],
): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const entry of specEntries) {
    for (const rule of entry.doc.rules) {
      if (rule.reqId === '') continue;
      let scenes = index.get(rule.reqId);
      if (!scenes) {
        scenes = new Set<string>();
        index.set(rule.reqId, scenes);
      }
      for (const sc of rule.scenarios) {
        if (sc.name.trim() !== '') scenes.add(sc.name.trim());
      }
    }
  }
  return index;
}

/** Validate all `@llmanspec:req:` anchors across workspace text files against spec entries. */
export function validateWorkspaceAnchors(
  files: readonly WorkspaceTextFile[],
  specEntries: readonly AnchorSpecEntry[],
  opts: { strict?: boolean } = {},
): AnchorValidationResult {
  const strict = opts.strict === true;
  const level: 'WARNING' | 'ERROR' = strict ? 'ERROR' : 'WARNING';
  const registry = buildReqRegistry(specEntries);
  const scenarioIndex = buildSpecScenarioIndex(specEntries);
  const issues: AnchorDiagnostic[] = [];
  let totalAnchors = 0;

  const sortedFiles = [...files].toSorted((a, b) => a.file.localeCompare(b.file));
  for (const wf of sortedFiles) {
    const scanned = scanLlmanspecAnchorsDetailed(wf.file, wf.content);
    totalAnchors += scanned.anchors.length;

    for (const bad of scanned.malformed) {
      issues.push({
        file: bad.file,
        line: bad.line,
        req: null,
        scene: null,
        reason: 'malformed',
        level,
        message: `语法畸形锚点：${bad.rawToken}`,
        rawLine: bad.rawLine,
      });
    }

    for (const anchor of scanned.anchors) {
      const ref = parseReqRef(`${ANCHOR_PREFIX}${anchor.target}`, 'anchor');
      if (!ref || ref.reqId === '') continue;
      if (!registry.byId.has(ref.reqId)) {
        issues.push({
          file: anchor.file,
          line: anchor.line,
          req: ref.reqId,
          scene: ref.scenarioName,
          reason: 'missing_req',
          level,
          message: `悬空锚点：需求 ${ref.reqId} 不存在于当前规格`,
          rawLine: anchor.rawLine,
        });
        continue;
      }
      if (ref.scenarioName !== null) {
        const scenes = scenarioIndex.get(ref.reqId);
        if (!scenes || !scenes.has(ref.scenarioName)) {
          issues.push({
            file: anchor.file,
            line: anchor.line,
            req: ref.reqId,
            scene: ref.scenarioName,
            reason: 'missing_scene',
            level,
            message: `悬空场景锚点：需求 ${ref.reqId} 下不存在场景「${ref.scenarioName}」`,
            rawLine: anchor.rawLine,
          });
        }
      }
    }
  }

  issues.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return {
    ok: !strict || issues.length === 0,
    strict,
    scannedFiles: sortedFiles.length,
    totalAnchors,
    issues,
  };
}

/** Detect scenario renames under the same `@req:rN` between base and current specs. */
export function detectScenarioRenames(
  baseSpecs: readonly AnchorSpecEntry[],
  currentSpecs: readonly AnchorSpecEntry[],
  explicitMaps: readonly AnchorSyncMapInput[] = [],
): DetectScenarioRenamesResult {
  const baseIndex = buildSpecScenarioIndex(baseSpecs);
  const currentIndex = buildSpecScenarioIndex(currentSpecs);
  const pairs: AnchorRenamePair[] = [];
  const ambiguous: AnchorSyncAmbiguous[] = [];
  const removedOnly: AnchorSyncRemoved[] = [];

  const mappedKeys = new Set<string>();
  const mappedReqIds = new Set<string>();
  for (const m of explicitMaps) {
    if (m.reqId) {
      const baseScenes = baseIndex.get(m.reqId);
      if (baseScenes === undefined || !baseScenes.has(m.oldScene)) continue;
      pairs.push({
        reqId: m.reqId,
        oldScene: m.oldScene,
        newScene: m.newScene,
        source: 'map',
      });
      mappedKeys.add(`${m.reqId}\u0000${m.oldScene}`);
      mappedReqIds.add(m.reqId);
    } else {
      for (const [reqId, baseScenes] of baseIndex.entries()) {
        if (!baseScenes.has(m.oldScene)) continue;
        const currentScenes = currentIndex.get(reqId) ?? new Set<string>();
        if (currentScenes.has(m.oldScene)) continue;
        pairs.push({
          reqId,
          oldScene: m.oldScene,
          newScene: m.newScene,
          source: 'map',
        });
        mappedKeys.add(`${reqId}\u0000${m.oldScene}`);
        mappedReqIds.add(reqId);
      }
    }
  }

  const allReqIds = [...new Set([...baseIndex.keys(), ...currentIndex.keys()])].toSorted();
  for (const reqId of allReqIds) {
    const baseScenes = baseIndex.get(reqId) ?? new Set<string>();
    const currScenes = currentIndex.get(reqId) ?? new Set<string>();
    const removed = [...baseScenes]
      .filter((s) => !currScenes.has(s) && !mappedKeys.has(`${reqId}\u0000${s}`))
      .toSorted();

    if (mappedReqIds.has(reqId)) {
      if (removed.length > 0) removedOnly.push({ reqId, removed });
      continue;
    }

    const added = [...currScenes].filter((s) => !baseScenes.has(s)).toSorted();

    if (removed.length === 0) continue;
    if (removed.length === 1 && added.length === 1) {
      pairs.push({
        reqId,
        oldScene: removed[0]!,
        newScene: added[0]!,
        source: 'auto',
      });
    } else if (added.length > 0) {
      ambiguous.push({ reqId, removed, added });
    } else {
      removedOnly.push({ reqId, removed });
    }
  }

  return { pairs, ambiguous, removedOnly };
}

/** Plan deterministic in-place rewrites of scenario anchors across workspace text files. */
export function planAnchorSyncRewrites(
  files: readonly WorkspaceTextFile[],
  pairs: readonly AnchorRenamePair[],
): AnchorFileRewrite[] {
  if (pairs.length === 0) return [];
  const pairMap = new Map<string, AnchorRenamePair>();
  for (const p of pairs) {
    pairMap.set(`${p.reqId}\u0000${p.oldScene}`, p);
  }

  const rewrites: AnchorFileRewrite[] = [];
  for (const wf of [...files].toSorted((a, b) => a.file.localeCompare(b.file))) {
    const scanned = scanLlmanspecAnchors(wf.file, wf.content);
    if (scanned.length === 0) continue;

    const eol = wf.content.includes('\r\n') ? '\r\n' : '\n';
    const lines = wf.content.split(/\r?\n/u);
    const changes: AnchorRewriteChange[] = [];

    const lineTokens = new Map<number, Map<string, AnchorRenamePair>>();
    for (const hit of scanned) {
      const ref = parseReqRef(`${ANCHOR_PREFIX}${hit.target}`, 'anchor');
      if (!ref || ref.reqId === '' || ref.scenarioName === null) continue;
      const pair = pairMap.get(`${ref.reqId}\u0000${ref.scenarioName}`);
      if (!pair) continue;
      const oldToken = `${ANCHOR_PREFIX}${hit.target}`;
      if (oldToken === formatLlmanspecAnchor(pair.reqId, pair.newScene)) continue;
      const lineIdx = hit.line - 1;
      let tokens = lineTokens.get(lineIdx);
      if (tokens === undefined) {
        tokens = new Map<string, AnchorRenamePair>();
        lineTokens.set(lineIdx, tokens);
      }
      tokens.set(oldToken, pair);
    }

    for (const [lineIdx, tokens] of lineTokens) {
      const currentLine = lines[lineIdx] ?? '';
      const ordered = [...tokens.keys()].toSorted((a, b) => b.length - a.length);
      const pattern = ordered.map(escapeRegExp).join('|');
      const re = new RegExp(`${pattern}(?![#\\p{L}\\p{N}_])`, 'gu');
      const nextLine = currentLine.replace(re, (match) => {
        const pair = tokens.get(match);
        return pair === undefined ? match : formatLlmanspecAnchor(pair.reqId, pair.newScene);
      });
      if (nextLine === currentLine) continue;
      lines[lineIdx] = nextLine;
      for (const token of ordered) {
        const pair = tokens.get(token)!;
        changes.push({
          line: lineIdx + 1,
          reqId: pair.reqId,
          oldScene: pair.oldScene,
          newScene: pair.newScene,
          before: currentLine,
          after: nextLine,
        });
      }
    }

    if (changes.length > 0) {
      rewrites.push({
        file: wf.file,
        nextContent: lines.join(eol),
        changes,
      });
    }
  }

  return rewrites;
}

/** Resolve whether a reqId (and optional scenarioName) exists in the given spec entries. */
export function resolveAnchorTarget(
  specEntries: readonly AnchorSpecEntry[],
  reqId: string,
  scenarioName?: string | null,
): { ok: true; capability: string } | { ok: false; reason: 'missing_req' | 'missing_scene' } {
  for (const entry of specEntries) {
    for (const rule of entry.doc.rules) {
      if (rule.reqId !== reqId) continue;
      if (scenarioName === undefined || scenarioName === null || scenarioName.trim() === '') {
        return { ok: true, capability: specIdOf(entry) };
      }
      const clean = scenarioName.trim();
      const found = rule.scenarios.some((sc) => sc.name.trim() === clean);
      return found
        ? { ok: true, capability: specIdOf(entry) }
        : { ok: false, reason: 'missing_scene' };
    }
  }
  return { ok: false, reason: 'missing_req' };
}
