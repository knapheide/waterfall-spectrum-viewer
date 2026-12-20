// Band level panel: values against hand-calculated levels of the reference signal.
const { test, expect } = require('@playwright/test');
const { REF, sweepHzAt, openViewer, loadWav, setView, trackErrors, sinesDb } = require('./helpers');

const mix = a => a * 0.75;   // mono mix of left a and right a/2
const bandAt = (page, t) => page.evaluate(t => energyOf(getRow(Math.floor(t / A.spr))), t);

test.describe('band level', () => {
  let errors;
  test.beforeEach(async ({ page }) => { errors = trackErrors(page); await openViewer(page); await loadWav(page); });
  test.afterEach(() => expect(errors).toEqual([]));

  test('full band = tone + sweep (whole-file zoom, many windows per row)', async ({ page }) => {
    expect(await bandAt(page, 30)).toBeCloseTo(sinesDb(mix(REF.toneAmp), mix(REF.sweepAmp)), 0);
    expect(Math.abs(await bandAt(page, 30) - sinesDb(mix(REF.toneAmp), mix(REF.sweepAmp)))).toBeLessThan(0.3);
  });

  test('narrow band around the tone', async ({ page }) => {
    expect(sweepHzAt(30)).toBeGreaterThan(2000);   // sweep is elsewhere at 30 s
    await setView(page, { lo: 900, hi: 1100 });
    expect(Math.abs(await bandAt(page, 30) - sinesDb(mix(REF.toneAmp)))).toBeLessThan(0.3);
  });

  test('burst band', async ({ page }) => {
    await setView(page, { lo: 4800, hi: 5200 });
    const t = (REF.burst[0] + REF.burst[1]) / 2;
    expect(Math.abs(await bandAt(page, t) - sinesDb(mix(REF.burstAmp)))).toBeLessThan(0.3);
    // before the burst only noise is in this band (the sweep is at ~3.6 kHz then)
    expect(sweepHzAt(REF.burst[0] - 3)).toBeLessThan(4000);
    expect(await bandAt(page, REF.burst[0] - 3)).toBeLessThan(sinesDb(mix(REF.burstAmp)) - 25);
  });

  test('panel follows the visible rows and can be hidden', async ({ page }) => {
    const n = await page.evaluate(() => A.enView.filter(v => v > -250).length);
    expect(n).toBeGreaterThan(await page.evaluate(() => ph * 0.98));
    const ml = await page.evaluate(() => ML);
    await page.uncheck('#energy');
    expect(await page.evaluate(() => ML)).toBeLessThan(ml);
    await page.check('#energy');
    expect(await page.evaluate(() => ML)).toBe(ml);
  });

  test('hovering the panel shows the band level', async ({ page }) => {
    const p = await page.evaluate(() => { const r = view.getBoundingClientRect(); return { x: r.left + TL + EW / 2, y: r.top + SH + (H - SH) / 2 }; });
    await page.mouse.move(p.x, p.y);
    await expect(page.locator('#readout')).toContainText('band');
    await expect(page.locator('#readout')).toContainText('dB');
  });

  test('linear scale: panel and readout show linear power, setting persists', async ({ page }) => {
    await page.selectOption('#enScale', 'lin');
    expect(await page.evaluate(() => st.enLin)).toBe(true);
    await page.waitForTimeout(100);
    // axis runs from 0 to just above the loudest visible row, in linear power (full-scale sine = 1)
    const r = await page.evaluate(() => {
      let mx = -Infinity;
      for (const v of A.enView) if (v > -250 && v > mx) mx = v;
      return { range: enLinRange, maxPow: Math.pow(10, mx / 10) };
    });
    expect(r.range[0]).toBe(0);
    expect(r.range[1]).toBeGreaterThan(r.maxPow);
    expect(r.range[1]).toBeLessThan(r.maxPow * 2);
    const p = await page.evaluate(() => { const r = view.getBoundingClientRect(); return { x: r.left + TL + EW / 2, y: r.top + SH + (H - SH) / 2 }; });
    await page.mouse.move(p.x, p.y);
    const text = await page.locator('#readout b').first().textContent();
    const m = text.match(/band (\S+) \((-?[\d.]+) dB\)/);
    expect(m).not.toBeNull();
    expect(+m[1]).toBeCloseTo(Math.pow(10, +m[2] / 10), 2);
    await page.reload();
    await expect(page.locator('#enScale')).toHaveValue('lin');
  });
});
