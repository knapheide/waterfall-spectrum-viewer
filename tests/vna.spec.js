// Vector network analyzer (dist/vna.html): measured against the known response of its simulated devices.
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { trackErrors } = require('./helpers');

const URL_VNA = pathToFileURL(path.join(__dirname, '..', 'dist', 'vna.html')).href;

/* Open with given settings and start the demo without its automatic sweep. */
async function openDemo(page, settings = {}) {
  await page.addInitScript(s => { if (!localStorage.getItem('avna-settings')) localStorage.setItem('avna-settings', JSON.stringify(s)); },
    { points: 41, ifbw: 300, start: 100, ...settings });
  await page.goto(URL_VNA);
  await page.click('#splash [data-act=demo]');
  await page.waitForFunction(() => source === 'demo' && run);
  await page.evaluate(() => stopRun());
}
const single = page => page.evaluate(() => startRun());
const cal = async (page, ...stds) => { for (const s of stds) expect(await page.evaluate(s => startRun({ std: s }), s)).toBe(true); };
/* Largest error of the measured response against the filter's own. Relative to its gain, or to 0.1 where it
   attenuates more: there the simulated input noise sets the error (without noise it is below 1e-6). */
const transmissionError = page => page.evaluate(() => {
  const F = Float32Array.from(data.f), m = new Float32Array(F.length), p = new Float32Array(F.length);
  demo.node.getFrequencyResponse(F, m, p);
  return Math.max(...m.map((a, i) => Math.hypot(data.hr[i] - a * Math.cos(p[i]), data.hi[i] - a * Math.sin(p[i])) / Math.max(a, 0.1)));
});
/* Largest relative impedance error against the component values (at the digital filter's warped frequency). */
const impedanceError = page => page.evaluate(() => {
  const [n, d] = dutImpedance(st.dutR), sr = actx.sampleRate;
  const poly = (p, w) => p.reduce((s, c, k) => { const v = c * w ** k; return [s[0] + v * [1, 0, -1, 0][k % 4], s[1] + v * [0, 1, 0, -1][k % 4]]; }, [0, 0]);
  let e = 0;
  data.f.forEach((f, i) => {
    const w = 2 * sr * Math.tan(Math.PI * f / sr), z = cDiv(poly(n, w), poly(d, w));
    e = Math.max(e, Math.hypot(data.hr[i] - z[0], data.hi[i] - z[1]) / Math.hypot(...z));
  });
  return e;
});

