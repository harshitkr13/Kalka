import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PORT || 3000);
const apiPort = Number(process.env.E2E_API_PORT || 5000);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: `node e2e/mock-api-server.mjs`,
      port: apiPort,
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        ...process.env,
        E2E_API_PORT: String(apiPort),
      },
    },
    {
      command: `npm run start -- -p ${port} -H 127.0.0.1`,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 60000,
      env: {
        ...process.env,
        INTERNAL_API_URL: `http://127.0.0.1:${apiPort}/api`,
        NEXT_PUBLIC_API_URL: `http://localhost:${apiPort}/api`,
      },
    },
  ],
});
