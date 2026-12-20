// Microphone error handling: launched without Chrome's fake device, so the browser sees no microphone.
const { test, expect } = require('@playwright/test');
const { openViewer } = require('./helpers');

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream'] } });

test('explains a missing microphone instead of failing silently', async ({ page }) => {
  await openViewer(page);
  await page.click('#bMic');
  await expect(page.locator('#toast')).toContainText(/can't see any microphone|permission denied/);
  expect(await page.evaluate(() => curKind)).toBe(null);
});
