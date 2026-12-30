/* ---------- plots ---------- */
const view = $('#view'), canvas = $('#plot'), g = canvas.getContext('2d');
const COL = { bg: '#0b0e14', plot: '#0e131c', grid: '#1c2433', edge: '#2a3446', dim: '#8592a8', text: '#d7deea', mem: '#a17be0', mark: '#ffc44d', trace: ['#4da3ff', '#3fd0a0'] };
let dirty = true, W = 0, H = 0, dpr = 1, plots = [], polarBox = null;
let markers = [], active = -1, hoverF = null;
const yView = [null, null];   // manual vertical range per plot (log10 units on log axes); null = automatic

const xSpan = () => {
  const f = raw ? raw.f : null;
  return f ? [f[0], f[f.length - 1]] : [st.start, st.stop];
};
const f2x = (p, f) => { const [a, b] = xSpan(); return p.x + p.w * (st.scale === 'log' ? Math.log(f / a) / Math.log(b / a) : (f - a) / (b - a)); };
const x2f = (p, x) => { const [a, b] = xSpan(), t = Math.max(0, Math.min(1, (x - p.x) / p.w)); return st.scale === 'log' ? a * Math.pow(b / a, t) : a + (b - a) * t; };
const nearest = f => { let b = 0; const F = raw.f; for (let i = 1; i < F.length; i++) if (Math.abs(F[i] - f) < Math.abs(F[b] - f)) b = i; return b; };
const niceStep = r => { const p = Math.pow(10, Math.floor(Math.log10(r))), m = r / p; return p * (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10); };
function logTicks(a, b, many) {
  const out = [];
  for (let e = Math.floor(Math.log10(a)); e <= Math.ceil(Math.log10(b)); e++)
    for (const m of many ? [1, 2, 5] : [1]) { const v = m * Math.pow(10, e); if (v >= a * 0.9999 && v <= b * 1.0001) out.push(v); }
  return out;
}
function linTicks(a, b, n) {
  const s = niceStep((b - a) / Math.max(1, n)), out = [];
  for (let k = Math.ceil(a / s - 1e-6); k * s <= b + s * 1e-6; k++) out.push(k * s);
  return out;
}

