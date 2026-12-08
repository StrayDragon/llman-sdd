/**
 * Read-only git change-scope probe for Studio local server (studio-web r199).
 * Reuses core `base_branch` resolution order, supports worktrees, never writes `llmanspec/specs/`,
 * and strictly uses standard Node APIs (zero `Bun.*` calls).
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

import {
  computeFeatureChangeDiff,
  currentBranch,
  defaultBranch,
  discoverActiveChangeBranches,
  EMPTY_CHANGE_SCOPE,
  makeSpawnGit,
  readBinding,
  resolveChangeScopeActivation,
  type StudioChangeItemStatus,
  type StudioChangeScope,
  type StudioMachineIR,
  type StudioTouchedSpec,
} from '@llman-sdd/core';

import { makeIo } from '../io.ts';

interface BoundChangeMeta {
  id: string;
  title: string | null;
  baseBranch: string;
}

function toPosixPath(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/');
}

function extractProposalTitle(raw: string): string | null {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(raw);
  if (fmMatch) {
    const titleLine = /^title:\s*(.+)$/mu.exec(fmMatch[1] ?? '');
    if (titleLine) {
      const val = (titleLine[1] ?? '').trim().replace(/^["']|["']$/gu, '');
      if (val && val !== 'TODO') return val;
    }
  }
  const h1Match = /^#\s+(.+)$/mu.exec(raw);
  return h1Match ? (h1Match[1] ?? '').trim() : null;
}

function findBoundChangeForBranch(instanceRoot: string, branch: string): BoundChangeMeta | null {
  const changesDir = join(instanceRoot, 'llmanspec', 'changes');
  if (!existsSync(changesDir)) return null;

  const walk = (dir: string, depth: number): BoundChangeMeta | null => {
    if (depth > 4) return null;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return null;
    }
    for (const name of entries) {
      if (name === 'archive' && depth === 0) continue;
      const full = join(dir, name);
      let isDir = false;
      try {
        isDir = statSync(full).isDirectory();
      } catch {
        continue;
      }
      if (!isDir) continue;

      const proposalPath = join(full, 'proposal.md');
      if (existsSync(proposalPath)) {
        try {
          const text = readFileSync(proposalPath, 'utf8');
          const binding = readBinding(text);
          if (binding && binding.branch === branch) {
            return {
              id: name,
              title: extractProposalTitle(text),
              baseBranch: binding.baseBranch,
            };
          }
        } catch {}
        continue;
      }
      const nested = walk(full, depth + 1);
      if (nested) return nested;
    }
    return null;
  };

  return walk(changesDir, 0);
}

function resolveBaseBranchForWorkspace(
  worktreePath: string,
  curBranch: string | null,
  boundChange: BoundChangeMeta | null,
  defBranch: string,
): string {
  if (boundChange?.baseBranch) return boundChange.baseBranch;

  const git = makeSpawnGit(worktreePath);
  if (curBranch) {
    const configured = git.runOpt(['config', '--get', `branch.${curBranch}.base`])?.trim();
    if (configured) return configured;

    const upstream = git
      .runOpt(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])
      ?.trim();
    if (upstream) {
      const slash = upstream.indexOf('/');
      const localCandidate = slash >= 0 ? upstream.slice(slash + 1) : upstream;
      if (localCandidate && localCandidate !== curBranch) {
        const exists = git.runOpt(['show-ref', '--verify', `refs/heads/${localCandidate}`]);
        if (exists !== null) return localCandidate;
      }
    }
  }

  return defBranch;
}

function capIdFromSpecsRelPath(relUnderSpecs: string): string | null {
  const norm = toPosixPath(relUnderSpecs).replace(/^\/+/u, '');
  if (!norm.endsWith('.feature')) return null;
  const parts = norm.split('/');
  if (parts.length === 1) {
    return basename(parts[0]!, '.feature');
  }
  if (parts.length === 2 && parts[1] === `${parts[0]}.feature`) {
    return parts[0]!;
  }
  return parts[0] || basename(norm, '.feature');
}

function unquoteGitPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/gu, '"').replace(/\\\\/gu, '\\');
  }
  return trimmed;
}

export function computeWorkspaceChangeScope(instanceRoot: string): StudioChangeScope {
  const git = makeSpawnGit(instanceRoot);
  const rawTopLevel = git.runOpt(['rev-parse', '--show-toplevel'])?.trim();
  if (!rawTopLevel) return EMPTY_CHANGE_SCOPE;

  const topLevel = existsSync(rawTopLevel) ? realpathSync(rawTopLevel) : rawTopLevel;
  const resolvedInstanceRoot = existsSync(instanceRoot) ? realpathSync(instanceRoot) : instanceRoot;

  const curBranch = currentBranch(git);
  let defBranch: string;
  try {
    defBranch = defaultBranch(git);
  } catch {
    defBranch = 'main';
  }

  const boundChange = curBranch ? findBoundChangeForBranch(resolvedInstanceRoot, curBranch) : null;
  const baseBranch = resolveBaseBranchForWorkspace(
    resolvedInstanceRoot,
    curBranch,
    boundChange,
    defBranch,
  );
  const isDefaultBranch = curBranch === null || curBranch === defBranch;
  const instanceDirRel = toPosixPath(relative(topLevel, resolvedInstanceRoot)).replace(/\/+$/u, '');
  let stackedOnChangeId: string | null = null;
  if (baseBranch !== defBranch && baseBranch !== curBranch) {
    const activeBranches = discoverActiveChangeBranches(git, makeIo(resolvedInstanceRoot), {
      instanceDirRel: instanceDirRel.startsWith('..') ? '' : instanceDirRel,
    });
    const parent = activeBranches.find(
      (entry) => entry.branch === baseBranch && entry.id !== boundChange?.id,
    );
    stackedOnChangeId = parent?.id ?? null;
  }

  const specsAbsDir = join(resolvedInstanceRoot, 'llmanspec', 'specs');
  const specsGitPrefix = toPosixPath(relative(topLevel, specsAbsDir)).replace(/\/+$/u, '');
  if (!specsGitPrefix || specsGitPrefix.startsWith('..')) {
    return {
      ...EMPTY_CHANGE_SCOPE,
      branch: curBranch,
      baseBranch,
      boundChangeId: boundChange?.id ?? null,
      boundChangeTitle: boundChange?.title ?? null,
    };
  }

  let mergeBaseSha: string | null = null;
  const committedByGitPath = new Map<string, StudioChangeItemStatus>();
  if (curBranch && baseBranch && curBranch !== baseBranch) {
    const mb = git.runOpt(['merge-base', 'HEAD', baseBranch])?.trim() || null;
    if (mb) {
      mergeBaseSha = mb;
      const diffOut =
        git.runOpt(['diff', '--name-status', `${mb}...HEAD`, '--', specsGitPrefix]) ?? '';
      for (const rawLine of diffOut.split(/\r?\n/u)) {
        const line = rawLine.trim();
        if (!line) continue;
        const cols = line.split('\t');
        const code = cols[0] ?? '';
        if (code.startsWith('R') && cols.length >= 3) {
          const oldPath = unquoteGitPath(cols[1]!);
          const newPath = unquoteGitPath(cols[2]!);
          if (oldPath.endsWith('.feature')) committedByGitPath.set(oldPath, 'deleted');
          if (newPath.endsWith('.feature')) committedByGitPath.set(newPath, 'added');
        } else if (cols.length >= 2) {
          const filePath = unquoteGitPath(cols[1]!);
          if (!filePath.endsWith('.feature')) continue;
          if (code.startsWith('A')) committedByGitPath.set(filePath, 'added');
          else if (code.startsWith('D')) committedByGitPath.set(filePath, 'deleted');
          else committedByGitPath.set(filePath, 'modified');
        }
      }
    }
  }

  const uncommittedByGitPath = new Map<string, StudioChangeItemStatus>();
  const statusOut = git.runOpt(['status', '--porcelain=v1', '-uall', '--', specsGitPrefix]) ?? '';
  for (const rawLine of statusOut.split(/\r?\n/u)) {
    if (rawLine.length < 4) continue;
    const xy = rawLine.slice(0, 2);
    const rest = rawLine.slice(3).trim();
    if (!rest) continue;
    if (rest.includes(' -> ')) {
      const [oldRaw, newRaw] = rest.split(' -> ');
      const oldPath = unquoteGitPath(oldRaw ?? '');
      const newPath = unquoteGitPath(newRaw ?? '');
      if (oldPath.endsWith('.feature')) uncommittedByGitPath.set(oldPath, 'deleted');
      if (newPath.endsWith('.feature')) uncommittedByGitPath.set(newPath, 'added');
      continue;
    }
    const filePath = unquoteGitPath(rest);
    if (!filePath.endsWith('.feature')) continue;
    if (xy === '??' || xy.includes('A')) uncommittedByGitPath.set(filePath, 'added');
    else if (xy.includes('D')) uncommittedByGitPath.set(filePath, 'deleted');
    else uncommittedByGitPath.set(filePath, 'modified');
  }

  const allGitPaths = new Set<string>([
    ...committedByGitPath.keys(),
    ...uncommittedByGitPath.keys(),
  ]);

  const baseRef = mergeBaseSha ?? 'HEAD';
  const touchedByCap = new Map<string, StudioTouchedSpec>();
  const baseMachines: Record<string, StudioMachineIR> = {};

  for (const gitPath of allGitPaths) {
    const prefixWithSlash = `${specsGitPrefix}/`;
    if (!gitPath.startsWith(prefixWithSlash)) continue;
    const relUnderSpecs = gitPath.slice(prefixWithSlash.length);
    const capId = capIdFromSpecsRelPath(relUnderSpecs);
    if (!capId) continue;

    const committedStatus = committedByGitPath.get(gitPath);
    const uncommittedStatus = uncommittedByGitPath.get(gitPath);
    const hasUncommitted = uncommittedStatus !== undefined;

    const absPath = join(topLevel, gitPath);
    const currentRaw = existsSync(absPath) ? readFileSync(absPath, 'utf8') : null;
    const baseRaw = git.runOpt(['show', `${baseRef}:${gitPath}`]);

    let status: StudioChangeItemStatus;
    if (baseRaw === null && currentRaw !== null) {
      status = 'added';
    } else if (baseRaw !== null && currentRaw === null) {
      status = 'deleted';
    } else {
      status = committedStatus ?? uncommittedStatus ?? 'modified';
    }

    const detail = computeFeatureChangeDiff(baseRaw, currentRaw, capId);
    Object.assign(baseMachines, detail.baseMachines);

    touchedByCap.set(capId, {
      capId,
      status,
      hasUncommitted,
      touchedReqIds: detail.touchedReqIds,
      reqStatuses: detail.reqStatuses,
      touchedGraphIds: detail.touchedGraphIds,
      graphStatuses: detail.graphStatuses,
    });
  }

  const touchedSpecs = [...touchedByCap.values()].sort((a, b) => a.capId.localeCompare(b.capId));
  const activation = resolveChangeScopeActivation({
    isDefaultBranch,
    hasCommittedSpecDiff: committedByGitPath.size > 0,
    hasUncommittedSpecDiff: uncommittedByGitPath.size > 0,
  });

  return {
    active: activation.active,
    branch: curBranch,
    baseBranch,
    mergeBaseSha: mergeBaseSha ? mergeBaseSha.slice(0, 7) : null,
    boundChangeId: boundChange?.id ?? null,
    boundChangeTitle: boundChange?.title ?? null,
    ...(stackedOnChangeId !== null ? { stackedOnChangeId } : {}),
    touchedSpecs,
    ...(Object.keys(baseMachines).length > 0 ? { baseMachines } : {}),
  };
}
