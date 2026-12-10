import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './tests/browser',
  testMatch: 'navigation.spec.ts',
  outputDir: './build/playwright-results',
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: origin,
    serviceWorkers: 'block',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'bun run preview --host 127.0.0.1 --port 4173 --strictPort',
    url: origin,
  },
});