function layout() {
  dpr = window.devicePixelRatio || 1; W = view.clientWidth; H = view.clientHeight;
  const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; }
  const side = st.polar && W > 760 ? Math.min(W * 0.4, H) : 0, h = (H - 20 - 2 * 22) / 2;
  plots = [0, 1].map(k => ({ k, x: 66, y: 10 + k * (h + 32), w: W - side - 66 - 14, h: h - 5 }));
  polarBox = side ? { x: W - side / 2, y: H / 2, r: Math.max(20, side / 2 - 26) } : null;
}
function autoRange(F, arrs) {
  if (F.fixed) return F.fixed;
  let lo = Infinity, hi = -Infinity;
  for (const a of arrs) for (const v of a) if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo > hi) return F.log ? [0, 3] : [-1, 1];
  if (F.maxSpan) lo = Math.max(lo, hi - F.maxSpan);
  const mid = (lo + hi) / 2, span = Math.max(hi - lo, F.min) * 1.12;
  return [mid - span / 2, mid + span / 2];
}
function line(p, f, y, wrap) {   // y in pixels, NaN breaks the line
  g.beginPath(); let pen = false, prev = 0;
  for (let i = 0; i < f.length; i++) {
    if (!isFinite(y[i])) { pen = false; continue; }
    if (pen && wrap && Math.abs(y[i] - prev) > wrap / 2) pen = false;
    const x = f2x(p, f[i]); pen ? g.lineTo(x, y[i]) : g.moveTo(x, y[i]); pen = true; prev = y[i];
  }
  g.stroke();
}
function drawPlot(p) {
  const F = FMT[fmts()[p.k]], tr = v => F.log ? Math.log10(v) : v;
  const val = data && F.get(data), vm = mem && mem.meas === st.meas ? F.get(mem) : null;
  const [lo, hi] = p.range = yView[p.k] || autoRange(F, [val, vm].filter(Boolean).map(a => a.map(tr)));
  const Y = p.Y = v => p.y + p.h * (1 - (tr(v) - lo) / (hi - lo));
  g.fillStyle = COL.plot; g.fillRect(p.x, p.y, p.w, p.h);
  g.font = '11px system-ui, sans-serif'; g.lineWidth = 1;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  const n = p.h / 34;
  let ticks;
  if (F.fixed && !yView[p.k]) ticks = [-180, -90, 0, 90, 180];
  else if (F.log) { ticks = logTicks(Math.pow(10, lo), Math.pow(10, hi), hi - lo < n / 2); if (ticks.length < 3) ticks = linTicks(Math.pow(10, lo), Math.pow(10, hi), n); }
  else ticks = linTicks(lo, hi, n);
  // precision that tells neighbouring ticks apart
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1, big = Math.max(...ticks.map(Math.abs), 1e-30);
  const dig = Math.max(3, Math.min(8, Math.ceil(Math.log10(big / step)) + 1));
  for (const v of ticks) {
    const y = Math.round(Y(v)) + 0.5;
    if (y < p.y || y > p.y + p.h + 1) continue;
    g.strokeStyle = COL.grid; g.beginPath(); g.moveTo(p.x, y); g.lineTo(p.x + p.w, y); g.stroke();
    g.fillStyle = COL.dim; g.fillText(fmtEng(Math.abs(v) < step * 1e-6 ? 0 : v, '', dig).trim(), p.x - 6, y);
  }
  g.textAlign = 'center'; g.textBaseline = 'top';
  const [fa, fb] = xSpan();
  let fx = st.scale === 'log' ? logTicks(fa, fb, true) : linTicks(fa, fb, p.w / 80), last = -1e9;
  if (fx.length < 3) fx = linTicks(fa, fb, p.w / 90);
  for (const f of fx) {
    const x = Math.round(f2x(p, f)) + 0.5, s = fmtEng(f, '', 5).trim(), w = g.measureText(s).width;
    g.strokeStyle = COL.grid; g.beginPath(); g.moveTo(x, p.y); g.lineTo(x, p.y + p.h); g.stroke();
    if (x - w / 2 > last + 8 && x + w / 2 < p.x + p.w + 12) { g.fillStyle = COL.dim; g.fillText(s, x, p.y + p.h + 5); last = x + w / 2; }
  }
  g.textAlign = 'left'; g.fillStyle = COL.dim; g.fillText('Hz', 6, p.y + p.h + 5);
  g.save(); g.beginPath(); g.rect(p.x, p.y, p.w, p.h); g.clip();
  const wrapPx = F.wrap ? F.wrap / (hi - lo) * p.h : 0;
  if (vm) { g.strokeStyle = COL.mem; g.lineWidth = 1.2; line(p, mem.f, vm.map(Y), wrapPx); }
  if (val) {
    g.strokeStyle = COL.trace[p.k]; g.lineWidth = 1.7; line(p, data.f, val.map(Y), wrapPx);
    markers.forEach((m, k) => {
      const i = nearest(m.f), x = f2x(p, data.f[i]), y = Y(val[i]);
      g.strokeStyle = k === active ? 'rgba(255,196,77,.55)' : 'rgba(255,196,77,.22)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, p.y); g.lineTo(x, p.y + p.h); g.stroke();
      if (!isFinite(y)) return;
      g.fillStyle = COL.mark; g.beginPath(); g.arc(x, y, 3.5, 0, TAU); g.fill();
      g.textBaseline = y < p.y + 20 ? 'top' : 'bottom'; g.fillText(k + 1, x + 6, y);
    });
  }
  g.restore();
  if (F.stepOnly && st.stim === 'chirp' && !(val && val.some(isFinite))) {
    g.fillStyle = COL.dim; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Distortion needs the stepped sine stimulus', p.x + p.w / 2, p.y + p.h / 2);
  }
  g.strokeStyle = COL.edge; g.lineWidth = 1; g.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
  g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = COL.trace[p.k]; g.fillText(F.name, p.x + 8, p.y + 7);
  if (vm) { const w = g.measureText(F.name).width; g.fillStyle = COL.mem; g.fillText('stored', p.x + 20 + w, p.y + 7); }
}
function drawPolar(b) {
  const { x, y, r } = b, smith = st.meas === 'R';
  g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = COL.plot; g.fill();
  let R = 1;
  if (!smith) {
    let m = 0; for (const d of [data, mem && mem.meas === st.meas ? mem : null]) if (d) for (let i = 0; i < d.f.length; i++) { const a = Math.hypot(d.gr[i], d.gi[i]); if (a > m) m = a; }
    if (m > 0) R = niceStep(m / 4 * 1.001) * 4;
  }
  g.save(); g.clip(); g.strokeStyle = '#263145'; g.lineWidth = 1;
  const circle = (cx, cy, cr) => { g.beginPath(); g.arc(cx, cy, cr, 0, TAU); g.stroke(); };
  g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.stroke();
  if (smith) {
    for (const v of [0.2, 0.5, 1, 2, 5]) {
      circle(x + r * v / (1 + v), y, r / (1 + v));
      circle(x + r, y - r / v, r / v); circle(x + r, y + r / v, r / v);
    }
  } else {
    for (let k = 1; k < 4; k++) circle(x, y, r * k / 4);
    for (let a = 30; a < 180; a += 30) { const c = Math.cos(a / DEG) * r, s = Math.sin(a / DEG) * r; g.beginPath(); g.moveTo(x - c, y - s); g.lineTo(x + c, y + s); g.stroke(); }
  }
  const path = (d, col, w) => {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); let pen = false;
    for (let i = 0; i < d.f.length; i++) {
      if (!isFinite(d.gr[i])) { pen = false; continue; }
      const px = x + d.gr[i] / R * r, py = y - d.gi[i] / R * r; pen ? g.lineTo(px, py) : g.moveTo(px, py); pen = true;
    }
    g.stroke();
  };
  if (mem && mem.meas === st.meas) path(mem, COL.mem, 1.2);
  if (data) {
    path(data, COL.trace[0], 1.7);
    g.font = '11px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillStyle = COL.mark;
    markers.forEach((m, k) => {
      const i = nearest(m.f); if (!isFinite(data.gr[i])) return;
      const px = x + data.gr[i] / R * r, py = y - data.gi[i] / R * r;
      g.beginPath(); g.arc(px, py, 3.5, 0, TAU); g.fill(); g.fillText(k + 1, px + 6, py - 2);
    });
  }
  g.restore();
  g.strokeStyle = COL.edge; circle(x, y, r);
  g.font = '11px system-ui, sans-serif'; g.fillStyle = COL.dim; g.textBaseline = 'middle';
  if (smith) {
    g.textAlign = 'center';
    for (const v of [0.2, 0.5, 1, 2, 5]) g.fillText(fmtEng(v * st.z0, '', 3).trim(), x + r * (v - 1) / (v + 1), y + 8);
    g.fillText(`Γ, centre ${fmtEng(st.z0, 'Ω')}`, x, y + r + 14);
  } else { g.textAlign = 'center'; g.fillText(`Outer circle = ${fmtEng(R).trim()}`, x, y + r + 14); }
  g.restore();
}
function draw() {
  layout();
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
  plots.forEach(drawPlot);
  if (polarBox) drawPolar(polarBox);
  if (run && progress) { g.fillStyle = COL.mark; g.fillRect(plots[0].x, 4, plots[0].w * progress, 2); }
}

