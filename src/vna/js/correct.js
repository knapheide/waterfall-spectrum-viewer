/* ---------- calibration and derived quantities ----------
   A raw trace is the complex ratio measured / reference per frequency: { f, re, im }.
   Impedance fixture (series R ref, device to ground): m = Z / (Z + R). Whatever the fixture's gain and loading
   errors, m stays a bilinear function of Z, so three known standards fix it exactly:
   Z = Zload · (m − mS)(mL − mO) / ((m − mO)(mL − mS)). */
let raw = null, mem = null, data = null;
const cal = { role: null, thru: null, open: null, short: null, load: null };
const cMul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cSub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cDiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };

/* Trace t at frequency f (interpolated between its points), or null outside its range. */
function sampleAt(t, f) {
  const F = t.f, n = F.length;
  if (f < F[0] * (1 - 1e-9) || f > F[n - 1] * (1 + 1e-9)) return null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m] <= f) lo = m; else hi = m; }
  const u = Math.max(0, Math.min(1, (f - F[lo]) / (F[hi] - F[lo])));
  if (u === 0) return [t.re[lo], t.im[lo]];
  if (u === 1) return [t.re[hi], t.im[hi]];
  return [t.re[lo] + u * (t.re[hi] - t.re[lo]), t.im[lo] + u * (t.im[hi] - t.im[lo])];
}
/* Which correction applies: '' (none) | 'thru' | 'open' | 'osl'. */
function calKind() {
  if (!st.calOn || cal.role !== st.role) return '';
  if (st.meas === 'T') return cal.thru ? 'thru' : '';
  return cal.open && cal.short && cal.load ? 'osl' : cal.open ? 'open' : '';
}
/* Every cal trace of the correction in use covers frequencies f0 … f1? */
function calCovers(f) {
  const used = { thru: ['thru'], open: ['open'], osl: ['open', 'short', 'load'] }[calKind()] || [];
  return used.every(k => sampleAt(cal[k], f[0]) && sampleAt(cal[k], f[f.length - 1]));
}
/* Raw trace → H (transmission) or Z and Γ (reflection). */
function derive(r) {
  const n = r.f.length, kind = calCovers(r.f) ? calKind() : '', nan = () => new Float64Array(n).fill(NaN);
  const d = { meas: st.meas, f: r.f, kind, z0: st.z0, hr: nan(), hi: nan(), gr: nan(), gi: nan() };   // h: H or Z
  d.har = r.har ? r.har.map(h => h.re.map((x, i) => Math.hypot(x, h.im[i]))) : [];   // harmonic / fundamental, as received
  for (let i = 0; i < n; i++) {
    const m = [r.re[i], r.im[i]], f = r.f[i];
    if (!isFinite(m[0])) continue;
    if (st.meas === 'T') {
      let h = kind ? cDiv(m, sampleAt(cal.thru, f)) : m;
      if (st.delay) { const a = TAU * f * st.delay / 1000; h = cMul(h, [Math.cos(a), Math.sin(a)]); }
      d.hr[i] = d.gr[i] = h[0]; d.hi[i] = d.gi[i] = h[1];
      continue;
    }
    let num, den, zs = st.z0;   // Z = zs · num / den
    if (kind === 'osl') {
      const O = sampleAt(cal.open, f), S = sampleAt(cal.short, f), L = sampleAt(cal.load, f);
      num = cMul(cSub(m, S), cSub(L, O)); den = cMul(cSub(m, O), cSub(L, S)); zs = st.zl;
    } else { num = m; den = cSub(kind ? sampleAt(cal.open, f) : [1, 0], m); }
    const zn = [num[0] * zs, num[1] * zs], zd = [den[0] * st.z0, den[1] * st.z0];
    const z = cDiv(zn, den), g = cDiv(cSub(zn, zd), [zn[0] + zd[0], zn[1] + zd[1]]);
    d.hr[i] = z[0]; d.hi[i] = z[1]; d.gr[i] = g[0]; d.gi[i] = g[1];
  }
  return d;
}

