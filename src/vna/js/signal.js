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
/* Chirp, always logarithmic: there the n-th harmonic of a distorting device is the same chirp played ln(n)·T/k
   early, so after deconvolution it forms its own echo ahead of the linear impulse response and can be cut off.
   The chirp starts an octave low so that the cut's edge effects stay below the measured band. */
function planChirp(f, rate, amp, dur) {
  const f0 = f[0] * 0.5, f1 = Math.min(f[f.length - 1] * 1.15, 0.495 * rate);
  const buf = chirp(f0, f1, dur, rate, amp, 'log'), tail = Math.round(0.3 * rate);
  const early = Math.log(2) * buf.length / Math.log(f1 / f0);   // lead of the second harmonic, samples
  return { kind: 'chirp', buf, f, amp, rate, tail, f0, f1, early, X: null };
}
function spectrum(x, N) {
  const T = fftTables(N);
  T.re.fill(0); T.im.fill(0); T.re.set(x); fft(T);
  return { re: T.re.slice(0, N / 2 + 1), im: T.im.slice(0, N / 2 + 1) };
}
/* Linear response of the path that produced recording y from a chirp plan, without the harmonics the path added.
   Returns a function of frequency; phase is relative to a delay of d samples. */
function chirpResponse(plan, y, d) {
  const { rate } = plan, N = 1 << Math.ceil(Math.log2((plan.buf.length + plan.tail + d) * 1.5)), H = N / 2;
  if (!plan.X || plan.X.N !== N) plan.X = { N, ...spectrum(plan.buf, N) };
  const X = plan.X, Y = spectrum(y, N), T = fftTables(N), re = T.re, im = T.im;
  const a = Math.ceil(plan.f0 * 1.15 / rate * N), b = Math.min(H - 1, Math.floor(plan.f1 * 0.97 / rate * N));
  for (let i = a; i <= b; i++) {   // Y / X, with the delay taken out
    const xr = X.re[i], xi = X.im[i], p = xr * xr + xi * xi, r = (Y.re[i] * xr + Y.im[i] * xi) / p, m = (Y.im[i] * xr - Y.re[i] * xi) / p;
    const w = TAU * ((i * d) % N) / N, c = Math.cos(w), s = Math.sin(w);
    re[i] = r * c - m * s; im[i] = r * s + m * c;
  }
  // Outside the chirp's band nothing is known: continue smoothly, so that the band edges don't ring into the cut.
  for (let i = 0; i < a; i++) { re[i] = re[a]; im[i] = im[a] * i / a; }
  for (let i = b + 1; i <= H; i++) { re[i] = re[b]; im[i] = im[b] * (H - i) / (H - b); }
  // Inverse transform: forward transform of the conjugate, whose result is real.
  im[0] = im[H] = 0;
  for (let i = 1; i < H; i++) { re[N - i] = re[i]; im[N - i] = im[i]; im[i] = -im[i]; }
  fft(T);
  // Keep from well after the second harmonic's echo until the response has decayed.
  const lo = Math.ceil(0.75 * plan.early), mid = 0.25 * plan.early, hi = plan.tail + (plan.buf.length >> 1), fade = hi * 0.8;
  const h = new Float64Array(lo + hi);
  for (let i = 0; i < h.length; i++) {
    const t = i - lo, u = t < -mid ? (t + lo) / (lo - mid) : t > fade ? (hi - t) / (hi - fade) : 1;
    h[i] = re[t < 0 ? N + t : t] / N * (0.5 - 0.5 * Math.cos(Math.PI * u));
  }
  return f => dtft(h, 0, h.length, f, rate, lo);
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

/* Harmonics 2 … 5 of the tone at f in x, as complex ratios to its fundamental (NaN above the usable band).
   Phases are taken relative to the fundamental's, so averages don't depend on a drifting delay. */
const HARMONICS = [2, 3, 4, 5];
function harmonics(x, i0, m, f, rate) {
  const [a, b] = lockIn(x, i0, m, f, rate, i0), w = TAU * f / rate, r = new Float64Array(m), th = Math.atan2(b, a), A = Math.hypot(a, b);
  for (let i = 0; i < m; i++) r[i] = x[i0 + i] - a * Math.cos(w * i) + b * Math.sin(w * i);   // without the fundamental
  return HARMONICS.map(n => {
    if (n * f > 0.45 * rate || !(A > 1e-6)) return [NaN, NaN];
    const [p, q] = lockIn(r, 0, m, n * f, rate, 0), c = Math.cos(n * th), s = Math.sin(n * th);
    return [(p * c + q * s) / A, (q * c - p * s) / A];
  });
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
