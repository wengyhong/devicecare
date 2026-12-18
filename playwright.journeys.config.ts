import { defineConfig } from '@playwright/test';
import {
  loadJourneyConfiguration,
  journeyApiOrigin,
  journeyWebOrigin,
} from './apps/api/test/journeys/journey-configuration.js';

const configuration = loadJourneyConfiguration(process.cwd());
export default defineConfig({
  testDir: './tests/journeys',
  testMatch: '**/*.journey.spec.ts',
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 120000,
  expect: { timeout: 15000 },
  reporter: 'list',
  outputDir: 'test-results/journeys',
  globalSetup: './tests/journeys/global-setup.ts',
  globalTeardown: './tests/journeys/global-teardown.ts',
  use: {
    baseURL: journeyWebOrigin,
    browserName: 'chromium',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  webServer: [
    {
      command: 'npm run journey:server -w @devicecare/api',
      url: `${journeyApiOrigin}/api/health`,
      reuseExistingServer: false,
      timeout: 60000,
    },
    {
      command: 'npm run dev -w @devicecare/web -- --port 5175 --strictPort',
      url: journeyWebOrigin,
      reuseExistingServer: false,
      env: {
        VITE_API_URL: journeyApiOrigin,
        VITE_SUPABASE_URL: configuration.supabaseUrl,
        VITE_SUPABASE_PUBLISHABLE_KEY: configuration.publishableKey,
      },
    },
  ],
});
