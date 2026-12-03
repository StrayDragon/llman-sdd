#!/usr/bin/env bun
/** Remove build artifacts. */
import { rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
rmSync(join(root, 'apps', 'cli', 'dist'), { recursive: true, force: true });
rmSync(join(root, 'apps', 'cli', 'studio-dist'), { recursive: true, force: true });
