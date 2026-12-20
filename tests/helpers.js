// Shared helpers: synthetic test audio with known content, and page setup.
const path = require('path');
const { pathToFileURL } = require('url');

const PAGE_URL = pathToFileURL(path.join(__dirname, '..', 'dist', 'waterfall.html')).href;

/* Deterministic noise so runs are repeatable. */
function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {   // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The reference signal used by most tests (stereo, right channel = half the left):
   - 1 kHz tone, left amplitude 0.3            → mono mix 0.225
   - linear sweep 200 Hz → 200 + 8000·t/dur Hz, left amplitude 0.2 → mix 0.15
   - click (40 samples of +0.9) at CLICK_S
   - 5 kHz burst, left amplitude 0.2, from BURST[0] to BURST[1] s
   - noise, std 0.003 */
const REF = { dur: 40, sr: 44100, toneHz: 1000, toneAmp: 0.3, sweepAmp: 0.2, sweepFrom: 200, sweepSpan: 8000,
              clickS: 15, burst: [20, 22], burstHz: 5000, burstAmp: 0.2, noise: 0.003 };
const sweepHzAt = (t, r = REF) => r.sweepFrom + r.sweepSpan * t / r.dur;

function makeWav({ dur = REF.dur, sr = REF.sr, channels = 2, gen } = {}) {
  const n = Math.round(dur * sr), rand = rng(7);
  const g = gen || ((t, i, st) => {
    let x = REF.toneAmp * Math.sin(2 * Math.PI * REF.toneHz * t);
    st.ph = (st.ph || 0) + 2 * Math.PI * sweepHzAt(t) / sr;
    x += REF.sweepAmp * Math.sin(st.ph);
    const c = Math.round(REF.clickS * sr);
    if (i >= c && i < c + 40) x += 0.9;
    if (t >= REF.burst[0] && t < REF.burst[1]) x += REF.burstAmp * Math.sin(2 * Math.PI * REF.burstHz * t);
    // approx. Gaussian from 4 uniforms
    x += REF.noise * ((rand() + rand() + rand() + rand() - 2) * Math.sqrt(3));
    return x;
  });
  const buf = Buffer.alloc(44 + n * channels * 2), st = {};
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * channels * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(channels, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * channels * 2, 28); buf.writeUInt16LE(channels * 2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * channels * 2, 40);
  let o = 44;
  for (let i = 0; i < n; i++) {
    const x = g(i / sr, i, st);
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, c === 0 ? x : x / 2));
      buf.writeInt16LE(Math.round(v * 32767), o); o += 2;
    }
  }
  return buf;
}
let refWav = null;
const referenceWav = () => refWav || (refWav = makeWav());

/* Open the viewer with default settings. */
async function openViewer(page) {
  await page.goto(PAGE_URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
}
/* Load a WAV into the analysis view and wait until the visible rows are computed. */
async function loadWav(page, buffer = referenceWav(), name = 'reference.wav') {
  await page.setInputFiles('#fileIn', { name, mimeType: 'audio/wav', buffer });
  await page.waitForFunction(() => mode === 'ana' && A.buf && A.complete, null, { timeout: 60_000 });
}
const waitComplete = page => page.waitForFunction(() => A.complete, null, { timeout: 60_000 });

/* Page coordinates (for page.mouse) of a frequency / time point in the analysis waterfall. */
async function pointAt(page, hz, sec) {
  return page.evaluate(([hz, sec]) => {
    const top = view.getBoundingClientRect().top;
    return { x: ML + f2t(hz) * cssPW, y: top + SH + (sec / A.spr - A.k0) / dpr };
  }, [hz, sec]);
}
/* Current view: frequency range and time range (seconds). */
function viewState(page) {
  return page.evaluate(() => ({
    lo: fr[0], hi: fr[1],
    t0: A.buf ? A.k0 * A.spr : null,
    t1: A.buf ? Math.min(A.dur, (A.k0 + ph) * A.spr) : null,
    span: A.buf ? ph * A.spr : null,
  }));
}
/* Set an exact analysis view without going through gestures. */
function setView(page, { lo, hi, t0, span }) {
  return page.evaluate(([lo, hi, t0, span]) => {
    if (lo != null) setRange(lo, hi);
    if (span != null) setSpr(span / ph);
    if (t0 != null) A.k0 = Math.round(t0 / A.spr);
    clampView(); clearZoomHist();
  }, [lo, hi, t0, span]);
}
/* Fraction of waterfall rows that show data (not the empty colour), sampled at the centre column. */
function drawnFraction(page) {
  return page.evaluate(() => {
    const img = wg.getImageData(pw >> 1, 0, 1, ph).data, c = lutRgb[0];
    let lit = 0;
    for (let r = 0; r < ph; r++) { const o = r * 4; if (img[o] !== c[0] || img[o + 1] !== c[1] || img[o + 2] !== c[2]) lit++; }
    return lit / ph;
  });
}
/* Playwright doesn't wait for input handlers; let the page process queued events and draw. */
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
/* Ctrl+wheel = what a trackpad pinch sends. Negative steps zoom in. */
async function ctrlWheel(page, x, y, dy, times = 1) {
  await page.mouse.move(x, y);
  for (let i = 0; i < times; i++) {
    await page.keyboard.down('Control'); await page.mouse.wheel(0, dy); await page.keyboard.up('Control');
  }
  await settle(page);
}
async function ctrlDrag(page, a, b) {
  await page.keyboard.down('Control');
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await settle(page);
}
/* Collect page errors; assert none at the end of a test. */
function trackErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}
/* Expected band level (RMS dBFS, sine = 0 dB) of sines with the given amplitudes. */
const sinesDb = (...amps) => 10 * Math.log10(amps.reduce((s, a) => s + a * a, 0));

module.exports = { PAGE_URL, REF, sweepHzAt, makeWav, referenceWav, openViewer, loadWav, waitComplete, pointAt,
                   viewState, setView, drawnFraction, ctrlWheel, ctrlDrag, settle, trackErrors, sinesDb };
