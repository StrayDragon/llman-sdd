/**
 * SSOT registry for `llman-sdd`-managed `llmanspec/<subdir>/AGENTS.md` injection
 * surfaces (init-templates r216). Pure domain logic: all filesystem and template
 * effects are injected via FsPort / TemplateIo (`core-zero-io`).
 */
import { resolveModules, type ResolvedModules } from '../config/modules.ts';
import type { SddConfig } from '../config/schema.ts';
import { localeFallbacks } from '../locale.ts';
import { renderTemplate } from '../templates/engine.ts';
import {
  buildTemplateVars,
  loadLocaleResource,
  loadUnitRegistry,
  type TemplateIo,
} from '../templates/skills.ts';
import { type FsPort } from '../util/fsPort.ts';
import { updateFileWithMarkers } from './markers.ts';

export type ManagedSubdirId = 'specs' | 'changes' | 'changes_deferred' | 'glossary' | 'theorems';

export interface ManagedSubdirAgentSpec {
  readonly id: ManagedSubdirId;
  /** Instance-root-relative directory path (forward slashes). */
  readonly dirRel: string;
  /** Instance-root-relative target AGENTS.md path. */
  readonly agentsPathRel: string;
  /** Template path relative to `packages/core/templates/<locale>/`. */
  readonly templateRel: string;
  /** `always`: init creates dir and writes AGENTS.md; `when-exists`: only when dir exists or forced. */
  readonly createMode: 'always' | 'when-exists';
  /** When true, read-only / locked directory write failures warn and skip instead of throwing. */
  readonly tolerateReadOnly: boolean;
}

/**
 * Single source of truth for every `llman-sdd`-managed `llmanspec/` subdirectory
 * AGENTS.md injection surface. Unit parity tests enforce that every entry has a
 * built-in template, marker-block idempotency, and portable non-tombstone guidance.
 */
export const MANAGED_SUBDIR_AGENTS: readonly ManagedSubdirAgentSpec[] = [
  {
    id: 'specs',
    dirRel: 'llmanspec/specs',
    agentsPathRel: 'llmanspec/specs/AGENTS.md',
    templateRel: 'subdir-agents/specs.md',
    createMode: 'always',
    tolerateReadOnly: false,
  },
  {
    id: 'changes',
    dirRel: 'llmanspec/changes',
    agentsPathRel: 'llmanspec/changes/AGENTS.md',
    templateRel: 'subdir-agents/changes.md',
    createMode: 'always',
    tolerateReadOnly: false,
  },
  {
    id: 'changes_deferred',
    dirRel: 'llmanspec/changes_deferred',
    agentsPathRel: 'llmanspec/changes_deferred/AGENTS.md',
    templateRel: 'subdir-agents/changes_deferred.md',
    createMode: 'when-exists',
    tolerateReadOnly: false,
  },
  {
    id: 'glossary',
    dirRel: 'llmanspec/glossary',
    agentsPathRel: 'llmanspec/glossary/AGENTS.md',
    templateRel: 'subdir-agents/glossary.md',
    createMode: 'when-exists',
    tolerateReadOnly: false,
  },
  {
    id: 'theorems',
    dirRel: 'llmanspec/theorems',
    agentsPathRel: 'llmanspec/theorems/AGENTS.md',
    templateRel: 'subdir-agents/theorems.md',
    createMode: 'when-exists',
    tolerateReadOnly: true,
  },
] as const;

export function findManagedSubdirAgent(id: ManagedSubdirId): ManagedSubdirAgentSpec {
  const found = MANAGED_SUBDIR_AGENTS.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(`unknown managed subdir agent id: ${id}`);
  }
  return found;
}

export type SubdirAgentIo = Pick<FsPort, 'exists' | 'readText' | 'writeText' | 'mkdirp'> &
  Partial<Pick<FsPort, 'isDirectory'>>;

export type SubdirAgentSyncStatus =
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'skipped-absent'
  | 'skipped-readonly'
  | 'skipped-disabled';

export interface SubdirAgentSyncOutcome {
  id: ManagedSubdirId;
  path: string;
  status: SubdirAgentSyncStatus;
  warning?: string;
}

