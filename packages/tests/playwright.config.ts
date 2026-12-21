import { defineConfig } from '@playwright/test';

const port = Number(process.env.SMOKE_PORT ?? 4173);

export default defineConfig({
  testDir: './smoke',
  outputDir: '../../test-results/playwright',
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 960, height: 540 },
    launchOptions: {
      // Software WebGL so the 3D view renders on CI machines without a GPU.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
      ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    },
  },
  webServer: {
    command: 'node packages/server/dist/main.js',
    cwd: '../..',
    url: `http://localhost:${port}/healthz`,
    env: { PORT: String(port), BUILD_ID: 'smoke', TEST_MODE: '1' },
    reuseExistingServer: false,
  },
});
