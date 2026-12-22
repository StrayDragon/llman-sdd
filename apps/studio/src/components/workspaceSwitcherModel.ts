import type { StudioProjectSummary, WorkspaceItem } from '@llman-sdd/core/studio';

export function matchesWorkspaceQuery(target: WorkspaceItem, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (query === '') return true;
  return [
    target.branch,
    target.instanceRel,
    target.instanceRoot,
    target.worktreePath,
    target.wsKey,
  ].some((value) => value.toLowerCase().includes(query));
}

export function filterTargetsByQuery(
  project: StudioProjectSummary,
  targets: WorkspaceItem[],
  rawQuery: string,
): WorkspaceItem[] {
  const query = rawQuery.trim().toLowerCase();
  if (query === '') return targets;
  const projectMatched =
    project.name.toLowerCase().includes(query) || project.repoRoot.toLowerCase().includes(query);
  const matching = targets.filter((target) => matchesWorkspaceQuery(target, query));
  return matching.length > 0 ? matching : projectMatched ? targets : [];
}

export function filterProjectsByQuery(
  projects: StudioProjectSummary[],
  rawQuery: string,
  targetsFor: (project: StudioProjectSummary) => WorkspaceItem[],
): StudioProjectSummary[] {
  const query = rawQuery.trim().toLowerCase();
  if (query === '') return projects;
  return projects.filter((project) => {
    if (
      project.name.toLowerCase().includes(query) ||
      project.repoRoot.toLowerCase().includes(query)
    ) {
      return true;
    }
    return targetsFor(project).some((target) => matchesWorkspaceQuery(target, query));
  });
}

export function selectProjectsNeedingTargetLoad(
  projects: StudioProjectSummary[],
  loadedTargetsById: Record<string, WorkspaceItem[]>,
  rawQuery: string,
): string[] {
  if (rawQuery.trim() === '') return [];
  return projects
    .filter(
      (project) =>
        !project.missing &&
        loadedTargetsById[project.projectId] === undefined &&
        project.targets === undefined,
    )
    .map((project) => project.projectId);
}
