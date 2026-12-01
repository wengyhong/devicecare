import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5174',
    browserName: 'chromium',
  },
  webServer: {
    command:
      'npm run dev --workspace @devicecare/web -- --port 5174 --strictPort',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    env: {
      VITE_API_URL: 'http://127.0.0.1:3002',
      VITE_SUPABASE_URL: 'https://devicecaretest.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fictional_browser_tests',
    },
  },
});
