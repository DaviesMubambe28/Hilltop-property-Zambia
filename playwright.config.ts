
import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

const configuredExecutable =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();

const linuxChromiumPath = '/usr/bin/chromium';
const playwrightPort = process.env.PLAYWRIGHT_PORT?.trim() || '4173';
const playwrightBaseUrl = `http://127.0.0.1:${playwrightPort}`;

if (configuredExecutable && !existsSync(configuredExecutable)) {
  throw new Error(
    'PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH does not point to an existing file.'
  );
}

const chromiumExecutable =
  configuredExecutable ||
  (
    process.platform === 'linux' &&
    existsSync(linuxChromiumPath)
      ? linuxChromiumPath
      : undefined
  );

export default defineConfig({
  testDir: './e2e',

  outputDir: './work/reconstruction/public-results',

  workers: 1,

  webServer: {
    command:
      `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${playwrightPort} --strictPort`,

    url: playwrightBaseUrl,

    reuseExistingServer:
      process.env.PLAYWRIGHT_REUSE_EXISTING_SERVER === 'true',

    timeout: 120000,

    env: {
      VITE_SUPABASE_URL: 'not-configured',
      VITE_SUPABASE_ANON_KEY: 'not-configured',
      VITE_SITE_URL: playwrightBaseUrl,
      VITE_GA_MEASUREMENT_ID: '',
      VITE_WHATSAPP_NUMBER: '',
    },
  },

  use: {
    baseURL: playwrightBaseUrl,

    trace: 'retain-on-failure',

    launchOptions: {
      ...(chromiumExecutable
        ? { executablePath: chromiumExecutable }
        : {}),

      ...(process.platform === 'linux' &&
      chromiumExecutable
        ? { args: ['--no-sandbox'] }
        : {}),
    },
  },

  projects: [
    {
      name: 'mobile',
      use: {
        viewport: {
          width: 320,
          height: 900,
        },
      },
    },
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
});
