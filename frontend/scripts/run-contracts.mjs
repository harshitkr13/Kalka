import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, '..');
const tsxBin = path.join(frontendDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');

const harnesses = [
  'scripts/verify-public-cms.tsx',
  'scripts/verify-media-assets.tsx',
  'scripts/verify-admin-operations.tsx',
];

for (const harness of harnesses) {
  console.log(`\n=== Running contract harness: ${harness} ===`);
  const result = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : tsxBin,
    process.platform === 'win32' ? ['/c', tsxBin, harness] : [harness],
    {
      cwd: frontendDir,
      stdio: 'inherit',
      env: process.env,
    }
  );
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
