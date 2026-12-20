// Live view: test signal, microphone (Chrome's fake device), capture → analysis, frequency band zoom.
const { test, expect } = require('@playwright/test');
const { openViewer, ctrlDrag, trackErrors } = require('./helpers');

test.describe('live view', () => {
  let errors;
  test.beforeEach(async ({ page }) => { errors = trackErrors(page); await openViewer(page); });
  test.afterEach(() => expect(errors).toEqual([]));

  test('test signal scrolls the waterfall and finds its 1 kHz tone', async ({ page }) => {
    await page.click('#splash [data-act=test]');
    await expect(page.locator('#splash')).toBeHidden();
    await page.waitForFunction(() => filled > 60, null, { timeout: 20_000 });
    const r = await page.evaluate(() => {
      // the live test signal's sweep can be louder than its 1 kHz tone, so look for a clear local peak at 1 kHz
      const b = Math.round(1000 / (sr() / st.fftSize));
      let near = -300; for (let i = b - 3; i <= b + 3; i++) near = Math.max(near, fData[i]);
      let side = -300; for (const i of [b - 40, b - 30, b + 30, b + 40]) side = Math.max(side, fData[i]);
      return { near, side };
    });
    expect(r.near - r.side).toBeGreaterThan(25);
  });

  test('microphone starts with a device', async ({ page }) => {
    await page.click('#bMic');
    await page.waitForFunction(() => curKind === 'mic', null, { timeout: 10_000 });
    await expect(page.locator('#bMic')).toHaveClass(/on/);
  });

  test('capture opens in the analysis view and back to live resumes', async ({ page }) => {
    await page.click('#bTest');
    await expect(page.locator('#bAna')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(2500);
    await page.click('#bAna');
    await page.waitForFunction(() => mode === 'ana' && A.complete, null, { timeout: 30_000 });
    const dur = await page.evaluate(() => A.dur);
    expect(dur).toBeGreaterThan(2); expect(dur).toBeLessThan(15);
    await expect(page.locator('#anaName')).toContainText('Test capture');
    await page.click('#bLive');
    await page.waitForFunction(() => mode === 'live' && curKind === 'test');
  });

  test('Ctrl+drag selects a frequency band, Backspace undoes', async ({ page }) => {
    await page.click('#bTest');
    await page.waitForFunction(() => filled > 30);
    const p = await page.evaluate(() => {
      const r = view.getBoundingClientRect();
      return { y: r.top + 100, x0: r.left + ML + f2t(2000) * cssPW, x1: r.left + ML + f2t(4000) * cssPW };
    });
    await ctrlDrag(page, { x: p.x0, y: p.y }, { x: p.x1, y: p.y + 300 });
    expect(await page.evaluate(() => fr.map(Math.round))).toEqual([2000, 4000]);
    await page.keyboard.press('Backspace');
    expect(await page.evaluate(() => fr[0])).toBe(0);
  });

  test('pause freezes the waterfall', async ({ page }) => {
    await page.click('#bTest');
    await page.waitForFunction(() => filled > 30);
    await page.keyboard.press(' ');
    const n = await page.evaluate(() => writeRow);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => writeRow)).toBe(n);
    await expect(page.locator('#bPause')).toHaveText('Resume');
  });
});
