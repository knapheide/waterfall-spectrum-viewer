/* ---------- geometry & frequency mapping ---------- */
const view = $('#view'), specC = $('#spec'), wfC = $('#wf'), ovC = $('#overlay'), readout = $('#readout');
const sg = specC.getContext('2d'), wg = wfC.getContext('2d'), og = ovC.getContext('2d');
let dpr = 1, W = 0, H = 0, SH = 0, WH = 0, cssPW = 1, pw = 1, ph = 1;
let ring = document.createElement('canvas'), rg = ring.getContext('2d'), rowImg, rowU32, dbRing, timeRing, eRing, liveEnergy = NaN,
    writeRow = 0, filled = 0, row, peak, MAP = null, fillGrad = null, needRecolor = true;
let fr = [0, 24000], frLog = false;

function fRange() {
  const nyq = sr() / 2, binHz = sr() / st.fftSize;
  let lo = Math.max(0, +st.fMin || 0), hi = st.fMax > 0 ? Math.min(st.fMax, nyq) : nyq;
  if (st.log) lo = Math.max(lo, binHz, 1);
  if (hi - lo < binHz * 4) { lo = st.log ? Math.max(binHz, 1) : 0; hi = nyq; }
  return [lo, hi];
}
const t2f = t => frLog ? fr[0] * Math.pow(fr[1] / fr[0], t) : fr[0] + (fr[1] - fr[0]) * t;
const f2t = f => frLog ? Math.log(f / fr[0]) / Math.log(fr[1] / fr[0]) : (f - fr[0]) / (fr[1] - fr[0]);

/* Pixel column → FFT bin(s): max over bins when a pixel spans several, interpolate when narrower than a bin. */
function makeMap(width, N, rate, lo, hi, log) {
  const binHz = rate / N, nb = N / 2, f = t => log ? lo * Math.pow(hi / lo, t) : lo + (hi - lo) * t;
  const mLo = new Int32Array(width), mHi = new Int32Array(width), mFrac = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const b0 = f(x / width) / binHz, b1 = f((x + 1) / width) / binHz;
    const l = Math.round(b0), h = Math.round(b1) - 1;
    if (h >= l) { mLo[x] = Math.max(0, Math.min(nb - 1, l)); mHi[x] = Math.max(0, Math.min(nb - 1, h)); }
    else { const c = (b0 + b1) / 2, i = Math.max(0, Math.min(nb - 2, Math.floor(c))); mLo[x] = i; mHi[x] = -1; mFrac[x] = Math.max(0, Math.min(1, c - i)); }
  }
  return { lo: mLo, hi: mHi, frac: mFrac };
}
function mapSpecWith(m, d, out) {
  const mLo = m.lo, mHi = m.hi, mFrac = m.frac, n = out.length;
  for (let x = 0; x < n; x++) {
    const hi = mHi[x];
    if (hi >= 0) { let v = d[mLo[x]]; for (let b = mLo[x] + 1; b <= hi; b++) if (d[b] > v) v = d[b]; out[x] = v; }
    else { const i = mLo[x]; out[x] = d[i] + (d[i + 1] - d[i]) * mFrac[x]; }
  }
}
const mapSpec = (d, out) => mapSpecWith(MAP, d, out);
function colVal(d, x) {
  const hi = MAP.hi[x], lo = MAP.lo[x];
  if (hi >= 0) { let v = d[lo]; for (let b = lo + 1; b <= hi; b++) if (d[b] > v) v = d[b]; return v; }
  return d[lo] + (d[lo + 1] - d[lo]) * MAP.frac[x];
}
function buildMap() {
  fr = fRange(); frLog = st.log;
  MAP = makeMap(pw, st.fftSize, sr(), fr[0], fr[1], frLog);
  $('#fMin').value = Math.round(fr[0]); $('#fMax').value = Math.round(fr[1]);
  updateInfo();
}

