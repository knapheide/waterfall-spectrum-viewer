// Browser tests for dist/waterfall.html and dist/vna.html (built from src/ by npm test). Run: npm test (fast suite) · npm run test:perf (timings only).
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  // The page itself runs FFT worker threads; too many test workers starve them on small machines.
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  // Timing tests are tagged @perf and only run when asked for (npm run test:perf).
  grepInvert: process.argv.some(a => a.includes('@perf')) ? undefined : /@perf/,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    browserName: 'chromium',
    viewport: { width: 1300, height: 820 },
    trace: 'off',
    acceptDownloads: true,
    launchOptions: {
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    },
  },
});
