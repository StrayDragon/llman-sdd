/**
 * Optional module configuration (config-modules capability): the single
 * registry of switchable llmanspec surfaces plus the pure resolver from
 * `SddConfig` to the enabled-module set. Pure — no filesystem, clock, or
 * process access; derived surfaces (studio, changes_deferred, harness,
 * autopilot skill) are computed by consumers from these switches.
 */
import type { SddConfig } from './schema.ts';

export const MODULE_SURFACE_IDS = ['specs', 'changes', 'glossary', 'theorems'] as const;

export type ModuleSurfaceId = (typeof MODULE_SURFACE_IDS)[number];

export type ResolvedModules = Record<ModuleSurfaceId, boolean>;

export interface ModuleSurfaceSpec {
  readonly id: ModuleSurfaceId;
  /** Instance-root-relative directory of this surface (forward slashes). */
  readonly dirRel: string;
  /** Managed subdir AGENTS id (`init/subdirAgents.ts`), when applicable. */
  readonly subdirAgentId: ModuleSurfaceId;
  /** Skill packages this surface enables (`review` is always installed). */
  readonly skillNames: readonly string[];
}

/** SSOT registry: every switchable surface and what it derives. */
export const MODULE_SURFACE_REGISTRY: readonly ModuleSurfaceSpec[] = [
  {
    id: 'specs',
    dirRel: 'llmanspec/specs',
    subdirAgentId: 'specs',
    skillNames: ['llman-sdd-specs', 'llman-sdd-studio'],
  },
  {
    id: 'changes',
    dirRel: 'llmanspec/changes',
    subdirAgentId: 'changes',
    skillNames: ['llman-sdd-change', 'llman-sdd-autopilot'],
  },
  {
    id: 'glossary',
    dirRel: 'llmanspec/glossary',
    subdirAgentId: 'glossary',
    skillNames: [],
  },
  {
    id: 'theorems',
    dirRel: 'llmanspec/theorems',
    subdirAgentId: 'theorems',
    skillNames: [],
  },
];

export function findModuleSurface(id: ModuleSurfaceId): ModuleSurfaceSpec {
  const found = MODULE_SURFACE_REGISTRY.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`unknown module surface id: ${id}`);
  return found;
}

/**
 * Resolve the effective module switches. Absent section, absent config, or
 * undeclared surface all default to enabled — existing projects keep their
 * exact current behaviour; only an explicit `false` disables a surface.
 */
export function resolveModules(config: SddConfig | null | undefined): ResolvedModules {
  const modules = config?.modules;
  return {
    specs: modules?.specs !== false,
    changes: modules?.changes !== false,
    glossary: modules?.glossary !== false,
    theorems: modules?.theorems !== false,
  };
}

export function isModuleEnabled(modules: ResolvedModules, id: ModuleSurfaceId): boolean {
  return modules[id];
}

export function enabledModuleIds(modules: ResolvedModules): ModuleSurfaceId[] {
  return MODULE_SURFACE_IDS.filter((id) => modules[id]);
}

export function disabledModuleIds(modules: ResolvedModules): ModuleSurfaceId[] {
  return MODULE_SURFACE_IDS.filter((id) => !modules[id]);
}

/** Surface-derived skill packages (excluding the always-installed review). */
export function surfaceSkillNames(modules: ResolvedModules): string[] {
  const names: string[] = [];
  for (const spec of MODULE_SURFACE_REGISTRY) {
    if (modules[spec.id]) names.push(...spec.skillNames);
  }
  return names;
}
