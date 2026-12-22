/**
 * Dual-pane Master-Detail Workspace Switcher Popover (r226):
 * - Top: full-width live filter input (project name, path, branch, worktree, sub-llmanspec)
 * - Left pane (~156px): named project list (active + recent from ~/.llman-sdd/studio-workspaces.json)
 *   plus bottom global home entry
 * - Right pane: branch / worktree / sub-llmanspec targets for the selected project with on-demand
 *   discovery and inline local workspace registration (strictly zero emoji, zero window.prompt)
 */
import type { StudioProjectSummary, WorkspaceItem } from '@llman-sdd/core/studio';
import {
  AlertCircle,
  Folder,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Home,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';

import { useStudioStore } from '../store/studioStore.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import {
  filterProjectsByQuery,
  filterTargetsByQuery,
  selectProjectsNeedingTargetLoad,
} from './workspaceSwitcherModel.ts';

export interface WorkspaceSwitcherPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorRef: RefObject<HTMLElement | null>;
}

export function abbreviateWorkspacePath(rawPath: string): string {
  const norm = rawPath.replaceAll('\\', '/');
  const parts = norm.split('/').filter((p) => p.length > 0);
  if (parts.length <= 3) return norm;
  return `.../${parts.slice(-3).join('/')}`;
}

export function WorkspaceSwitcherPopover({
  open,
  onOpenChange,
  anchorRef,
}: WorkspaceSwitcherPopoverProps) {
  const {
    workspaces,
    activeWorkspace,
    peerWorktrees,
    projects,
    projectTargetsById,
    projectTargetsLoadingId,
    refreshWorkspacesOnly,
    loadProjectTargets,
    openWorkspaceTarget,
    registerAndSwitchWorkspace,
    removeRecentProject,
    openGlobalHome,
  } = useStudioStore();

  const [query, setQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [addingDir, setAddingDir] = useState(false);
  const [dirInput, setDirInput] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [submittingDir, setSubmittingDir] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const requestedSearchLoadsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open) {
      setQuery('');
      setAddingDir(false);
      setAddError(null);
      requestedSearchLoadsRef.current.clear();
      return;
    }
    void refreshWorkspacesOnly();
  }, [open, refreshWorkspacesOnly]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!addingDir) return;
    const timer = window.setTimeout(() => dirInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [addingDir]);

  const effectiveProjects = useMemo<StudioProjectSummary[]>(() => {
    if (projects.length > 0) return projects;
    if (!activeWorkspace) return [];
    const fallbackTargets = [activeWorkspace, ...peerWorktrees];
    return [
      {
        projectId: activeWorkspace.repo,
        name: activeWorkspace.repo,
        repoRoot: activeWorkspace.worktreePath,
        lastOpenedAt: '',
        missing: false,
        active: true,
        targets: fallbackTargets,
      },
    ];
  }, [projects, activeWorkspace, peerWorktrees]);

  const targetsForProject = (project: StudioProjectSummary): WorkspaceItem[] => {
    const cached = projectTargetsById[project.projectId];
    if (cached) return cached;
    if (project.targets && project.targets.length > 0) return project.targets;
    const fromMounted = workspaces.filter(
      (w) =>
        w.repo === project.name &&
        (w.worktreePath === project.repoRoot || w.instanceRoot === project.repoRoot),
    );
    return fromMounted;
  };

  const normalizedQuery = query.trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    return filterProjectsByQuery(effectiveProjects, normalizedQuery, targetsForProject);
  }, [effectiveProjects, normalizedQuery, projectTargetsById, workspaces]);

  useEffect(() => {
    if (!open || normalizedQuery === '') return;
    for (const projectId of selectProjectsNeedingTargetLoad(
      effectiveProjects,
      projectTargetsById,
      normalizedQuery,
    )) {
      if (requestedSearchLoadsRef.current.has(projectId)) continue;
      requestedSearchLoadsRef.current.add(projectId);
      void loadProjectTargets(projectId);
    }
  }, [open, normalizedQuery, effectiveProjects, projectTargetsById, loadProjectTargets]);

  useEffect(() => {
    if (!open) return;
    if (filteredProjects.length === 0) {
      setSelectedProjectId(null);
      return;
    }
    const stillVisible =
      selectedProjectId !== null && filteredProjects.some((p) => p.projectId === selectedProjectId);
    if (!stillVisible) {
      const preferred = filteredProjects.find((p) => p.active) ?? filteredProjects[0] ?? null;
      setSelectedProjectId(preferred?.projectId ?? null);
    }
  }, [open, filteredProjects, selectedProjectId]);

  const selectedProject = useMemo(
    () =>
      filteredProjects.find((p) => p.projectId === selectedProjectId) ??
      filteredProjects[0] ??
      null,
    [filteredProjects, selectedProjectId],
  );

  useEffect(() => {
    if (!open || !selectedProject || selectedProject.missing) return;
    if (projectTargetsById[selectedProject.projectId] !== undefined) return;
    void loadProjectTargets(selectedProject.projectId);
  }, [open, selectedProject, projectTargetsById, loadProjectTargets]);

  const visibleTargets = useMemo(() => {
    if (!selectedProject) return [];
    const all = targetsForProject(selectedProject);
    return filterTargetsByQuery(selectedProject, all, normalizedQuery);
  }, [selectedProject, normalizedQuery, projectTargetsById, workspaces]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [selectedProject?.projectId, normalizedQuery]);

  const handleSelectTarget = (target: WorkspaceItem): void => {
    onOpenChange(false);
    if (target.wsKey === activeWorkspace?.wsKey) return;
    void openWorkspaceTarget(target);
  };

  const handleSubmitDirectory = async (): Promise<void> => {
    const trimmed = dirInput.trim();
    if (trimmed === '') {
      setAddError('请输入包含 llmanspec/ 的本地项目目录路径');
      return;
    }
    setSubmittingDir(true);
    setAddError(null);
    const res = await registerAndSwitchWorkspace(trimmed);
    setSubmittingDir(false);
    if (!res.ok) {
      setAddError(res.error ?? '添加工作区失败');
      return;
    }
    setDirInput('');
    setAddingDir(false);
    onOpenChange(false);
  };

  const closeAddForm = (): void => {
    setAddingDir(false);
    setAddError(null);
    searchInputRef.current?.focus();
  };

  const handleEscape = (): boolean => {
    if (!addingDir) return false;
    closeAddForm();
    return true;
  };

  const handlePopoverKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && addingDir) {
      event.preventDefault();
      event.stopPropagation();
      closeAddForm();
    }
  };

  const isLoadingSelected =
    selectedProject !== null && projectTargetsLoadingId === selectedProject.projectId;

  return (
    <AnchoredPopover
      open={open}
      onOpenChange={onOpenChange}
      anchorRef={anchorRef}
      placement="bottom-end"
      role="dialog"
      ariaLabel="工作区切换器"
      ariaModal
      dataTestId="workspace-switcher-popover"
      onEscape={handleEscape}
      className="w-[560px] max-w-[92vw] p-0 overflow-hidden text-xs"
    >
      <div onKeyDown={handlePopoverKeyDown}>
        <div
          className="flex items-center gap-2 px-3 py-2 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <Search size={13} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="搜索工作区"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && visibleTargets.length > 0) {
                e.preventDefault();
                setHighlightIdx((i) => (i + 1) % visibleTargets.length);
              } else if (e.key === 'ArrowUp' && visibleTargets.length > 0) {
                e.preventDefault();
                setHighlightIdx((i) => (i - 1 + visibleTargets.length) % visibleTargets.length);
              } else if (e.key === 'Enter' && visibleTargets[highlightIdx]) {
                e.preventDefault();
                handleSelectTarget(visibleTargets[highlightIdx]!);
              }
            }}
            placeholder="搜索项目、路径、分支或子目录..."
            className="w-full bg-transparent outline-none text-[12px]"
            style={{ color: 'var(--ink)' }}
          />
          {query !== '' && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
              className="w-5 h-5 inline-flex items-center justify-center rounded hover:bg-black/5 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="flex h-[320px] min-h-[240px]">
          <div
            className="w-[156px] shrink-0 border-r flex flex-col"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
          >
            <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
              {filteredProjects.length === 0 ? (
                <div
                  className="px-2 py-4 text-[11px] text-center"
                  style={{ color: 'var(--text-muted)' }}
                >
                  无匹配项目
                </div>
              ) : (
                filteredProjects.map((project) => {
                  const isSelected = project.projectId === selectedProject?.projectId;
                  return (
                    <button
                      key={project.projectId}
                      type="button"
                      data-project-id={project.projectId}
                      onClick={() => setSelectedProjectId(project.projectId)}
                      title={project.repoRoot}
                      className="w-full text-left rounded-md px-2 py-1.5 flex items-center gap-1.5 cursor-pointer transition-colors"
                      style={{
                        background: isSelected ? 'var(--surface)' : 'transparent',
                        color: project.missing
                          ? 'var(--text-muted)'
                          : isSelected
                            ? 'var(--ink)'
                            : 'var(--text-secondary)',
                        boxShadow: isSelected ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                        fontWeight: isSelected ? 600 : 400,
                      }}
                    >
                      <FolderGit2
                        size={12}
                        className="shrink-0"
                        style={{
                          color: project.missing
                            ? 'var(--amber)'
                            : project.active
                              ? 'var(--accent)'
                              : 'var(--text-muted)',
                        }}
                      />
                      <span className="truncate flex-1 text-[11.5px]">{project.name}</span>
                      {project.active && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: 'var(--accent)' }}
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-1.5 border-t" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                data-testid="workspace-switcher-home-btn"
                onClick={() => {
                  onOpenChange(false);
                  void openGlobalHome();
                }}
                className="w-full text-left rounded-md px-2 py-1.5 flex items-center gap-1.5 text-[11px] font-medium hover:bg-black/5 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Home size={12} className="shrink-0" />
                <span className="truncate">全局工作区首页</span>
              </button>
            </div>
          </div>

          <div className="flex-1 min-w-0 flex flex-col">
            {selectedProject ? (
              <>
                <div
                  className="px-3 py-2 border-b flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="min-w-0">
                    <div
                      className="font-mono font-semibold text-[12px] truncate"
                      style={{ color: 'var(--ink)' }}
                    >
                      {selectedProject.name}
                    </div>
                    <div
                      className="font-mono text-[10px] truncate"
                      style={{ color: 'var(--text-muted)' }}
                      title={selectedProject.repoRoot}
                    >
                      {abbreviateWorkspacePath(selectedProject.repoRoot)}
                    </div>
                  </div>
                  <button
                    type="button"
                    title="从最近列表移除（不删除磁盘文件）"
                    onClick={() => void removeRecentProject(selectedProject.projectId)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] hover:bg-black/5 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 size={11} />
                    <span>移除</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
                  {selectedProject.missing ? (
                    <div
                      className="rounded-lg border p-3 text-[11px] flex flex-col gap-2"
                      style={{
                        borderColor: 'var(--border)',
                        background: 'var(--surface-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div
                        className="flex items-center gap-1.5 font-medium"
                        style={{ color: 'var(--amber)' }}
                      >
                        <AlertCircle size={13} />
                        <span>项目目录已不存在或已移动</span>
                      </div>
                      <div
                        className="font-mono text-[10.5px] break-all"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {selectedProject.repoRoot}
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeRecentProject(selectedProject.projectId)}
                        className="self-start rounded-md border px-2 py-1 text-[11px] cursor-pointer hover:bg-black/5"
                        style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                      >
                        从最近列表清理
                      </button>
                    </div>
                  ) : isLoadingSelected && visibleTargets.length === 0 ? (
                    <div
                      className="flex-1 flex items-center justify-center gap-1.5 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Loader2 size={13} className="animate-spin" />
                      <span>正在扫描分支与子工作区...</span>
                    </div>
                  ) : visibleTargets.length === 0 ? (
                    <div
                      className="px-2 py-6 text-center text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      未发现可切换的分支或 llmanspec/ 子工作区
                    </div>
                  ) : (
                    visibleTargets.map((ws, idx) => {
                      const isActive = ws.wsKey === activeWorkspace?.wsKey;
                      const isHighlighted = idx === highlightIdx;
                      return (
                        <button
                          key={ws.wsKey}
                          type="button"
                          data-ws-key={ws.wsKey}
                          onMouseEnter={() => setHighlightIdx(idx)}
                          onClick={() => handleSelectTarget(ws)}
                          className="w-full text-left rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                          style={{
                            borderColor: isActive
                              ? 'var(--ink)'
                              : isHighlighted
                                ? 'var(--border-strong, var(--border))'
                                : 'var(--border)',
                            background:
                              isActive || isHighlighted
                                ? 'var(--surface-subtle)'
                                : 'var(--surface)',
                          }}
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[11.5px] truncate flex items-center gap-1.5">
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{
                                  background: ws.protected ? 'var(--amber)' : 'var(--green)',
                                }}
                              />
                              <GitBranch size={11} style={{ color: 'var(--text-muted)' }} />
                              <span className="truncate">{ws.branch}</span>
                              {isActive && (
                                <span
                                  className="rounded px-1 py-0.2 text-[9.5px] font-medium"
                                  style={{
                                    background: 'var(--accent-soft)',
                                    color: 'var(--accent)',
                                  }}
                                >
                                  当前
                                </span>
                              )}
                            </div>
                            <div
                              className="text-[10px] mt-0.5 truncate flex items-center gap-1.5"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Folder size={10} className="shrink-0" />
                              <span className="font-mono truncate">
                                {ws.instanceRel === '.' ? '根 llmanspec/' : ws.instanceRel}
                              </span>
                              <span>·</span>
                              <span>{ws.specCount} 份规格</span>
                            </div>
                          </div>
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              background: ws.protected ? 'var(--amber-soft)' : 'var(--green-soft)',
                              color: ws.protected ? 'var(--amber)' : 'var(--green)',
                            }}
                          >
                            {ws.protected ? '写保护' : '可直写'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div
                className="flex-1 flex items-center justify-center p-4 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                暂无已记录项目，可在下方添加本地工作区目录
              </div>
            )}
          </div>
        </div>

        <div
          className="px-3 py-2 border-t"
          style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
        >
          {addingDir ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  ref={dirInputRef}
                  type="text"
                  value={dirInput}
                  onChange={(e) => {
                    setDirInput(e.target.value);
                    setAddError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSubmitDirectory();
                    } else if (e.key === 'Escape') {
                      e.stopPropagation();
                      closeAddForm();
                    }
                  }}
                  placeholder="输入本地项目路径（含 llmanspec/）..."
                  className="flex-1 rounded-md border px-2 py-1 font-mono text-[11px] outline-none"
                  style={{
                    borderColor: 'var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--ink)',
                  }}
                />
                <button
                  type="button"
                  disabled={submittingDir}
                  onClick={() => void handleSubmitDirectory()}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--ink)', color: '#ffffff' }}
                >
                  {submittingDir ? '添加中...' : '打开'}
                </button>
                <button
                  type="button"
                  onClick={closeAddForm}
                  className="rounded-md px-2 py-1 text-[11px] hover:bg-black/5 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  取消
                </button>
              </div>
              {addError && (
                <div className="text-[10.5px]" style={{ color: 'var(--red)' }}>
                  {addError}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingDir(true)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium hover:underline cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <FolderPlus size={12} />
              <span>添加本地工作区目录...</span>
            </button>
          )}
        </div>
      </div>
    </AnchoredPopover>
  );
}
