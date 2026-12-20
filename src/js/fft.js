/* ---------- FFT (radix-2, used by the analysis view) ---------- */
const FFTT = {};
function fftTables(N) {
  if (FFTT[N]) return FFTT[N];
  const bits = Math.round(Math.log2(N)), rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = Math.sin(2 * Math.PI * i / N); }
  const win = new Float64Array(N);   // Blackman, same as the Web Audio AnalyserNode → levels match live view
  for (let n = 0; n < N; n++) { const a = 2 * Math.PI * n / N; win[n] = 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a); }
  return FFTT[N] = { N, rev, cos, sin, win, re: new Float64Array(N), im: new Float64Array(N), pow: new Float64Array(N / 2), sum: new Float64Array(N / 2) };
}
function fft(T) {
  const { N, rev, cos, sin, re, im } = T;
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, c = cos[k], s = sin[k];
        const tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

