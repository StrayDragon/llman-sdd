/**
 * Loopback security guards for local Studio Hub (studio-web r144).
 * Blocks DNS Rebinding (Host check) and cross-site CSRF writes (Origin + X-Studio-Token).
 * Pure node:crypto + Hono middleware — zero Bun.* APIs.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';

import type { MiddlewareHandler } from 'hono';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function generateStudioToken(): string {
  return randomBytes(24).toString('hex');
}

export function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed === '') return false;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return false;
    return LOOPBACK_HOSTS.has(trimmed.slice(0, closeIdx + 1));
  }
  const hostname = trimmed.split(':')[0] ?? '';
  return LOOPBACK_HOSTS.has(hostname);
}

export function isLoopbackOriginHeader(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Enforces Host/Origin on every request; X-Studio-Token on mutating routes only when auth is enabled.
 * boundHost is the listen address; non-loopback binds allow Host/Origin matching it.
 */
export interface StudioSecurityOptions {
  authEnabled: boolean;
  expectedToken: string;
  boundHost: string;
}

function isWildcardBind(host: string): boolean {
  return host === '0.0.0.0' || host === '::' || host === '[::]';
}

function hasHostHeader(header: string | undefined): boolean {
  return header !== undefined && header.trim() !== '';
}

function hasOrigin(originHeader: string | undefined): boolean {
  if (originHeader === undefined || originHeader.trim() === '') return false;
  try {
    const parsed = new URL(originHeader);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function hostHeaderMatches(header: string | undefined, host: string): boolean {
  if (header === undefined) return false;
  const trimmed = header.trim().toLowerCase();
  const hostname = trimmed.startsWith('[')
    ? trimmed.slice(0, trimmed.indexOf(']') + 1)
    : (trimmed.split(':')[0] ?? '');
  return hostname === host;
}

function originMatches(originHeader: string | undefined, host: string): boolean {
  if (originHeader === undefined) return true;
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.hostname.toLowerCase() === host;
  } catch {
    return false;
  }
}

export function createLoopbackSecurityMiddleware(opts: StudioSecurityOptions): MiddlewareHandler {
  const boundHost = opts.boundHost.toLowerCase();
  const wildcardBind = isWildcardBind(boundHost);
  return async (c, next) => {
    const host = c.req.header('host');
    const hostOk =
      isLoopbackHostHeader(host) ||
      hostHeaderMatches(host, boundHost) ||
      (wildcardBind === true && hasHostHeader(host));
    if (!hostOk) {
      return c.json({ error: 'forbidden: non-loopback Host header rejected' }, 403);
    }

    if (MUTATING_METHODS.has(c.req.method.toUpperCase())) {
      const origin = c.req.header('origin');
      const originOk =
        isLoopbackOriginHeader(origin) ||
        originMatches(origin, boundHost) ||
        (wildcardBind === true && hasOrigin(origin));
      if (!originOk) {
        return c.json({ error: 'forbidden: non-loopback Origin header rejected' }, 403);
      }
      if (opts.authEnabled) {
        const provided = c.req.header('x-studio-token') ?? c.req.query('token') ?? '';
        if (provided === '' || !tokensEqual(provided, opts.expectedToken)) {
          return c.json({ error: 'forbidden: missing or invalid X-Studio-Token' }, 403);
        }
      }
    }

    await next();
  };
}
