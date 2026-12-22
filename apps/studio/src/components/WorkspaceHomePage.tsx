/**
 * Global Workspace Selector Home Page (`/`, r226).
 * Shown when `llman-sdd studio serve --open` runs outside a workspace directory or when the user
 * navigates to `/` from the workspace switcher. Strictly zero colorful emoji and zero window.prompt.
 */
import type { StudioProjectSummary, WorkspaceItem } from '@llman-sdd/core/studio';
import {
  AlertCircle,
  ArrowRight,
  Folder,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Loader2,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { useStudioStore } from '../store/studioStore.ts';
import { abbreviateWorkspacePath } from './WorkspaceSwitcherPopover.tsx';

function formatRelativeTime(iso: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts) || ts <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${String(Math.floor(diffSec / 60))} 分钟前`;
  if (diffSec < 86400) return `${String(Math.floor(diffSec / 3600))} 小时前`;
  return `${String(Math.floor(diffSec / 86400))} 天前`;
}

export function WorkspaceHomePage() {
  const {
    projects,
    projectTargetsById,
    projectTargetsLoadingId,
    loadProjectTargets,
    openWorkspaceTarget,
    registerAndSwitchWorkspace,
    removeRecentProject,
  } = useStudioStore();

  const [query, setQuery] = useState('');
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);
  const [dirInput, setDirInput] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    if (normalizedQuery === '') return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(normalizedQuery) ||
        p.repoRoot.toLowerCase().includes(normalizedQuery),
    );
  }, [projects, normalizedQuery]);

  useEffect(() => {
    if (!expandedProjectId) return;
    const project = projects.find((p) => p.projectId === expandedProjectId);
    if (!project || project.missing) return;
    if (projectTargetsById[project.projectId] !== undefined) return;
    void loadProjectTargets(project.projectId);
  }, [expandedProjectId, projects, projectTargetsById, loadProjectTargets]);

  const handleOpenProjectPrimary = async (project: StudioProjectSummary): Promise<void> => {
    if (project.missing) return;
    const cached = projectTargetsById[project.projectId] ?? project.targets;
    if (cached && cached.length > 0) {
      void openWorkspaceTarget(cached[0]!);
      return;
    }
    const res = await registerAndSwitchWorkspace(project.repoRoot);
    if (!res.ok) {
      setAddError(res.error ?? '无法打开该工作区');
    }
  };

  const handleAddWorkspace = async (): Promise<void> => {
    const trimmed = dirInput.trim();
    if (trimmed === '') {
      setAddError('请输入包含 llmanspec/ 的本地项目目录路径');
      return;
    }
    setSubmitting(true);
    setAddError(null);
    const res = await registerAndSwitchWorkspace(trimmed);
    setSubmitting(false);
    if (!res.ok) {
      setAddError(res.error ?? '添加工作区失败');
      return;
    }
    setDirInput('');
  };

  const renderTargets = (project: StudioProjectSummary, targets: WorkspaceItem[]) => {
    if (targets.length === 0) {
      return (
        <div className="text-[11px] py-1.5" style={{ color: 'var(--text-muted)' }}>
          未发现 llmanspec/ 工作区实例
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
        {targets.map((ws) => (
          <button
            key={ws.wsKey}
            type="button"
            onClick={() => void openWorkspaceTarget(ws)}
            className="w-full text-left rounded-md border px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-black/[0.03] cursor-pointer"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
          >
            <div className="min-w-0 flex items-center gap-2">
              <GitBranch size={11} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
              <span
                className="font-mono text-[11.5px] font-medium truncate"
                style={{ color: 'var(--ink)' }}
              >
                {ws.branch}
              </span>
              <span
                className="font-mono text-[10px] truncate flex items-center gap-1"
                style={{ color: 'var(--text-muted)' }}
              >
                <Folder size={10} />
                {ws.instanceRel === '.' ? '根目录' : ws.instanceRel}
              </span>
            </div>
            <div className="shrink-0 flex items-center gap-1.5 text-[10px]">
              <span style={{ color: 'var(--text-muted)' }}>{ws.specCount} 规格</span>
              <ArrowRight size={11} style={{ color: 'var(--text-muted)' }} />
            </div>
          </button>
        ))}
      </div>
    );
  };

  return (
    <div
      data-testid="workspace-home-page"
      className="w-full h-full overflow-y-auto px-6 py-12 flex flex-col items-center"
      style={{ background: 'var(--bg)' }}
    >
      <div className="w-full max-w-3xl flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 font-mono text-sm font-bold tracking-tight">
            <span
              className="w-6 h-6 rounded-md inline-flex items-center justify-center"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              <Share2 size={13} />
            </span>
            <span style={{ color: 'var(--ink)' }}>llman-sdd studio</span>
          </div>
          <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
            选择工作区
          </h1>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            从最近打开的项目中进入画布，或在任意包含 llmanspec/ 的项目目录执行{' '}
            <code
              className="font-mono px-1 py-0.5 rounded"
              style={{ background: 'var(--surface-subtle)' }}
            >
              llman-sdd studio serve --open
            </code>{' '}
            自动注册并直达对应工作区。
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            className="studio-island flex items-center gap-2 px-3 py-2"
            style={{ background: 'var(--surface)' }}
          >
            <Search size={13} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选最近项目名或路径..."
              className="w-full bg-transparent outline-none text-xs"
              style={{ color: 'var(--ink)' }}
            />
          </div>

          <div
            className="studio-island flex items-center gap-2 px-3 py-1.5"
            style={{ background: 'var(--surface)' }}
          >
            <FolderPlus size={13} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
            <input
              type="text"
              data-testid="home-add-workspace-input"
              value={dirInput}
              onChange={(e) => {
                setDirInput(e.target.value);
                setAddError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddWorkspace();
                }
              }}
              placeholder="添加本地项目路径（含 llmanspec/）..."
              className="flex-1 min-w-0 bg-transparent outline-none font-mono text-[11.5px]"
              style={{ color: 'var(--ink)' }}
            />
            <button
              type="button"
              data-testid="home-add-workspace-submit"
              disabled={submitting}
              onClick={() => void handleAddWorkspace()}
              className="shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--ink)', color: '#ffffff' }}
            >
              {submitting ? '打开中...' : '打开'}
            </button>
          </div>
        </div>

        {addError && (
          <div
            className="rounded-lg border px-3 py-2 text-xs flex items-center gap-2"
            style={{
              borderColor: 'var(--red)',
              background: 'var(--red-soft)',
              color: 'var(--red)',
            }}
          >
            <AlertCircle size={13} className="shrink-0" />
            <span>{addError}</span>
          </div>
        )}

        {filteredProjects.length === 0 ? (
          <div
            className="studio-island p-8 text-center flex flex-col items-center gap-2 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FolderGit2 size={20} style={{ color: 'var(--text-muted)' }} />
            <div className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>
              {projects.length === 0 ? '尚无最近工作区记录' : '没有匹配的项目'}
            </div>
            <p className="max-w-md" style={{ color: 'var(--text-muted)' }}>
              {projects.length === 0
                ? '可以在上方输入包含 llmanspec/ 的本地项目目录立即打开，或在项目根目录执行 llman-sdd init 后再运行 llman-sdd studio serve --open。'
                : '尝试调整筛选关键词，或直接输入本地项目路径添加。'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredProjects.map((project) => {
              const isExpanded = expandedProjectId === project.projectId;
              const targets = projectTargetsById[project.projectId] ?? project.targets ?? [];
              const isLoading = projectTargetsLoadingId === project.projectId;
              const relTime = formatRelativeTime(project.lastOpenedAt);
              return (
                <div
                  key={project.projectId}
                  data-testid={`home-project-card-${project.projectId}`}
                  className="studio-island p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      disabled={project.missing}
                      onClick={() => void handleOpenProjectPrimary(project)}
                      className="min-w-0 flex-1 text-left cursor-pointer disabled:cursor-not-allowed group"
                    >
                      <div className="flex items-center gap-2">
                        <FolderGit2
                          size={14}
                          className="shrink-0"
                          style={{ color: project.missing ? 'var(--amber)' : 'var(--ink)' }}
                        />
                        <span
                          className="font-mono font-semibold text-sm truncate group-hover:underline"
                          style={{ color: project.missing ? 'var(--text-muted)' : 'var(--ink)' }}
                        >
                          {project.name}
                        </span>
                        {project.missing && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                          >
                            目录失效
                          </span>
                        )}
                      </div>
                      <div
                        className="font-mono text-[10.5px] mt-1 truncate"
                        style={{ color: 'var(--text-muted)' }}
                        title={project.repoRoot}
                      >
                        {abbreviateWorkspacePath(project.repoRoot)}
                      </div>
                    </button>

                    <button
                      type="button"
                      title="从最近列表移除（不删除磁盘文件）"
                      onClick={() => void removeRecentProject(project.projectId)}
                      className="shrink-0 w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span style={{ color: 'var(--text-muted)' }}>
                      {relTime ? `最近打开：${relTime}` : '已注册项目'}
                    </span>
                    {!project.missing && (
                      <button
                        type="button"
                        onClick={() => setExpandedProjectId(isExpanded ? null : project.projectId)}
                        className="font-medium hover:underline cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {isExpanded ? '收起分支与子目录' : '展开分支与子目录'}
                      </button>
                    )}
                  </div>

                  {isExpanded &&
                    (isLoading && targets.length === 0 ? (
                      <div
                        className="flex items-center gap-1.5 text-[11px] pt-2 border-t"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                      >
                        <Loader2 size={12} className="animate-spin" />
                        <span>正在扫描分支与子工作区...</span>
                      </div>
                    ) : (
                      renderTargets(project, targets)
                    ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
