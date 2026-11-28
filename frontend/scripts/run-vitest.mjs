import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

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
