// The header must not change height while a view is in use: a reflow re-lays out the whole view,
// redraws the analysis waterfall from scratch and wipes the live waterfall's history. Changing
// status text and buttons (rendering…, Analyse m:ss, Pause/Resume, Play/Pause) used to cause it
// at some window widths.
const { test, expect } = require('@playwright/test');
const { openViewer, loadWav, ctrlWheel } = require('./helpers');

for (const width of [1000, 1250, 1425]) {
  test(`header keeps its height within each view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await openViewer(page);
    await page.evaluate(() => {
      window.__h = {};
      const f = () => { (__h[mode] = __h[mode] || new Set()).add(Math.round(view.getBoundingClientRect().height)); requestAnimationFrame(f); };
      f();
    });
    await loadWav(page);
    await page.click('#bPlay');
    await page.waitForTimeout(500);
    await ctrlWheel(page, 600, 600, -100, 3);
    await page.click('#bPlay');
    await page.click('#bLive');
    await page.click('#bTest');
    // live history must keep growing — never reset by a re-layout (e.g. when Analyse appears)
    let last = 0;
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(250);
      const f = await page.evaluate(() => filled);
      expect(f).toBeGreaterThanOrEqual(last);
      last = f;
    }
    await expect(page.locator('#bAna')).toBeVisible();
    await page.keyboard.press(' ');   // Pause → Resume
    await page.waitForTimeout(200);
    const heights = await page.evaluate(() => Object.fromEntries(Object.entries(__h).map(([k, v]) => [k, [...v]])));
    for (const [view, hs] of Object.entries(heights)) expect(hs, `view height in ${view} view`).toHaveLength(1);
  });
}
