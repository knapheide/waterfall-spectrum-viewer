// Playback in the analysis view: the view follows the play position and stays drawn when zooming.
const { test, expect } = require('@playwright/test');
const { openViewer, loadWav, viewState, drawnFraction, ctrlWheel, pointAt, trackErrors } = require('./helpers');

const playheadPos = page => page.evaluate(() => (playTime() / A.spr - A.k0) / ph);   // 0 = top, 1 = bottom

test.describe('playback', () => {
  let errors;
  test.beforeEach(async ({ page }) => { errors = trackErrors(page); await openViewer(page); await loadWav(page); });
  test.afterEach(() => expect(errors).toEqual([]));

  test('plays, pauses and keeps time', async ({ page }) => {
    await page.click('#bPlay');
    await expect(page.locator('#bPlay')).toHaveText('Pause');
    await page.waitForFunction(() => playTime() > 1, null, { timeout: 10_000 });
    await page.click('#bPlay');
    const t = await page.evaluate(() => A.pos);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => playTime())).toBe(t);
  });

  test('zooming while playing keeps the play position in view and the waterfall drawn', async ({ page }) => {
    await page.evaluate(() => seek(30));   // play position far from where the cursor will be
    await page.click('#bPlay');
    await page.waitForFunction(() => playTime() > 30.3);
    const top = await page.evaluate(() => view.getBoundingClientRect().top + SH);
    // Sample every frame from just before the zoom: the waterfall must never go blank, not even
    // briefly (it used to while the view jumped to rows that weren't computed yet).
    await page.evaluate(() => {
      window.__minDrawn = 1;
      const t0 = performance.now(), c = lutRgb[0];
      const tick = () => {
        const img = wg.getImageData(pw >> 1, 0, 1, ph).data;
        let lit = 0;
        for (let r = 0; r < ph; r++) { const o = r * 4; if (img[o] !== c[0] || img[o + 1] !== c[1] || img[o + 2] !== c[2]) lit++; }
        window.__minDrawn = Math.min(window.__minDrawn, lit / ph);
        if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else window.__sampled = true;
      };
      requestAnimationFrame(tick);
    });
    await ctrlWheel(page, 600, top + 40, -120, 3);    // cursor near the start of the file, ~27 s before the play position
    expect((await viewState(page)).span).toBeLessThan(15);
    await page.waitForFunction(() => window.__sampled);
    expect(await page.evaluate(() => window.__minDrawn)).toBeGreaterThan(0.9);
    // play position is on screen right away and the view follows it smoothly at ~40%
    const p0 = await playheadPos(page);
    expect(p0).toBeGreaterThanOrEqual(0); expect(p0).toBeLessThanOrEqual(1);
    await page.waitForFunction(() => { const p = (playTime() / A.spr - A.k0) / ph; return p > 0.35 && p < 0.5; }, null, { timeout: 15_000 });
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(400);
      expect(await drawnFraction(page)).toBeGreaterThan(0.95);
      const p = await playheadPos(page);
      expect(p).toBeGreaterThan(0.3); expect(p).toBeLessThan(0.6);
    }
  });

  test('clicking while playing seeks', async ({ page }) => {
    await page.click('#bPlay');
    const p = await pointAt(page, 3000, 30);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => playTime())).toBeGreaterThan(29.5);
    expect(await page.evaluate(() => !!A.play)).toBe(true);
  });
});
