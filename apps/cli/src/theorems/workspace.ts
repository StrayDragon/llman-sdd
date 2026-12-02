// Workspace loader for Human Theorems (validation r161/r189).
//
// The only place that reads theorem files from disk in the CLI: it walks the
// directory through the core discovery port, validates the set purely, then
// inspects each file's native lock strength. Commands consume the result.
import { join } from 'node:path';

import {
  THEOREMS_DIR_REL,
  discoverTheoremFiles,
  findLegacyTheoremFiles,
  validateTheoremSet,
  type TheoremEntry,
  type TheoremValidationResult,
} from '@llman-sdd/core';

import { type CliIo } from '../io.ts';
import { diagnoseTheoremWorkspace, type Diagnosis } from './diagnose.ts';
import {
  inspectLock,
  probeLockCapability,
  type CommandRunner,
  type LockCapability,
  type TheoremPlatform,
} from './os-lock.ts';

export interface LoadedTheoremWorkspace {
  // Absolute directory path.
  directory: string;
  directoryExists: boolean;
  validation: TheoremValidationResult;
  theorems: TheoremEntry[];
  legacyFiles: string[];
  capability: LockCapability;
  diagnosis: Diagnosis;
  // Instance-relative path -> lock strength.
  lockStrengthByFile: Record<string, 'strong' | 'weak' | 'none'>;
}

export interface LoadOptions {
  io: CliIo;
  root: string;
  run: CommandRunner;
  platform: TheoremPlatform;
  sid?: string;
  // File mode reader for the explicit read-only fallback (S3). Absent means the
  // weak fallback is not detectable and only strong evidence counts.
  modeOf?: (file: string) => number | null;
  // True when the caller already holds an explicit weak fallback approval.
  capabilitySupported?: boolean;
  // Files git reports as untracked (S5 signal).
  untrackedFiles?: readonly string[];
}

// Instance-relative POSIX path for an absolute file path.
function relPath(root: string, absolute: string): string {
  const normalizedRoot = root.replace(/\\/gu, '/').replace(/\/+$/u, '');
  const normalized = absolute.replace(/\\/gu, '/');
  return normalized.startsWith(`${normalizedRoot}/`)
    ? normalized.slice(normalizedRoot.length + 1)
    : normalized;
}

// Read and classify the whole theorem workspace in one pass.
export function loadTheoremWorkspace(options: LoadOptions): LoadedTheoremWorkspace {
  const directory = join(options.root, THEOREMS_DIR_REL);
  const directoryExists = options.io.exists(directory);
  const capability =
    options.capabilitySupported === undefined
      ? probeLockCapability(options.platform, options.run, directory)
      : {
          supported: options.capabilitySupported,
          platform: options.platform,
          mechanism: 'explicit',
        };

  const files = directoryExists ? discoverTheoremFiles(directory, options.io) : [];
  const legacyFiles = directoryExists ? findLegacyTheoremFiles(directory, options.io) : [];
  const validation = validateTheoremSet(
    files.map((file) => ({
      filePath: relPath(options.root, file),
      content: options.io.readText(file),
    })),
  );
  validation.legacyFiles = legacyFiles.map((file) => relPath(options.root, file));

  const lockStrengthByFile: Record<string, 'strong' | 'weak' | 'none'> = {};
  for (const file of files) {
    const rel = relPath(options.root, file);
    lockStrengthByFile[rel] = inspectLock(file, {
      platform: options.platform,
      run: options.run,
      ...(options.sid !== undefined ? { sid: options.sid } : {}),
      ...(options.modeOf !== undefined ? { modeOf: options.modeOf } : {}),
    });
  }

  const untracked = new Set(options.untrackedFiles ?? []);
  const diagnosis = diagnoseTheoremWorkspace({
    directoryExists,
    validation,
    legacyFiles: validation.legacyFiles,
    files: validation.theorems.map((theorem) => ({
      filePath: theorem.filePath,
      strength: lockStrengthByFile[theorem.filePath] ?? 'none',
      untracked: untracked.has(theorem.filePath),
    })),
    capabilitySupported: capability.supported,
  });

  return {
    directory,
    directoryExists,
    validation,
    theorems: validation.theorems,
    legacyFiles: validation.legacyFiles,
    capability,
    diagnosis,
    lockStrengthByFile,
  };
}
