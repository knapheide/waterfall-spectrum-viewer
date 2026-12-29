/* ---------- stimulus and vector detection (pure functions) ----------
   Phases are referred to the stimulus: a path that delays by d samples measures as e^(-jωd). */
function makeGrid(start, stop, n, scale) {
  const f = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    f[i] = scale === 'log' ? start * Math.pow(stop / start, t) : start + (stop - start) * t;
  }
  return f;
}
function fadeEnds(x, nIn, nOut) {
  for (let i = 0; i < nIn; i++) x[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / nIn);
  for (let i = 0; i < nOut; i++) x[x.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / nOut);
}
function chirp(f0, f1, dur, rate, amp, scale) {
  const n = Math.round(dur * rate), x = new Float32Array(n), T = n / rate, k = Math.log(f1 / f0);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    x[i] = amp * Math.sin(TAU * (scale === 'log' ? f0 * T / k * (Math.exp(k * t / T) - 1) : f0 * t + (f1 - f0) * t * t / (2 * T)));
  }
  fadeEnds(x, Math.min(n >> 3, Math.round(2 * rate / f0)), Math.min(n >> 4, Math.round(0.004 * rate)));
  return x;
}

/* Stepped sine: phase-continuous tones back to back. Each point settles, then is integrated over m samples. */
const GUARD = 64;
function planStepped(f, rate, amp, ifbw, settleMs) {
  const pts = [];
  let n = 0, ph = 0;
  for (const fk of f) {
    const settle = Math.ceil(Math.max(settleMs / 1000, 2 / fk) * rate);
    // Hann window: noise bandwidth 1.5 / T. At least 5 whole cycles keeps the mirror frequency out.
    const m = Math.round(Math.max(5, Math.ceil(1.5 / ifbw * fk)) * rate / fk);
    pts.push({ f: fk, n, settle, m, ph });
    const len = settle + m + GUARD;
    ph = (ph + TAU * fk / rate * len) % TAU; n += len;
  }
  const buf = new Float32Array(n);
  for (const p of pts) {
    const w = TAU * p.f / rate, end = p.n + p.settle + p.m + GUARD;
    for (let i = p.n; i < end; i++) buf[i] = amp * Math.cos(p.ph + w * (i - p.n));
  }
  const ramp = Math.min(Math.round(0.005 * rate), pts[0].settle);
  fadeEnds(buf, ramp, GUARD);
  return { kind: 'step', buf, pts, f, amp, rate, tail: 0 };
}
/* Chirp: covers a little more than the band; X is its spectrum at the measured frequencies. */
function planChirp(f, rate, amp, dur, scale) {
  const f0 = f[0] * 0.8, f1 = Math.min(f[f.length - 1] * 1.15, 0.495 * rate);
  const buf = chirp(f0, f1, dur, rate, amp, scale);
  return { kind: 'chirp', buf, f, amp, rate, tail: Math.round(0.3 * rate) };
}

/* Hann-weighted phasor of x at f over m samples from i0; phase 0 is at sample iRef. */
function lockIn(x, i0, m, f, rate, iRef) {
  const w = TAU * f / rate, cw = Math.cos(w), sw = Math.sin(w), v = TAU / m, cv = Math.cos(v), sv = Math.sin(v);
  let c = Math.cos(w * (i0 - iRef)), s = Math.sin(w * (i0 - iRef)), hc = Math.cos(v / 2), hs = Math.sin(v / 2), re = 0, im = 0;
  for (let i = 0; i < m; i++) {
    const y = x[i0 + i] * (1 - hc);
    re += y * c; im -= y * s;
    let t = c * cw - s * sw; s = s * cw + c * sw; c = t;
    t = hc * cv - hs * sv; hs = hs * cv + hc * sv; hc = t;
  }
  return [2 * re / m, 2 * im / m];
}
/* Spectrum of x[i0 … i0+n) at one exact frequency; phase 0 is at sample iRef. */
function dtft(x, i0, n, f, rate, iRef) {
  const w = TAU * f / rate, cw = Math.cos(w), sw = Math.sin(w);
  let c = Math.cos(w * (i0 - iRef)), s = Math.sin(w * (i0 - iRef)), re = 0, im = 0;
  for (let i = i0, e = i0 + n; i < e; i++) {
    re += x[i] * c; im -= x[i] * s;
    const t = c * cw - s * sw; s = s * cw + c * sw; c = t;
  }
  return [re, im];
}

/* Delay of probe x in recording y by cross-correlation. conf = peak / rms: noise alone stays below about 5. */
const MIN_CONF = 8;
function findDelay(y, x, maxLag) {
  const N = 1 << Math.ceil(Math.log2(y.length + x.length)), T = fftTables(N);
  T.re.fill(0); T.im.fill(0); T.re.set(x); fft(T);
  const xr = T.re.slice(), xi = T.im.slice();
  T.re.fill(0); T.im.fill(0); T.re.set(y); fft(T);
  for (let i = 0; i < N; i++) {   // conj(Y·X*): a forward transform of this is the (real) correlation
    const r = T.re[i] * xr[i] + T.im[i] * xi[i], m = T.im[i] * xr[i] - T.re[i] * xi[i];
    T.re[i] = r; T.im[i] = -m;
  }
  fft(T);
  let best = 0, lag = 0, sum = 0;
  for (let i = 0; i < maxLag; i++) { const a = Math.abs(T.re[i]); sum += a * a; if (a > best) { best = a; lag = i; } }
  return { lag, conf: best > 0 ? best / Math.sqrt(sum / maxLag) : 0 };
}
