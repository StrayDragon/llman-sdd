/**
 * On-demand single-instance Hub registry (~/.llman-sdd/studio-hub.json) with /api/health probing,
 * zombie-lock self-healing (studio-web r144), and recent workspaces registry
 * (~/.llman-sdd/studio-workspaces.json, r226). Dual-runtime safe (node:fs + node:os + fetch).
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import {
  emptyRecentWorkspacesFile,
  healthResponseSchema,
  hubInfoSchema,
  recentWorkspacesFileSchema,
  registerWorkspaceResponseSchema,
  removeRecentWorkspace,
  upsertRecentWorkspace,
  type HealthResponse,
  type HubInfo,
  type RecentWorkspacesFile,
  type RegisterWorkspaceResponse,
} from '@llman-sdd/core';

let tmpCounter = 0;

export function isLoopbackHost(host: string): boolean {
  const norm = host.trim().toLowerCase();
  return norm === '127.0.0.1' || norm === 'localhost' || norm === '::1';
}

export function formatLoopbackUrl(host: string, port: number): string {
  const hostPart = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${hostPart}:${String(port)}`;
}

/**
 * Resolve a reachable browser/CLI URL for a Hub bound to the given host.
 * Maps wildcard bind addresses (0.0.0.0 / ::) to loopback while leaving explicit hosts intact.
 */
export function formatConnectUrl(host: string, port: number): string {
  const norm = host.trim().toLowerCase();
  if (norm === '0.0.0.0') return formatLoopbackUrl('127.0.0.1', port);
  if (norm === '::' || norm === '[::]') return formatLoopbackUrl('::1', port);
  return formatLoopbackUrl(host, port);
}

export function defaultHubFilePath(): string {
  return join(homedir(), '.llman-sdd', 'studio-hub.json');
}

export function defaultRecentWorkspacesFilePath(): string {
  return join(homedir(), '.llman-sdd', 'studio-workspaces.json');
}

export function canonicalizeFsPath(rawPath: string): string {
  const abs = resolve(rawPath);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

export function readHubInfoFile(hubFilePath: string): HubInfo | null {
  if (!existsSync(hubFilePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(hubFilePath, 'utf8')) as unknown;
    const parsed = hubInfoSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeHubInfoFile(hubFilePath: string, info: HubInfo): void {
  const checked = hubInfoSchema.parse(info);
  mkdirSync(dirname(hubFilePath), { recursive: true });
  tmpCounter += 1;
  const tmpPath = `${hubFilePath}.tmp.${String(process.pid)}.${String(tmpCounter)}`;
  writeFileSync(tmpPath, `${JSON.stringify(checked, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, hubFilePath);
}

export function removeHubInfoFile(hubFilePath: string): void {
  if (existsSync(hubFilePath)) {
    rmSync(hubFilePath, { force: true });
  }
}

export function readRecentWorkspacesFile(
  filePath = defaultRecentWorkspacesFilePath(),
): RecentWorkspacesFile {
  if (!existsSync(filePath)) return emptyRecentWorkspacesFile();
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    const parsed = recentWorkspacesFileSchema.safeParse(raw);
    return parsed.success ? parsed.data : emptyRecentWorkspacesFile();
  } catch {
    return emptyRecentWorkspacesFile();
  }
}

export function writeRecentWorkspacesFile(filePath: string, data: RecentWorkspacesFile): void {
  const checked = recentWorkspacesFileSchema.parse(data);
  mkdirSync(dirname(filePath), { recursive: true });
  tmpCounter += 1;
  const tmpPath = `${filePath}.tmp.${String(process.pid)}.${String(tmpCounter)}`;
  writeFileSync(tmpPath, `${JSON.stringify(checked, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, filePath);
}

export function recordRecentWorkspaceToFile(
  filePath: string,
  repoRootPath: string,
  nowIso = new Date().toISOString(),
): RecentWorkspacesFile {
  const existing = readRecentWorkspacesFile(filePath);
  const canonical = canonicalizeFsPath(repoRootPath);
  const next: RecentWorkspacesFile = {
    recent: upsertRecentWorkspace(existing.recent, canonical, nowIso),
  };
  writeRecentWorkspacesFile(filePath, next);
  return next;
}

export function removeRecentWorkspaceFromFile(
  filePath: string,
  pathOrProjectId: string,
): RecentWorkspacesFile {
  const existing = readRecentWorkspacesFile(filePath);
  const next: RecentWorkspacesFile = {
    recent: removeRecentWorkspace(existing.recent, pathOrProjectId),
  };
  writeRecentWorkspacesFile(filePath, next);
  return next;
}

export async function probeHubHealth(
  host: string,
  port: number,
  timeoutMs = 1500,
): Promise<HealthResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${formatConnectUrl(host, port)}/api/health`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as unknown;
    const parsed = healthResponseSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type RegisterLiveHubResult =
  | { ok: true; data: RegisterWorkspaceResponse }
  | { ok: false; error: string };

function registerFailureDetail(status: number, raw: unknown): string {
  if (status === 401 || status === 403) return '身份校验或请求来源校验未通过';
  const message = typeof raw === 'string' ? raw.trim() : '';
  if (message !== '' && /^[\u3400-\u9fff]/u.test(message)) return message;
  if (status === 400) return '目录参数无效或不是有效的 llman-sdd 工作区';
  if (status === 404) return '运行中的 Studio Hub 未提供工作区注册接口';
  return `运行中的 Studio Hub 返回错误（HTTP ${String(status)}）`;
}

export async function registerWorkspaceOnLiveHub(
  info: HubInfo,
  directory: string,
  timeoutMs = 4000,
): Promise<RegisterLiveHubResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (info.token !== undefined) {
      headers['x-studio-token'] = info.token;
    }
    const res = await fetch(`${formatConnectUrl(info.host, info.port)}/api/workspaces`, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({ directory }),
    });
    const json = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const raw =
        json && typeof json === 'object' && 'error' in json && typeof json.error === 'string'
          ? json.error
          : undefined;
      return {
        ok: false,
        error: `无法向运行中的 Studio Hub 注册工作区：${registerFailureDetail(res.status, raw)}`,
      };
    }
    const parsed = registerWorkspaceResponseSchema.safeParse(json);
    if (!parsed.success) {
      return {
        ok: false,
        error: '无法向运行中的 Studio Hub 注册工作区：返回了无效的工作区响应',
      };
    }
    return { ok: true, data: parsed.data };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error && error.name === 'AbortError'
          ? '无法向运行中的 Studio Hub 注册工作区：请求超时'
          : '无法向运行中的 Studio Hub 注册工作区：无法连接到该 Hub',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Inspect studio-hub.json, probe live health, and automatically clean up stale/zombie lock files.
 */
export async function resolveLiveHub(
  hubFilePath = defaultHubFilePath(),
): Promise<{ info: HubInfo; health: HealthResponse } | null> {
  const info = readHubInfoFile(hubFilePath);
  if (!info) {
    removeHubInfoFile(hubFilePath);
    return null;
  }
  const health = await probeHubHealth(info.host, info.port);
  if (!health || health.pid !== info.pid) {
    removeHubInfoFile(hubFilePath);
    return null;
  }
  return { info, health };
}
