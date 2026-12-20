/* ---------- FFT (radix-2², used by the analysis view) ----------
   Decimation in time, two radix-2 stages per pass (one extra radix-2 pass first when log2 N is odd).
   Each pass reads its twiddles in order from one contiguous table and walks the data in order,
   which matters more than the arithmetic for large N. Forward transform, in place on T.re / T.im. */
const FFTT = {};
function fftTables(N) {
  if (FFTT[N]) return FFTT[N];
  const bits = Math.round(Math.log2(N)), rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  // Twiddles for each pass of span h (h = 4, 16, … or 8, 32, … after the first pass): for j < h,
  // w(2h)^j and w(4h)^j as cos, sin pairs, where w(n) = e^(-2πi/n).
  const h1 = bits & 1 ? 2 : 4;
  let len = 0; for (let h = h1; h * 4 <= N; h *= 4) len += 4 * h;
  const tw = new Float64Array(len);
  for (let h = h1, o = 0; h * 4 <= N; h *= 4)
    for (let j = 0; j < h; j++) {
      const a1 = -Math.PI * j / h, a2 = -Math.PI * j / (2 * h);
      tw[o++] = Math.cos(a1); tw[o++] = Math.sin(a1); tw[o++] = Math.cos(a2); tw[o++] = Math.sin(a2);
    }
  const win = new Float64Array(N);   // Blackman, same as the Web Audio AnalyserNode → levels match live view
  for (let n = 0; n < N; n++) { const a = 2 * Math.PI * n / N; win[n] = 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a); }
  return FFTT[N] = { N, odd: bits & 1, rev, tw, win, re: new Float64Array(N), im: new Float64Array(N), pow: new Float64Array(N / 2), sum: new Float64Array(N / 2) };
}
/* Transform of natural-order input in T.re / T.im. */
function fft(T) {
  const { N, rev, re, im } = T;
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  fftCore(T);
}
/* Transform of input already in bit-reversed order (index i stored at rev[i]); output in natural order. */
function fftCore(T) {
  const { N, tw, re, im } = T;
  if (N < 4) { if (N === 2) { const r = re[1], m = im[1]; re[1] = re[0] - r; im[1] = im[0] - m; re[0] += r; im[0] += m; } return; }
  let h;
  if (T.odd) {   // one radix-2 pass (span 1)
    for (let a = 0; a < N; a += 2) { const b = a + 1, r = re[b], m = im[b]; re[b] = re[a] - r; im[b] = im[a] - m; re[a] += r; im[a] += m; }
    h = 2;
  } else {       // first radix-2² pass (span 1): all twiddles are 1 or -i
    for (let i = 0; i < N; i += 4) {
      const a0r = re[i], a0i = im[i], a1r = re[i + 1], a1i = im[i + 1], a2r = re[i + 2], a2i = im[i + 2], a3r = re[i + 3], a3i = im[i + 3];
      const t0r = a0r + a1r, t0i = a0i + a1i, t1r = a0r - a1r, t1i = a0i - a1i;
      const t2r = a2r + a3r, t2i = a2i + a3i, t3r = a2r - a3r, t3i = a2i - a3i;
      re[i] = t0r + t2r; im[i] = t0i + t2i; re[i + 2] = t0r - t2r; im[i + 2] = t0i - t2i;
      re[i + 1] = t1r + t3i; im[i + 1] = t1i - t3r; re[i + 3] = t1r - t3i; im[i + 3] = t1i + t3r;
    }
    h = 4;
  }
  for (let o = 0; h * 4 <= N; o += 4 * h, h *= 4) {
    const q = 4 * h;
    for (let g = 0; g < N; g += q) {
      for (let j = 0, t = o; j < h; j++, t += 4) {
        const c1 = tw[t], s1 = tw[t + 1], c2 = tw[t + 2], s2 = tw[t + 3];
        const i0 = g + j, i1 = i0 + h, i2 = i1 + h, i3 = i2 + h;
        // first stage: (i0, i1) and (i2, i3) with w(2h)^j
        let r = re[i1], m = im[i1]; const b1r = r * c1 - m * s1, b1i = r * s1 + m * c1;
        r = re[i3]; m = im[i3]; const b3r = r * c1 - m * s1, b3i = r * s1 + m * c1;
        const a0r = re[i0], a0i = im[i0], a2r = re[i2], a2i = im[i2];
        const t0r = a0r + b1r, t0i = a0i + b1i, t1r = a0r - b1r, t1i = a0i - b1i;
        const t2r = a2r + b3r, t2i = a2i + b3i, t3r = a2r - b3r, t3i = a2i - b3i;
        // second stage: (i0, i2) with w(4h)^j, (i1, i3) with w(4h)^(j+h) = -i·w(4h)^j
        const ur = t2r * c2 - t2i * s2, ui = t2r * s2 + t2i * c2;
        const vr = t3r * c2 - t3i * s2, vi = t3r * s2 + t3i * c2;
        re[i0] = t0r + ur; im[i0] = t0i + ui; re[i2] = t0r - ur; im[i2] = t0i - ui;
        re[i1] = t1r + vi; im[i1] = t1i - vr; re[i3] = t1r - vi; im[i3] = t1i + vr;
      }
    }
  }
}
