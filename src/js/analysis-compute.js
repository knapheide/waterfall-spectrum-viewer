/* ---------- analysis view state ---------- */
const A = {
  buf: null, chans: null, nch: 0, len: 0, sr: 48000, dur: 0, name: '', kind: null,
  spr: 0.01, k0: 0,                      // seconds per device-pixel row, index of top row (row k covers [k*spr,(k+1)*spr))
  cache: new Map(), cacheKey: '', dirty: true, complete: false, pending: new Set(), newData: false, lastRender: 0,
  imgK0: 0, imgSpr: 0,
  pos: 0, play: null, userT: 0, vals: null, drawn: null, full: true, cmT: 0,
  ov: null, ovRows: 0, ovPending: 0, ovMin: -120, ovMax: -20, ovCanvas: document.createElement('canvas'), ovDirty: true, ovLo: 0, ovHi: 1, ovLog: false,
  img: null, u32: null, colMax: null, tmp: null,
};
const OV_N = 1024;

/* Raw (unwindowed) mono samples of one analysis window, zero-padded at the edges. */
function readFrame(dst, off, center, N) {
  const s0 = Math.round(center - N / 2), len = A.len, ch = A.chans, nch = A.nch;
  const i0 = Math.max(0, -s0), i1 = Math.min(N, len - s0);
  if (i0 > 0) dst.fill(0, off, off + Math.min(N, i0));
  if (i1 < N) dst.fill(0, off + Math.max(0, i1), off + N);
  if (i1 <= i0) return;
  if (nch === 1) { dst.set(ch[0].subarray(s0 + i0, s0 + i1), off + i0); return; }
  const inv = 1 / nch;
  for (let i = i0; i < i1; i++) { let v = 0; for (let c = 0; c < nch; c++) v += ch[c][s0 + i]; dst[off + i] = v * inv; }
}
/* Row k covers [k*spr, (k+1)*spr). When that spans more audio than one window, K windows are
   spread across it and the max power per bin is kept, so short events stay visible zoomed out. */
function framesFor(k, spr, N, maxK) {
  const span = spr * A.sr, start = k * span, K = Math.max(1, Math.min(maxK, Math.ceil(span / (N / 2))));
  const centers = new Array(K);
  for (let j = 0; j < K; j++) centers[j] = start + (j + 0.5) * span / K;
  return centers;
}
/* frames: concatenated raw windows (counts[r] of them for row r) → dB spectra, nb per row.
   Two real frames share one complex FFT. Runs on the main thread and inside the workers. */
const BAND_BLK = 16;   // bins per block of the band-power sums (see bandDb)
function spectraFromFrames(T, frames, counts, N) {
  const { re, im, win, rev, pow, sum } = T, nb = N >> 1, out = new Float32Array(counts.length * nb), sc = 1 / (4 * N * N);
  // Rows spanning several windows also get the mean power per bin (for the band level, where
  // max-hold would count a moving tone once per window). Same layout as out; null if never needed.
  const mean = counts.some(K => K > 1) ? new Float32Array(counts.length * nb) : null;
  // Linear power (the mean across windows) summed over blocks of BAND_BLK bins, nblk per row, so the
  // band level of any band costs a sum over blocks plus the bins at its two ragged edges.
  const nblk = Math.ceil(nb / BAND_BLK), blk = new Float32Array(counts.length * nblk);
  let f = 0;
  for (let r = 0; r < counts.length; r++) {
    const K = counts[r];
    pow.fill(0); sum.fill(0);
    for (let j = 0; j < K; j += 2) {
      const two = j + 1 < K, o1 = (f + j) * N;
      // windowed samples go straight to their bit-reversed slots, so fftCore needs no reordering pass
      for (let i = 0; i < N; i++) re[rev[i]] = frames[o1 + i] * win[i];
      if (two) { const o2 = o1 + N; for (let i = 0; i < N; i++) im[rev[i]] = frames[o2 + i] * win[i]; } else im.fill(0);
      fftCore(T);
      for (let b = 0; b < nb; b++) {
        const m = b ? N - b : 0, ar = re[b], ai = im[b], br = re[m], bi = im[m];
        const xr = ar + br, xi = ai - bi, p1 = xr * xr + xi * xi;   // (|X|·2)², the 4 is undone by sc
        if (p1 > pow[b]) pow[b] = p1;
        sum[b] += p1;
        if (two) { const yr = ai + bi, yi = br - ar, p2 = yr * yr + yi * yi; if (p2 > pow[b]) pow[b] = p2; sum[b] += p2; }
      }
    }
    f += K;
    const o = r * nb;
    for (let b = 0; b < nb; b++) { const p = pow[b] * sc; out[o + b] = p > 1e-30 ? 10 * Math.log10(p) : -300; }
    const p = K > 1 ? sum : pow, s = K > 1 ? sc / K : sc, ob = r * nblk;
    for (let b = 0; b < nb; b++) blk[ob + ((b / BAND_BLK) | 0)] += p[b] * s;
    if (mean) {
      if (K > 1) for (let b = 0; b < nb; b++) { const p = sum[b] * sc / K; mean[o + b] = p > 1e-30 ? 10 * Math.log10(p) : -300; }
      else mean.set(out.subarray(o, o + nb), o);
    }
  }
  out.mean = mean; out.blk = blk;   // expandos: carried alongside the max-hold spectra
  return out;
}
function computeSpan(k, spr, N, maxK) {   // synchronous, main thread
  const centers = framesFor(k, spr, N, maxK), frames = new Float32Array(centers.length * N);
  centers.forEach((c, j) => readFrame(frames, j * N, c, N));
  return spectraFromFrames(fftTables(N), frames, [centers.length], N);
}

