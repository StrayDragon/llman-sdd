import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import {
  parseCapability,
  validateWorkspaceAnchors,
  type AnchorValidationResult,
  type SpecEntry,
  type WorkspaceTextFile,
} from '@llman-sdd/core';

import { CliError, loadCliConfig, loadRootSpecEntries, type CliContext } from './cli-shared.ts';

const ALWAYS_IGNORED_SEGMENTS = new Set<string>([
  '.git',
  'llmanspec',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.turbo',
  '.cache',
  '.llman-sdd',
  '.artideck',
]);

const ROOT_IGNORED_DIRS = new Set<string>([
  'dist',
  'build',
  'target',
  '.next',
  'coverage',
  'studio-dist',
  'out',
  '.output',
  'site',
  'htmlcov',
  'pypackages',
]);

const BINARY_EXTENSIONS = new Set<string>([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.bz2',
  '.xz',
  '.7z',
  '.wasm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp3',
  '.mp4',
  '.mov',
  '.avi',
  '.wav',
  '.ogg',
  '.sqlite',
  '.db',
  '.lockb',
]);

const MAX_SCAN_FILE_BYTES = 1024 * 1024;

function toPosix(relPath: string): string {
  return sep === '/' ? relPath : relPath.split(sep).join('/');
}

function isIgnoredPath(
  relPath: string,
  segments: Set<string>,
  rootDirs: Set<string>,
  prefixes: readonly string[],
): boolean {
  const parts = relPath.split('/');
  if (rootDirs.has(parts[0]!)) return true;
  for (const segment of parts) {
    if (segments.has(segment)) return true;
  }
  for (const prefix of prefixes) {
    if (relPath === prefix || relPath.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

function readTextFile(absRoot: string, relPath: string): WorkspaceTextFile | null {
  const full = join(absRoot, relPath);
  let lst;
  try {
    lst = lstatSync(full);
  } catch {
    return null;
  }
  if (!lst.isFile() || lst.isSymbolicLink()) return null;
  if (BINARY_EXTENSIONS.has(extname(full).toLowerCase())) return null;
  if (lst.size > MAX_SCAN_FILE_BYTES) return null;
  let buf: Buffer;
  try {
    buf = readFileSync(full);
  } catch {
    return null;
  }
  if (buf.includes(0)) return null;
  return { file: relPath, content: buf.toString('utf8') };
}

function walkDirectory(
  absRoot: string,
  absDir: string,
  segments: Set<string>,
  rootDirs: Set<string>,
  prefixes: readonly string[],
  files: WorkspaceTextFile[],
  seen: Set<string>,
): void {
  let entries: string[];
  try {
    entries = readdirSync(absDir);
  } catch {
    return;
  }
  for (const name of entries.toSorted()) {
    const full = join(absDir, name);
    const rel = toPosix(relative(absRoot, full));
    if (rel === '' || rel.startsWith('..')) continue;
    if (isIgnoredPath(rel, segments, rootDirs, prefixes)) continue;
    let lst;
    try {
      lst = lstatSync(full);
    } catch {
      continue;
    }
    if (lst.isSymbolicLink()) continue;
    if (lst.isDirectory()) {
      walkDirectory(absRoot, full, segments, rootDirs, prefixes, files, seen);
      continue;
    }
    if (!lst.isFile()) continue;
    if (seen.has(rel)) continue;
    seen.add(rel);
    const entry = readTextFile(absRoot, rel);
    if (entry !== null) files.push(entry);
  }
}

/**
 * Enumerate tracked plus untracked-but-not-ignored files through git so the scan
 * respects `.gitignore` (build artifacts, tool state). Returns `null` when the
 * workspace is not a git checkout, letting the caller fall back to a directory walk.
 */
function listGitVisibleFiles(absRoot: string, roots: readonly string[] | null): string[] | null {
  const args = ['ls-files', '--cached', '--others', '--exclude-standard', '-z'];
  if (roots !== null && roots.length > 0) args.push('--', ...roots);
  try {
    const out = execFileSync('git', args, {
      cwd: absRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
    return out.split('\0').filter((line) => line !== '');
  } catch {
    return null;
  }
}

/** Collect workspace text files for `@llmanspec:req:` anchor scanning (Node-only APIs). */
export function collectWorkspaceAnchorFiles(
  workspaceRoot: string,
  opts: { roots?: readonly string[] | null; ignore?: readonly string[] | null } = {},
): WorkspaceTextFile[] {
  const absRoot = resolve(workspaceRoot);
  const prefixes: string[] = [];
  for (const extra of opts.ignore ?? []) {
    const trimmed = extra.trim().replaceAll(/^\/+|\/+$/gu, '');
    if (trimmed !== '') prefixes.push(trimmed);
  }

  const relRoots: string[] = [];
  for (const root of opts.roots ?? []) {
    const abs = resolve(absRoot, root);
    const rel = toPosix(relative(absRoot, abs));
    if (rel.startsWith('..') || isAbsolute(rel)) {
      throw new CliError(`锚点扫描 roots 必须位于工作区内：${root}`, 2);
    }
    relRoots.push(rel === '' ? '.' : rel);
  }

  const seen = new Set<string>();
  const files: WorkspaceTextFile[] = [];
  const gitFiles = listGitVisibleFiles(absRoot, relRoots.length > 0 ? relRoots : null);
  if (gitFiles !== null) {
    for (const rel of gitFiles.toSorted()) {
      if (isIgnoredPath(rel, ALWAYS_IGNORED_SEGMENTS, ROOT_IGNORED_DIRS, prefixes)) continue;
      const full = join(absRoot, rel);
      let lst;
      try {
        lst = lstatSync(full);
      } catch {
        continue;
      }
      if (lst.isDirectory()) {
        walkDirectory(
          absRoot,
          full,
          ALWAYS_IGNORED_SEGMENTS,
          ROOT_IGNORED_DIRS,
          prefixes,
          files,
          seen,
        );
        continue;
      }
      if (seen.has(rel)) continue;
      seen.add(rel);
      const entry = readTextFile(absRoot, rel);
      if (entry !== null) files.push(entry);
    }
    return files;
  }

  console.error('[WARNING] 无法通过 git 枚举文件，回退目录遍历（可能不尊重 .gitignore）');
  const scanRoots =
    opts.roots && opts.roots.length > 0 ? opts.roots.map((r) => resolve(absRoot, r)) : [absRoot];

  for (const scanRoot of scanRoots) {
    if (!existsSync(scanRoot)) continue;
    let st;
    try {
      st = statSync(scanRoot);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walkDirectory(
        absRoot,
        scanRoot,
        ALWAYS_IGNORED_SEGMENTS,
        ROOT_IGNORED_DIRS,
        prefixes,
        files,
        seen,
      );
    } else if (st.isFile()) {
      const rel = toPosix(relative(absRoot, scanRoot));
      if (rel !== '' && !rel.startsWith('..') && !seen.has(rel) && st.size <= MAX_SCAN_FILE_BYTES) {
        const buf = readFileSync(scanRoot);
        if (!buf.includes(0)) {
          seen.add(rel);
          files.push({ file: rel, content: buf.toString('utf8') });
        }
      }
    }
  }

  return files;
}

/** Run workspace-wide `@llmanspec:req:` anchor validation against the instance's specs. */
export function runWorkspaceAnchorValidation(
  eff: CliContext,
  opts: { strict?: boolean } = {},
): AnchorValidationResult {
  const cfg = loadCliConfig(eff.root)?.specs?.anchors ?? null;
  const files = collectWorkspaceAnchorFiles(eff.root, {
    roots: cfg?.roots ?? null,
    ignore: cfg?.ignore ?? null,
  });
  const entries = loadRootSpecEntries(undefined, eff.io);
  return validateWorkspaceAnchors(files, entries, { strict: opts.strict === true });
}

/** Read and parse `llmanspec/specs/` `.feature` files at a given git ref without touching the worktree. */
export function loadSpecEntriesAtGitRef(
  workspaceRoot: string,
  gitRef: string,
  specsRelDir = 'llmanspec/specs',
): SpecEntry[] {
  let repoRoot: string;
  try {
    repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: workspaceRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new CliError(`无法定位工作区所属的 git 仓库：${workspaceRoot}`, 1);
  }
  const prefix = toPosix(relative(repoRoot, resolve(workspaceRoot)));
  const specsPath = prefix === '' ? specsRelDir : `${prefix}/${specsRelDir}`;
  let listed: string;
  try {
    listed = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', gitRef, '--', specsPath], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new CliError(`无法读取 git 引用「${gitRef}」下的规格文件（引用不存在或不可读）`, 1);
  }
  const featurePaths = listed
    .split('\0')
    .filter((line) => line !== '' && line.endsWith('.feature'))
    .toSorted();

  const entries: SpecEntry[] = [];
  for (const relPath of featurePaths) {
    let content: string;
    try {
      content = execFileSync('git', ['show', `${gitRef}:${relPath}`], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      throw new CliError(`无法读取 git 引用「${gitRef}」下的规格文件「${relPath}」`, 1);
    }
    const workspaceRelPath = prefix === '' ? relPath : relPath.slice(prefix.length + 1);
    entries.push({
      fileName: workspaceRelPath,
      doc: parseCapability(content, workspaceRelPath),
    });
  }
  return entries;
}
