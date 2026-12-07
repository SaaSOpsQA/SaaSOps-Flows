import { defineConfig, devices } from '@playwright/test';
import { EnvConfig } from './config/env.config';

const env = EnvConfig.getInstance();

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // No retries — do not restart from login on failure
  workers: env.workers,
  timeout: env.pageLoadTimeout,

  reporter: [
    ['html', { outputFolder: 'reports/html-report', open: 'never' }],
    ['list'],
  ],

  use: {
    baseURL: env.baseUrl,
    headless: false, // Run in headed mode initially; switch to true once stable
    viewport: null, // Match the real (maximized) browser window size
    launchOptions: {
      args: [
        '--start-maximized',
        '--window-position=0,0',
      ],
    },
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    actionTimeout: env.elementTimeout,
    navigationTimeout: env.pageLoadTimeout,
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: {
        channel: 'chrome',
        viewport: null,
        launchOptions: {
          args: [
            '--start-maximized',
            '--window-position=0,0',
          ],
        },
      },
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        viewport: null,
      },
    },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        viewport: null,
      },
    },
  ],

  outputDir: 'reports/test-results',
});