test.describe('vector network analyzer', () => {
  let errors;
  test.beforeEach(({ page }) => { errors = trackErrors(page); });
  test.afterEach(() => expect(errors).toEqual([]));

  for (const stim of ['step', 'chirp'])
    for (const role of ['LR', 'R'])
      test(`thru calibration recovers a band-pass: ${stim}, inputs ${role}`, async ({ page }) => {
        await openDemo(page, { stim, role, stop: 10000 });   // above, the card's roll-off lifts the noise of a short chirp
        await single(page);
        expect(await transmissionError(page)).toBeGreaterThan(0.1);   // the simulated channels don't match
        await cal(page, 'thru'); await single(page);
        expect(await page.evaluate(() => data.kind)).toBe('thru');
        expect(await transmissionError(page)).toBeLessThan(0.02);
        const bw = await page.evaluate(() => bandwidth());
        expect(bw.peak).toBeGreaterThan(900); expect(bw.peak).toBeLessThan(1120);
      });

  for (const role of ['LR', 'R'])
    test(`open/short/load calibration recovers a loudspeaker impedance, inputs ${role}`, async ({ page }) => {
      await openDemo(page, { meas: 'R', role, start: 20, points: 21 });
      await cal(page, 'open', 'short', 'load'); await single(page);
      expect(await page.evaluate(() => data.kind)).toBe('osl');
      expect(await impedanceError(page)).toBeLessThan(0.03);
      // matched load: centre of the Smith chart
      await page.evaluate(async () => { setDemoPart = (f => () => f('load'))(setDemoPart); await startRun(); });
      expect(await page.evaluate(() => Math.max(...data.gr.map((r, i) => Math.hypot(r, data.gi[i]))))).toBeLessThan(0.01);
    });

  /* Amplifier x + AMP2·x² + AMP3·x³ driven with amplitude a: gain 1 + ¾·AMP3·a², harmonics AMP2·a/2 and AMP3·a²/4. */
  test('chirp keeps harmonics out of the response and leaves resonances exact', async ({ page }) => {
    await page.goto(URL_VNA);
    const r = await page.evaluate(() => {   // no audio: known signals, no noise
      const rate = 48000, d = 1500, f = makeGrid(20, 7000, 60, 'log'), a = 0.25, p = planChirp(f, rate, a, 1);
      const x = new Float64Array(p.buf.length + p.tail + d); x.set(p.buf, d);
      const worst = (y, want, from = 0) => { const H = chirpResponse(p, y, d); return Math.max(...f.filter(v => v >= from).map(v => { const h = H(v), w = want(v); return Math.hypot(h[0] - w[0], h[1] - w[1]); })); };
      const amp = [1 + 0.75 * AMP3 * a * a, 0], y = x.map(v => v + AMP2 * v * v + AMP3 * v * v * v);
      // two-pole resonance at 60 Hz, Q 3
      const w0 = TAU * 60 / rate, al = Math.sin(w0) / 6, a1 = -2 * Math.cos(w0) / (1 + al), a2 = (1 - al) / (1 + al), b = al / (1 + al), z = new Float64Array(x.length);
      for (let i = 2; i < x.length; i++) z[i] = b * (x[i] - x[i - 2]) - a1 * z[i - 1] - a2 * z[i - 2];
      const res = v => { const c = k => [Math.cos(TAU * v / rate * k), -Math.sin(TAU * v / rate * k)], e = c(1), g = c(2); return cDiv([b * (1 - g[0]), -b * g[1]], [1 + a1 * e[0] + a2 * g[0], a1 * e[1] + a2 * g[1]]); };
      // the plain spectrum ratio, for comparison
      const raw = Math.max(...f.filter(v => v > 50).map(v => { const h = cDiv(dtft(y, d, y.length - d, v, rate, d), dtft(x, d, x.length - d, v, rate, d)); return Math.hypot(h[0] - amp[0], h[1]); }));
      return { raw, amp: worst(y, () => amp, 50), res: worst(z, res) };
    });
    expect(r.raw).toBeGreaterThan(0.01);
    expect(r.amp).toBeLessThan(0.002);
    expect(r.res).toBeLessThan(0.001);
  });

  test('stepped sine measures harmonics and THD', async ({ page }) => {
    await openDemo(page, { dutT: 'amp', start: 100, stop: 2000, points: 21, fmtT: ['db', 'thd'] });
    await single(page);
    const r = await page.evaluate(() => {
      const a = Math.pow(10, st.level / 20) , g = 1 + 0.75 * AMP3 * a * a, i = 0;
      return { h2: data.har[0][i] / (AMP2 * a / 2 / g), h3: data.har[1][i] / (Math.abs(AMP3) * a * a / 4 / g),
               h5: data.har[3][i], thd: FMT.thd.get(data)[i], want: 10 * Math.log10(((AMP2 * a / 2) ** 2 + (AMP3 * a * a / 4) ** 2) / g / g) };
    });
    expect(Math.abs(r.h2 - 1)).toBeLessThan(0.03); expect(Math.abs(r.h3 - 1)).toBeLessThan(0.03);
    expect(r.h5).toBeLessThan(3e-4); expect(Math.abs(r.thd - r.want)).toBeLessThan(0.3);
    await page.selectOption('#dut', 'bandpass');   // a linear device: only noise is left
    await single(page);
    expect(await page.evaluate(() => FMT.thd.get(data)[Math.floor(data.f.length / 2) + 5])).toBeLessThan(-60);
  });

  test('finds the round trip of the simulated card', async ({ page }) => {
    await openDemo(page, { role: 'L' });
    await single(page);
    expect(Math.abs(await page.evaluate(() => lat0) - 1500)).toBeLessThanOrEqual(1);
  });

  test('group delay and auto delay', async ({ page }) => {
    await openDemo(page);
    const r = await page.evaluate(() => {
      const f = makeGrid(100, 1000, 91, 'lin'), t = 0.002;
      raw = { f, re: f.map(x => Math.cos(TAU * x * t)), im: f.map(x => -Math.sin(TAU * x * t)) }; refresh();
      const gd = groupDelay(data); document.querySelector('#bDelay').click();
      return { gd: [gd[0], gd[45], gd[90]], delay: st.delay, ph: Math.max(...FMT.phase.get(data).map(Math.abs)) };
    });
    for (const g of r.gd) expect(g).toBeCloseTo(0.002, 8);
    expect(r.delay).toBeCloseTo(2, 5); expect(r.ph).toBeLessThan(0.01);
  });

  test('controls: run, markers, stored trace, calibration button, mode switch', async ({ page }) => {
    await openDemo(page);
    await page.click('#bRun'); await expect(page.locator('#bRun')).toHaveText('Stop');
    await page.waitForFunction(() => raw && raw.cnt[raw.f.length - 1] >= 1);
    await page.fill('#stop', '5000'); await page.press('#stop', 'Enter');   // restarts the sweep
    await page.waitForFunction(() => raw.f[raw.f.length - 1] < 5001 && raw.cnt[raw.f.length - 1] >= 1);
    await page.click('#cThru');
    await expect(page.locator('#calInfo')).toHaveText('thru');
    await page.waitForFunction(() => run && !run.std && raw.cnt[raw.f.length - 1] >= 1);
    await page.click('#bRun'); await expect(page.locator('#bRun')).toHaveText('Run');
    await page.click('#mMax');
    await expect(page.locator('.mk')).toContainText('kHz');
    await page.mouse.click(400, 300); await expect(page.locator('.mk')).toHaveCount(2);
    await page.keyboard.press('Delete'); await expect(page.locator('.mk')).toHaveCount(1);
    await page.click('#bMem'); await expect(page.locator('#bMem')).toHaveText('Clear stored');
    await page.fill('#stop', '20000'); await page.press('#stop', 'Enter');
    await single(page);
    await expect(page.locator('#calInfo')).toContainText('exceeds');
    await page.selectOption('#meas', 'R');
    await expect(page.locator('#cOpen')).toBeVisible(); await expect(page.locator('#cThru')).toBeHidden();
  });

  test('exports CSV and Touchstone', async ({ page }) => {
    await openDemo(page, { meas: 'R' });
    await single(page);
    const get = async id => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)]); return fs.readFileSync(await d.path(), 'utf8').trim().split('\n'); };
    const csv = await get('#bCsv'), s1p = await get('#bS1p');
    expect(csv.length).toBe(42); expect(csv[1].split(',').length).toBe(12); expect(csv[1]).toMatch(/^100,/);
    expect(s1p[1]).toBe('# Hz S RI R 100'); expect(s1p.length).toBe(43);
  });

  test('opens the audio ports', async ({ page }) => {   // Chrome's fake microphone
    await page.goto(URL_VNA);
    await page.click('#bAudio');
    await page.waitForFunction(() => source === 'audio' && peakLv[0] > 0);
    await expect(page.locator('#inWrap')).toBeVisible();
    await page.click('#bRun');
    await page.waitForFunction(() => raw);
    await page.click('#bOff');
    await expect(page.locator('#bRun')).toBeDisabled();
  });
});
