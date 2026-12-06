import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// On Windows, invoking vitest from a lowercase drive path (e.g. c:\...) causes
// Vite 8 to double-load vitest under both c:/ and C:/ module IDs, leaving worker
// runner state undefined. Canonicalizing the working directory via realpathSync.native
// prevents path-casing mismatches across cmd.exe, PowerShell, and POSIX CI runners.
const canonicalCwd = fs.realpathSync.native(process.cwd());
const vitestEntrypoint = path.join(canonicalCwd, 'node_modules', 'vitest', 'vitest.mjs');
const args = process.argv.slice(2);

const result = spawnSync(process.execPath, [vitestEntrypoint, ...args], {
  cwd: canonicalCwd,
  stdio: 'inherit',
  env: process.env,
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