/* ---------- display formats ---------- */
const DEG = 180 / Math.PI;
const each = fn => d => Float64Array.from(d.f, (f, i) => fn(d.hr[i], d.hi[i], f, d.gr[i], d.gi[i]));
function unwrapped(d) {
  const out = new Float64Array(d.f.length); let prev = NaN;
  for (let i = 0; i < out.length; i++) {
    const p = Math.atan2(d.hi[i], d.hr[i]);
    out[i] = isNaN(prev) || isNaN(p) ? p : prev + wrapPi(p - prev);
    if (!isNaN(p)) prev = out[i];
  }
  return out;
}
function groupDelay(d) {
  const p = unwrapped(d), n = p.length;
  return p.map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return -(p[b] - p[a]) / (TAU * (d.f[b] - d.f[a])); });
}
const dB = (n, digits = 2) => v => isFinite(v) ? v.toFixed(digits) + (n === '°' ? '' : ' ') + n : '—';
const pct = v => isFinite(v) ? `${v.toFixed(1)} dB (${+(100 * Math.pow(10, v / 20)).toPrecision(3)}%)` : '—';
const eng = u => v => fmtEng(v, u);
const FMT = {
  db:     { on: 'T', name: 'Gain (dB)', get: each((r, i) => 20 * Math.log10(Math.hypot(r, i))), show: dB('dB'), min: 2, maxSpan: 140 },
  phase:  { on: 'T', name: 'Phase (°)', get: each((r, i) => Math.atan2(i, r) * DEG), show: dB('°', 1), fixed: [-180, 180], wrap: 360 },
  uphase: { on: 'T', name: 'Unwrapped phase (°)', get: d => unwrapped(d).map(x => x * DEG), show: dB('°', 1), min: 10 },
  gd:     { on: 'T', name: 'Group delay (s)', get: groupDelay, show: eng('s'), min: 1e-6 },
  mag:    { on: 'T', name: 'Gain (linear)', get: each((r, i) => Math.hypot(r, i)), show: v => fmtEng(v), min: 1e-3 },
  re:     { on: 'T', name: 'Real', get: each(r => r), show: v => fmtEng(v), min: 1e-3 },
  im:     { on: 'T', name: 'Imaginary', get: each((r, i) => i), show: v => fmtEng(v), min: 1e-3 },
  zmag:   { on: 'R', name: '|Z| (Ω)', get: each((r, i) => Math.hypot(r, i)), show: eng('Ω'), log: true, min: 0.1 },
  zphase: { on: 'R', name: 'Phase of Z (°)', get: each((r, i) => Math.atan2(i, r) * DEG), show: dB('°', 1), fixed: [-180, 180], wrap: 360 },
  r:      { on: 'R', name: 'Resistance R (Ω)', get: each(r => r), show: eng('Ω'), min: 0.01 },
  x:      { on: 'R', name: 'Reactance X (Ω)', get: each((r, i) => i), show: eng('Ω'), min: 0.01 },
  ls:     { on: 'R', name: 'Series L (H)', get: each((r, i, f) => i > 0 ? i / (TAU * f) : NaN), show: eng('H'), log: true, min: 0.1 },
  cs:     { on: 'R', name: 'Series C (F)', get: each((r, i, f) => i < 0 ? -1 / (TAU * f * i) : NaN), show: eng('F'), log: true, min: 0.1 },
  s11:    { on: 'R', name: '|Γ| (dB)', get: each((r, i, f, a, b) => 20 * Math.log10(Math.hypot(a, b))), show: dB('dB'), min: 1, maxSpan: 140 },
  gphase: { on: 'R', name: 'Phase of Γ (°)', get: each((r, i, f, a, b) => Math.atan2(b, a) * DEG), show: dB('°', 1), fixed: [-180, 180], wrap: 360 },
  swr:    { on: 'R', name: 'SWR', get: each((r, i, f, a, b) => { const g = Math.hypot(a, b); return g < 1 ? (1 + g) / (1 - g) : NaN; }), show: v => fmtEng(v), log: true, min: 0.1 },
};
// Distortion, in both kinds of measurement; THD adds up those of harmonics 2 … 5 that fit in the band
const thd = d => Float64Array.from(d.f, (_, i) => {
  let s = 0; for (const h of d.har) if (isFinite(h[i])) s += h[i] * h[i];
  return s > 0 ? 10 * Math.log10(s) : NaN;
});
Object.assign(FMT, { thd: { on: 'TR', name: 'THD (dB)', get: thd, show: pct, min: 6, maxSpan: 140, stepOnly: true } });
HARMONICS.forEach((n, k) => {
  FMT['h' + n] = { on: 'TR', name: `Harmonic ${n} (dBc)`, get: d => d.har[k] ? d.har[k].map(x => 20 * Math.log10(x)) : new Float64Array(d.f.length).fill(NaN), show: pct, min: 6, maxSpan: 140, stepOnly: true };
});
const fmts = () => st.meas === 'T' ? st.fmtT : st.fmtR;
function refresh() { data = raw ? derive(raw) : null; dirty = true; }