function layout() {
  const r = view.getBoundingClientRect();
  if (r.width < 50 || r.height < 50) return;
  dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height;
  ML = TL + (st.energy ? EW + EGAP : 0);
  SH = Math.round(Math.max(120, Math.min(280, H * 0.32)));
  WH = H - SH;
  cssPW = W - ML - MR;
  pw = Math.max(1, Math.round(cssPW * dpr)); ph = Math.max(1, Math.round(WH * dpr));
  const setC = (c, w, h) => { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px'; };
  setC(specC, W, SH); setC(ovC, W, H);
  wfC.width = pw; wfC.height = ph;
  Object.assign(wfC.style, { left: ML + 'px', top: SH + 'px', width: pw / dpr + 'px', height: ph / dpr + 'px' });
  ring.width = pw; ring.height = ph;
  rowImg = rg.createImageData(pw, 1); rowU32 = new Uint32Array(rowImg.data.buffer);
  dbRing = new Float32Array(pw * ph).fill(FLOOR); timeRing = new Float64Array(ph); eRing = new Float32Array(ph).fill(NaN);
  writeRow = 0; filled = 0;
  row = new Float32Array(pw).fill(FLOOR); peak = new Float32Array(pw).fill(FLOOR);
  A.img = wg.createImageData(pw, ph); A.u32 = new Uint32Array(A.img.data.buffer);
  A.colMax = new Float32Array(pw); A.tmp = new Float32Array(pw); A.imgSpr = 0; A.enView = new Float32Array(ph).fill(NaN);
  A.vals = new Float32Array(pw * ph).fill(FLOOR); A.drawn = new Array(ph).fill(null); A.full = true;
  buildMap(); makeGrad(); needRecolor = true;
  if (mode === 'ana' && A.buf) { clampView(); A.ovDirty = true; }
}

function axisChanged(oldFr, oldLog) {
  buildMap();
  save();
  updateBandFilter();
  if (mode === 'ana') { A.dirty = true; A.full = true; if (oldLog !== frLog) A.ovDirty = true; return; }
  if (!dbRing) return;
  // Live: resample the stored history into the new frequency axis so it isn't lost.
  if (oldFr && (oldFr[0] !== fr[0] || oldFr[1] !== fr[1] || oldLog !== frLog)) {
    const colMap = new Int32Array(pw);
    for (let x = 0; x < pw; x++) {
      const f = t2f((x + 0.5) / pw);
      const t = oldLog ? Math.log(f / oldFr[0]) / Math.log(oldFr[1] / oldFr[0]) : (f - oldFr[0]) / (oldFr[1] - oldFr[0]);
      colMap[x] = t >= 0 && t < 1 ? Math.floor(t * pw) : -1;
    }
    const dst = new Float32Array(pw * ph).fill(FLOOR);
    for (let r = 0; r < filled; r++) {
      const base = ((writeRow + r) % ph) * pw;
      for (let x = 0; x < pw; x++) { const c = colMap[x]; if (c >= 0) dst[base + x] = dbRing[base + c]; }
    }
    dbRing = dst; peak.fill(FLOOR); needRecolor = true;
    eRing.fill(NaN);   // energy history was for the old band
  }
}
function setRange(lo, hi) {
  const old = fr.slice(), oldLog = frLog, nyq = sr() / 2;
  st.fMin = lo; st.fMax = hi >= nyq - 0.5 ? 0 : hi;
  axisChanged(old, oldLog);
}
function zoomFreq(px, d) { zoomFreqBy(px, Math.exp(d * 0.0015)); }
function zoomFreqBy(px, k) {   // k < 1 zooms in, keeping the frequency under px in place
  const f = t2f((px - ML) / cssPW), [a, b] = fr, nyq = sr() / 2;
  let lo, hi;
  if (frLog) { const la = Math.log(a), lb = Math.log(b), lf = Math.log(f); lo = Math.exp(lf - (lf - la) * k); hi = Math.exp(lf + (lb - lf) * k); }
  else { lo = f - (f - a) * k; hi = f + (b - f) * k; }
  lo = Math.max(frLog ? Math.max(sr() / st.fftSize, 1) : 0, lo); hi = Math.min(nyq, hi);
  if (hi - lo < sr() / st.fftSize * 8) return;
  setRange(lo, hi);
}
function panFreqFrom([a, b], dxCss) {   // content follows the pointer
  const dx = dxCss / cssPW, nyq = sr() / 2;
  if (frLog) {
    const k = Math.pow(b / a, -dx), min = Math.max(sr() / st.fftSize, 1); let lo = a * k, hi = b * k;
    if (lo < min) { hi *= min / lo; lo = min; } if (hi > nyq) { lo *= nyq / hi; hi = nyq; }
    setRange(lo, hi);
  } else {
    const d = -dx * (b - a); let lo = a + d, hi = b + d;
    if (lo < 0) { hi -= lo; lo = 0; } if (hi > nyq) { lo -= hi - nyq; hi = nyq; }
    setRange(lo, hi);
  }
}

