import type { TheoremEntry } from './schema.ts';

/** Normalize a candidate path to POSIX, no leading ./ and no trailing slash. */
export function normalizeTheoremPath(path: string): string {
  const posix = path.replace(/\\/gu, '/').trim();
  return posix.replace(/^\.\//u, '').replace(/\/+$/u, '');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function compileScopeGlob(glob: string): RegExp {
  const norm = normalizeTheoremPath(glob);
  let out = '';
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
          continue;
        }
        out += '.*';
        i += 2;
        continue;
      }
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    out += escapeRegExp(ch ?? '');
    i += 1;
  }
  return new RegExp(`^${out}$`, 'u');
}

/** Whether one theorem's scope covers targetPath (no scope = global). */
export function theoremMatchesPath(theorem: TheoremEntry, targetPath: string): boolean {
  const scope = theorem.scope;
  if (scope === undefined || scope.length === 0) return true;
  const target = normalizeTheoremPath(targetPath);
  return scope.some((glob) => compileScopeGlob(glob).test(target));
}

/** Recall theorems covering at least one of the queried paths. */
export function selectTheoremsForPaths(
  theorems: readonly TheoremEntry[],
  paths: readonly string[],
): TheoremEntry[] {
  if (paths.length === 0) return [...theorems];
  return theorems.filter((theorem) => paths.some((path) => theoremMatchesPath(theorem, path)));
}

/** Recall theorems carrying a tag. */
export function selectTheoremsByTag(
  theorems: readonly TheoremEntry[],
  tag: string,
): TheoremEntry[] {
  return theorems.filter((theorem) => theorem.tags.includes(tag));
}
