import { defineConfig, devices } from '@playwright/test';

// T12.1: end-to-end tests against the production build: the bundled API serving the built web app,
// on a separate database (E2E_DATABASE_URL, reset by global-setup.ts). Build first:
//   pnpm -r --if-present build && pnpm e2e

const PORT = Number(process.env.E2E_PORT ?? 4100);
export const BASE_URL = `http://localhost:${PORT}`;
const databaseUrl =
  process.env.E2E_DATABASE_URL ??
  'postgresql://mathscript:mathscript@localhost:5432/mathscript_e2e';

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } }
      : {}),
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node --enable-source-maps apps/api/dist/server.js',
    cwd: '..',
    url: `${BASE_URL}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      NODE_ENV: 'test',
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATABASE_URL: databaseUrl,
      APP_ORIGIN: BASE_URL,
      WEB_DIST_DIR: 'apps/web/dist',
      LOG_LEVEL: 'warn',
    },
  },
});
