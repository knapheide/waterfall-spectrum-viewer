// Vector analyzer error handling: launched without Chrome's fake device, so the browser sees no input.
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream'] } });

test('vector analyzer explains a missing input', async ({ page }) => {
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'dist', 'vna.html')).href);
  await page.click('#bAudio');
  await expect(page.locator('#toast')).toContainText(/can't see any input|permission denied/);
  expect(await page.evaluate(() => source)).toBe(null);
});
