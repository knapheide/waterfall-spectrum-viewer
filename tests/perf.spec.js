// Timing checks on a long file. Not part of `npm test`; run with `npm run test:perf`.
// Limits are generous (slow CI machines, software rendering); the printed timings are the point.
const { test, expect } = require('@playwright/test');
const fs = require('fs'), os = require('os'), path = require('path');
const { makeWav, openViewer } = require('./helpers');

test.describe('performance @perf', () => {
  test.setTimeout(300_000);
  test.use({ deviceScaleFactor: 2 });
  // 10 minutes mono (53 MB): too big for an in-memory upload, so it goes through a temp file
  const wavPath = path.join(os.tmpdir(), 'wfsv-perf-10min.wav');
  test.beforeAll(() => {
    if (fs.existsSync(wavPath)) return;
    fs.writeFileSync(wavPath, makeWav({ dur: 600, channels: 1, gen: (t, i, s) => {
      s.ph = (s.ph || 0) + 2 * Math.PI * (440 + 200 * Math.sin(2 * Math.PI * t / 60)) / 44100;
      return 0.2 * Math.sin(s.ph) + 0.01 * Math.sin(i * 12.9898);
    } }));
  });

  for (const fft of [8192, 32768]) {
    test(`10-minute file renders fully at FFT ${fft}`, async ({ page }) => {
      await openViewer(page);
      await page.evaluate(n => { st.fftSize = n; save(); }, fft);
      await page.reload();
      const t0 = Date.now();
      await page.setInputFiles('#fileIn', wavPath);
      await page.waitForFunction(() => mode === 'ana' && A.buf, null, { timeout: 120_000 });
      const shown = Date.now() - t0;
      await page.waitForFunction(() => A.complete, null, { timeout: 240_000 });
      const full = Date.now() - t0 - shown;
      await page.evaluate(() => zoomTime(SH + WH / 2, 0.1));
      const t1 = Date.now();
      await page.waitForFunction(() => A.complete, null, { timeout: 240_000 });
      const zoom = Date.now() - t1;
      console.log(`FFT ${fft}: decode → view shown ${shown} ms · then complete (view + overview) ${full} ms · after 10× zoom ${zoom} ms`);
      expect(full).toBeLessThan(120_000);
    });
  }

  test('FFT speed', async ({ page }) => {
    await openViewer(page);
    const r = await page.evaluate(() => {
      const out = {};
      for (const N of [1024, 8192, 32768]) {
        const T = fftTables(N); for (let i = 0; i < N; i++) { T.re[i] = Math.random(); T.im[i] = 0; }
        let n = 0; const t0 = performance.now();
        while (performance.now() - t0 < 500) { fft(T); n++; }
        out[N] = +((performance.now() - t0) / n).toFixed(3);
      }
      return out;
    });
    console.log('ms per FFT', r);
    expect(r[8192]).toBeLessThan(5);
  });
});
