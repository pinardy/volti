import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4173);

/** Browser tests against the production build in dist: run `npm run build` first. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  timeout: 45_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${port}/`, viewport: { width: 820, height: 1180 }, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true, trace: 'off' },
  // Waits for the server to be gone at the end: Vite refuses to start a second one, so another run straight after would fail.
  webServer: { command: `node node_modules/vite/bin/vite.js preview --port ${port} --strictPort --bypass-lock`, port, reuseExistingServer: false, gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 } },
});
