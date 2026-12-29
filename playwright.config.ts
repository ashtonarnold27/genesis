import { defineConfig } from '@playwright/test';

// Set CHROME_PATH to test with a browser that is already installed.
const executablePath = process.env.CHROME_PATH;

const chromium = {
  ...(executablePath ? { executablePath } : {}),
  // Software rendering: slow, but the same on every machine.
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: 2,
  timeout: 90_000,
  expect: {
    timeout: 45_000,
    // Browser versions round light slightly differently. A real change to the
    // terrain or the shaders moves far more than this.
    toHaveScreenshot: { maxDiffPixelRatio: 0.02, threshold: 0.15 },
  },
  snapshotPathTemplate: '{testDir}/pictures/{arg}{ext}',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
    // The map is drawn without a graphics card here, and what most tests look at
    // does not need every pixel. Tests that compare pictures ask for full scale.
    deviceScaleFactor: 0.5,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', testMatch: 'genesis.spec.ts', use: { launchOptions: chromium } },
    {
      name: 'phone',
      testMatch: ['everywhere.spec.ts', 'touch.spec.ts'],
      use: {
        launchOptions: chromium,
        viewport: { width: 390, height: 664 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'firefox',
      testMatch: 'everywhere.spec.ts',
      use: {
        browserName: 'firefox',
        // Without a graphics card, Firefox only has WebGL when it has a display.
        // The checks on GitHub give it a virtual one.
        headless: !process.env.CI,
      },
    },
    // The engine of Safari, in the version that runs on Linux.
    { name: 'webkit', testMatch: 'everywhere.spec.ts', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'npm run preview -w @genesis/web',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
});
