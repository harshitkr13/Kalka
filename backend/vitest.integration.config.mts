import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Isolated Vitest configuration for opt-in local MongoDB integration suites.
 * Never invoked by default `npm test`; requires NODE_ENV=test and a dedicated
 * loopback MONGODB_TEST_URI pointing to a disposable local test database.
 */
export default defineConfig({
  root: rootDir,
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    testTimeout: 20000,
  },
});