/* ---------- markers ---------- */
function markerText(f) {
  if (!data) return '—';
  const i = nearest(f);
  return `${fmtHz(data.f[i])}  ` + fmts().map(k => FMT[k].show(FMT[k].get(data)[i])).join('  ');
}
/* Extremes and half-power bandwidth on the magnitude (gain, or |Z|). */
function magDb() { return Array.from(data.f, (_, i) => 20 * Math.log10(Math.hypot(data.hr[i], data.hi[i]))); }
function findExtreme(sign) {
  if (!data) return -1;
  let b = -1; const v = magDb();
  v.forEach((x, i) => { if (isFinite(x) && (b < 0 || sign * x > sign * v[b])) b = i; });
  return b;
}
function bandwidth() {   // -3 dB points either side of the maximum, interpolated; null if one is outside the sweep
  const p = findExtreme(1); if (p < 0) return null;
  const v = magDb(), lim = v[p] - 10 * Math.log10(2), edge = dir => {
    for (let i = p + dir; i >= 0 && i < v.length; i += dir)
      if (v[i] <= lim) { const j = i - dir, u = (v[j] - lim) / (v[j] - v[i]); return data.f[j] * Math.pow(data.f[i] / data.f[j], u); }
    return null;
  };
  return { peak: data.f[p], lo: edge(-1), hi: edge(1) };
}
