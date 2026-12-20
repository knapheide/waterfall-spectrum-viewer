// Analysis view: decoding, FFT accuracy, whole-file display, worker pool and its fallback.
const { test, expect } = require('@playwright/test');
const { REF, openViewer, loadWav, viewState, drawnFraction, trackErrors } = require('./helpers');

test.describe('analysis view', () => {
  let errors;
  test.beforeEach(async ({ page }) => { errors = trackErrors(page); await openViewer(page); });
  test.afterEach(() => expect(errors).toEqual([]));

  test('opens the whole file immediately and draws every row', async ({ page }) => {
    await loadWav(page);
    const v = await viewState(page);
    expect(v.t0).toBe(0);
    expect(v.t1).toBeCloseTo(REF.dur, 1);
    expect(v.lo).toBe(0);
    expect(v.hi).toBeCloseTo(REF.sr / 2, 0);
    expect(await drawnFraction(page)).toBeGreaterThan(0.98);
    const meta = await page.evaluate(() => ({ dur: A.dur, nch: A.nch, sr: A.sr, name: $('#anaName').textContent }));
    expect(meta).toMatchObject({ nch: 2, sr: REF.sr, name: 'reference.wav' });
    expect(meta.dur).toBeCloseTo(REF.dur, 3);
  });

  test('FFT puts the tone at the right frequency and level', async ({ page }) => {
    await loadWav(page);
    const r = await page.evaluate(() => {
      const s = computeSpan(Math.floor(30 / A.spr), A.spr, 8192, 8);
      let m = 1; for (let i = 2; i < 900; i++) if (s[i] > s[m]) m = i;   // strongest bin below ~4.8 kHz
      return { hz: m * A.sr / 8192, db: s[m], binHz: A.sr / 8192 };
    });
    expect(Math.abs(r.hz - REF.toneHz)).toBeLessThanOrEqual(r.binHz);
    // peak bin of a Blackman-windowed sine: 20·log10(A·0.42/2), mono mix amplitude = 0.75 · left
    const expected = 20 * Math.log10(REF.toneAmp * 0.75 * 0.21);
    expect(r.db).toBeGreaterThan(expected - 1.5);   // allows for scalloping (tone between bins)
    expect(r.db).toBeLessThan(expected + 0.5);
  });

  test('short events are localised in time', async ({ page }) => {
    await loadWav(page);
    // the click's energy is low-frequency (a 40-sample pulse); at 100–500 Hz nothing else is playing
    const r = await page.evaluate(clickS => {
      const hi = s => { let m = -300; for (let b = 19; b < 93; b++) m = Math.max(m, s[b]); return m; };   // ~100–500 Hz
      const at = t => hi(computeSpan(Math.floor(t / A.spr), A.spr, 8192, 8));
      return { click: at(clickS), before: at(clickS - 1), after: at(clickS + 1) };
    }, REF.clickS);
    expect(r.click - r.before).toBeGreaterThan(20);
    expect(r.click - r.after).toBeGreaterThan(20);
  });

  test('uses the worker pool', async ({ page }) => {
    await loadWav(page);
    const p = await page.evaluate(() => ({ ok: pool.ok, n: pool.workers.length, rows: A.cache.size }));
    expect(p.ok).toBe(true);
    expect(p.n).toBeGreaterThan(0);
    expect(p.rows).toBeGreaterThan(0);
  });

  test('falls back to the main thread when workers are unavailable', async ({ page }) => {
    await page.evaluate(() => poolFailed());
    await loadWav(page);
    expect(await page.evaluate(() => pool.ok)).toBe(false);
    expect(await drawnFraction(page)).toBeGreaterThan(0.98);
  });

  test('overview strip shows the whole recording with the viewport', async ({ page }) => {
    await loadWav(page);
    const o = await page.evaluate(() => ({ rows: A.ovRows, w: A.ovCanvas.width, h: A.ovCanvas.height }));
    expect(o.rows).toBeGreaterThan(100);
    expect(o.h).toBe(o.rows);
    expect(o.w).toBeGreaterThan(0);
  });

  test('fft size change recomputes at the new resolution', async ({ page }) => {
    await loadWav(page);
    await page.selectOption('#fft', '2048');
    await page.waitForFunction(() => A.complete && A.cacheKey.endsWith('|2048'));
    const nb = await page.evaluate(() => getRow(10).length);
    expect(nb).toBe(1024);
  });

  test('back to live and decoding errors', async ({ page }) => {
    await page.setInputFiles('#fileIn', { name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('not audio at all') });
    await expect(page.locator('#toast')).toContainText('Could not decode');
    errors.length = 0;   // the browser logs the decode failure itself
    await loadWav(page);
    await page.click('#bLive');
    expect(await page.evaluate(() => mode)).toBe('live');
    await expect(page.locator('#splash')).toBeVisible();
  });
});
