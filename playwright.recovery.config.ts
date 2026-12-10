import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:39154';
const projectId = 'demo-foundly';

if (process.env.GCLOUD_PROJECT !== projectId ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') {
  throw new Error('Start local demo emulators with bun run test:e2e:recovery.');
}

export default defineConfig({
  testDir: './tests/browser',
  testMatch: 'recovery.spec.ts',
  outputDir: './build/playwright-recovery-results',
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  use: {
    baseURL: origin,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'bun run dev',
    url: origin + '/api/health',
    timeout: 60_000,
    env: {
      NODE_ENV: 'development',
      DISABLE_HMR: 'true',
      HOST: '127.0.0.1',
      PORT: new URL(origin).port,
      FIREBASE_PROJECT_ID: projectId,
      FIREBASE_DATABASE_ID: '(default)',
      FIREBASE_STORAGE_BUCKET: projectId + '.appspot.com',
      STORAGE_EMULATOR_HOST: 'http://127.0.0.1:9199',
      VITE_FIREBASE_EMULATORS: 'true',
      VITE_FIREBASE_PROJECT_ID: projectId,
      VITE_FIRESTORE_DATABASE_ID: '(default)',
      GEMINI_API_KEY: '',
    },
  },
});
