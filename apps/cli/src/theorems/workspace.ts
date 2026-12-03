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
import { toInstanceRelativePosixPath } from './paths.ts';

export interface LoadedTheoremWorkspace {
  directory: string;
  directoryExists: boolean;
  validation: TheoremValidationResult;
  theorems: TheoremEntry[];
  legacyFiles: string[];
  capability: LockCapability;
  diagnosis: Diagnosis;
  lockStrengthByFile: Record<string, 'strong' | 'weak' | 'none'>;
}

export interface LoadOptions {
  io: CliIo;
  root: string;
  run: CommandRunner;
  platform: TheoremPlatform;
  sid?: string;
  modeOf?: (file: string) => number | null;
  capabilitySupported?: boolean;
  untrackedFiles?: readonly string[];
}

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
      filePath: toInstanceRelativePosixPath(options.root, file),
      content: options.io.readText(file),
    })),
  );
  validation.legacyFiles = legacyFiles.map((file) =>
    toInstanceRelativePosixPath(options.root, file),
  );

  const lockStrengthByFile: Record<string, 'strong' | 'weak' | 'none'> = {};
  for (const file of files) {
    const rel = toInstanceRelativePosixPath(options.root, file);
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