function isDirPresent(io: SubdirAgentIo, dirRel: string): boolean {
  if (!io.exists(dirRel)) return false;
  if (io.isDirectory !== undefined) return io.isDirectory(dirRel);
  return true;
}

function isPermissionOrReadOnlyError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /\b(EACCES|EPERM|EROFS|permission denied|read-only|operation not permitted)\b/iu.test(
    message,
  );
}

/** Render the managed-block body for one controlled subdir AGENTS.md. */
export function renderManagedSubdirAgentBody(
  templates: TemplateIo,
  templatesRoot: string,
  config: SddConfig,
  version: string,
  spec: ManagedSubdirAgentSpec,
): string {
  const vars = buildTemplateVars(config, version);
  const locales = localeFallbacks(config.locale);
  const raw = loadLocaleResource(templates, templatesRoot, locales, spec.templateRel);
  if (raw === null) {
    throw new Error(
      `template resource missing: ${spec.templateRel} (locales tried: ${locales.join(', ')})`,
    );
  }
  return renderTemplate(raw, loadUnitRegistry(templates, templatesRoot, locales), vars);
}

/** Idempotently create or refresh the managed block of one controlled subdir AGENTS.md. */
export function syncManagedSubdirAgent(
  io: SubdirAgentIo,
  templates: TemplateIo,
  templatesRoot: string,
  config: SddConfig,
  version: string,
  spec: ManagedSubdirAgentSpec,
  opts: {
    forceCreate?: boolean;
    modules?: ResolvedModules;
    onWarning?: (message: string) => void;
  } = {},
): SubdirAgentSyncOutcome {
  const modules = opts.modules ?? resolveModules(config);
  const surfaceId = spec.id === 'changes_deferred' ? 'changes' : spec.id;
  if (!modules[surfaceId]) {
    return { id: spec.id, path: spec.agentsPathRel, status: 'skipped-disabled' };
  }
  const enabledCreate = (spec.id === 'theorems' || spec.id === 'glossary') && modules[spec.id];
  const shouldCreate = spec.createMode === 'always' || opts.forceCreate === true || enabledCreate;
  if (!shouldCreate && !isDirPresent(io, spec.dirRel)) {
    return { id: spec.id, path: spec.agentsPathRel, status: 'skipped-absent' };
  }

  const body = renderManagedSubdirAgentBody(templates, templatesRoot, config, version, spec);

  try {
    if (shouldCreate) io.mkdirp(spec.dirRel);
    const existed = io.exists(spec.agentsPathRel);
    const before = existed ? io.readText(spec.agentsPathRel) : '';
    const next = updateFileWithMarkers(before, body);
    if (existed && next === before) {
      return { id: spec.id, path: spec.agentsPathRel, status: 'unchanged' };
    }
    io.writeText(spec.agentsPathRel, next);
    return {
      id: spec.id,
      path: spec.agentsPathRel,
      status: existed ? 'updated' : 'created',
    };
  } catch (error) {
    if (spec.tolerateReadOnly && isPermissionOrReadOnlyError(error)) {
      const reason = error instanceof Error ? error.message : String(error);
      const warning = `WARNING: skipped ${spec.agentsPathRel} (read-only or locked directory: ${reason})`;
      opts.onWarning?.(warning);
      return {
        id: spec.id,
        path: spec.agentsPathRel,
        status: 'skipped-readonly',
        warning,
      };
    }
    throw error;
  }
}

/** Sync every registered controlled subdir AGENTS.md for an instance root. */
export function syncAllManagedSubdirAgents(
  io: SubdirAgentIo,
  templates: TemplateIo,
  templatesRoot: string,
  config: SddConfig,
  version: string,
  onWarning?: (message: string) => void,
): SubdirAgentSyncOutcome[] {
  const baseOpts = onWarning !== undefined ? { onWarning } : {};
  const opts = { ...baseOpts, modules: resolveModules(config) };
  return MANAGED_SUBDIR_AGENTS.map((spec) =>
    syncManagedSubdirAgent(io, templates, templatesRoot, config, version, spec, opts),
  );
}
