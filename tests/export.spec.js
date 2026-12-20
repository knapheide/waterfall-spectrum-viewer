// Exports: Spectrum JSON, Band JSON, Waterfall PNG, Screenshot, WAV — in both views.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { REF, openViewer, loadWav, setView, waitComplete, sinesDb, trackErrors } = require('./helpers');

async function download(page, selector) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) };
}
const json = d => JSON.parse(d.data.toString('utf8'));
const pngSize = buf => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), sig: buf.subarray(1, 4).toString() });

test.describe('exports in the analysis view', () => {
  let errors;
  test.beforeEach(async ({ page }) => {
    errors = trackErrors(page);
    await openViewer(page); await loadWav(page);
    await setView(page, { lo: 500, hi: 6000, t0: 10, span: 20 });
    await page.evaluate(() => seek(30));   // slice for the spectrum panel when not hovering
    await waitComplete(page);
    await page.mouse.move(5, 5);
  });
  test.afterEach(() => expect(errors).toEqual([]));

  test('Spectrum JSON: full-resolution bins over the visible band', async ({ page }) => {
    const d = await download(page, '#bExpSpec');
    expect(d.name).toMatch(/^spectrum-reference-.*\.json$/);
    const j = json(d);
    expect(j).toMatchObject({ kind: 'spectrum', view: 'analysis', fft_size: 8192, sample_rate_hz: REF.sr, window: 'blackman' });
    expect(j.band_hz).toEqual([500, 6000]);
    expect(j.time_s).toBeCloseTo(30, 1);
    const { frequency_hz: f, level_db: l, mean_db: m } = j.bins;
    expect(f.length).toBe(l.length);
    expect(f.length).toBeCloseTo((6000 - 500) / (REF.sr / 8192), -1);
    expect(f[0]).toBeGreaterThanOrEqual(500); expect(f[f.length - 1]).toBeLessThanOrEqual(6000);
    const iMax = l.indexOf(Math.max(...l.filter(v => v !== null)));
    expect(Math.abs(f[iMax] - REF.toneHz)).toBeLessThan(10);
    if (m) expect(m.length).toBe(l.length);
    expect(j.display_peak.level_db.length).toBe(j.display_peak.frequency_hz.length);
  });

  test('Band JSON: one point per visible row with the right level', async ({ page }) => {
    const j = json(await download(page, '#bExpBand'));
    expect(j).toMatchObject({ kind: 'band_level', view: 'analysis' });
    const rows = await page.evaluate(() => ph);
    expect(j.time_s.length).toBe(rows);
    expect(j.level_db.length).toBe(rows);
    expect(j.time_s[0]).toBeGreaterThanOrEqual(10); expect(j.time_s[rows - 1]).toBeLessThanOrEqual(30);
    const i = j.time_s.findIndex(t => t >= 28);   // tone + sweep inside 500–6000 Hz here
    expect(Math.abs(j.level_db[i] - sinesDb(REF.toneAmp * 0.75, REF.sweepAmp * 0.75))).toBeLessThan(0.5);
  });

  test('Waterfall PNG is the waterfall alone at device resolution', async ({ page }) => {
    const d = await download(page, '#bExpWf');
    // file name carries the visible ranges (time rounds to the row grid, so compare loosely)
    const m = d.name.match(/^waterfall-reference-500-6000Hz_([\d.]+)-([\d.]+)s-.*\.png$/);
    expect(m).not.toBeNull();
    expect(+m[1]).toBeCloseTo(10, 0); expect(+m[2]).toBeCloseTo(30, 0);
    const s = pngSize(d.data), dims = await page.evaluate(() => ({ w: pw, h: ph }));
    expect(s.sig).toBe('PNG'); expect({ w: s.w, h: s.h }).toEqual(dims);
  });

  test('Screenshot covers the whole view', async ({ page }) => {
    const d = await download(page, '#bPng');
    const s = pngSize(d.data), dims = await page.evaluate(() => ({ w: ovC.width, h: ovC.height }));
    expect({ w: s.w, h: s.h }).toEqual(dims);
  });

  test('WAV export round-trips the audio format', async ({ page }) => {
    const d = await download(page, '#bWav');
    const b = d.data;
    expect(b.subarray(0, 4).toString()).toBe('RIFF');
    expect(b.readUInt16LE(22)).toBe(2);           // channels
    expect(b.readUInt32LE(24)).toBe(REF.sr);      // sample rate
    expect(b.readUInt32LE(40)).toBe(REF.dur * REF.sr * 2 * 2);
  });
});

test('exports in the live view', async ({ page }) => {
  const errors = trackErrors(page);
  await openViewer(page);
  await page.click('#bTest');
  await page.waitForFunction(() => filled > 60, null, { timeout: 20_000 });
  const s = json(await download(page, '#bExpSpec'));
  expect(s).toMatchObject({ kind: 'spectrum', view: 'live' });
  const l = s.bins.level_db, f = s.bins.frequency_hz, at = hz => l[f.findIndex(x => x >= hz)];
  // the test signal's steady 1 kHz tone stands well above the bins ~200 Hz away
  expect(Math.max(...[-2, -1, 0, 1, 2].map(d => l[f.findIndex(x => x >= 1000) + d]))).toBeGreaterThan(Math.max(at(800), at(1200)) + 25);
  const b = json(await download(page, '#bExpBand'));
  expect(b.time_s.length).toBeGreaterThan(30);
  expect(b.time_s[b.time_s.length - 1]).toBe(0);
  expect(b.wall_clock.length).toBe(b.time_s.length);
  const w = await download(page, '#bExpWf');
  expect(pngSize(w.data).sig).toBe('PNG');
  expect(errors).toEqual([]);
});
