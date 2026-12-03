// Repo-local capability naming gate (monorepo-architecture @req:r204):
// flat <domain>-<subject> ids with a registered domain prefix and no catch-all words.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { assignSpecIds } from '@llman-sdd/core';

export const CAPABILITY_DOMAIN_PREFIXES = [
  'spec',
  'change',
  'cli',
  'init',
  'skills',
  'studio',
  'theorem',
  'config',
  'scope',
  'review',
  'eval',
  'monorepo',
] as const;

export const FORBIDDEN_CAPABILITY_NAMES = [
  'validation',
  'utils',
  'misc',
  'common',
  'helpers',
  'core',
  'cli',
  'completion',
] as const;

export const FORBIDDEN_CAPABILITY_SUBJECTS = [
  'utils',
  'misc',
  'common',
  'helpers',
  'core',
] as const;

export interface CapabilityNamingViolation {
  id: string;
  reason: string;
}

const TWO_SEGMENT_KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/u;

/** Null when the capability id satisfies the repo DDD naming contract. */
export function capabilityNamingReason(id: string): string | null {
  if ((FORBIDDEN_CAPABILITY_NAMES as readonly string[]).includes(id)) {
    return 'forbidden catch-all capability name';
  }
  if (!TWO_SEGMENT_KEBAB.test(id)) {
    return 'must use at least two lowercase kebab-case segments (<domain>-<subject>)';
  }
  const segments = id.split('-');
  const domain = segments[0]!;
  if (!(CAPABILITY_DOMAIN_PREFIXES as readonly string[]).includes(domain)) {
    return `unregistered domain prefix "${domain}" (allowed: ${CAPABILITY_DOMAIN_PREFIXES.join(', ')})`;
  }
  const subject = segments.slice(1);
  if (
    subject.every((segment) =>
      (FORBIDDEN_CAPABILITY_SUBJECTS as readonly string[]).includes(segment),
    )
  ) {
    return `subject "${subject.join('-')}" is a topic-free catch-all word`;
  }
  return null;
}

export function validateCapabilityIds(ids: readonly string[]): CapabilityNamingViolation[] {
  const violations: CapabilityNamingViolation[] = [];
  for (const id of ids) {
    const reason = capabilityNamingReason(id);
    if (reason !== null) violations.push({ id, reason });
  }
  return violations;
}

/** Discover every .feature specId under a specs root, mirroring CLI assignment. */
export function collectRepoCapabilityIds(specsDir: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.feature')) files.push(full);
    }
  };
  walk(specsDir);
  const entries: { fileName: string; specId?: string }[] = files
    .toSorted()
    .map((fileName) => ({ fileName }));
  assignSpecIds(entries, specsDir);
  return entries.map((entry) => entry.specId ?? '');
}
