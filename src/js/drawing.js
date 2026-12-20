/* ---------- drawing ---------- */
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}
function freqTicks() {
  const [a, b] = fr, out = [];
  if (frLog) {
    for (let dec = Math.pow(10, Math.floor(Math.log10(a))); dec <= b; dec *= 10)
      for (const m of [1, 2, 5]) { const f = dec * m; if (f >= a && f <= b) out.push(f); }
    if (out.length >= 3) return out;
    out.length = 0;
  }
  const step = niceStep((b - a) / Math.max(2, cssPW / 90));
  for (let f = Math.ceil(a / step) * step; f <= b + 1e-9; f += step) out.push(f);
  return out;
}
const fmtTick = f => f >= 1000 ? +(f / 1000).toFixed(3) + 'k' : String(+f.toFixed(1));
const fmtHz = f => f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 2 : 3) + ' kHz' : f.toFixed(1) + ' Hz';
const fmtDb = v => v > -250 ? v.toFixed(1) + ' dB' : '—';
const dbToPow = v => Math.pow(10, v / 10);   // band level dB → linear power (full-scale sine = 1)
const fmtPow = p => p >= 0.01 && p < 1000 ? String(+p.toPrecision(3)) : p.toExponential(2);
// band level as shown in readouts: linear power (with dB alongside) when the panel is linear
const fmtBand = v => !(v > -250) ? '—' : st.enLin ? `${fmtPow(dbToPow(v))} (${fmtDb(v)})` : fmtDb(v);
function fmtTime(t, dec = 2) {
  const p = Math.pow(10, dec); t = Math.round(Math.max(0, t) * p) / p;
  const m = Math.floor(t / 60), s = (t - m * 60).toFixed(dec);
  return m + ':' + s.padStart(dec ? dec + 3 : 2, '0');
}
function makeGrad() {
  const y0 = SPEC_TOP, y1 = SH - SPEC_AXIS;
  fillGrad = sg.createLinearGradient(0, y1, 0, y0);
  for (let i = 0; i <= 8; i++) { const c = lutRgb[Math.round(i / 8 * 255)]; fillGrad.addColorStop(i / 8, `rgba(${c[0]},${c[1]},${c[2]},${0.25 + i / 8 * 0.45})`); }
}

let sliceT = 0, sliceK = -1;
function drawSpectrum() {
  const g = sg, x0 = ML, x1 = W - MR, y0 = SPEC_TOP, y1 = SH - SPEC_AXIS, h = y1 - y0, rng = st.maxDb - st.minDb;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#0b0e14'; g.fillRect(0, 0, W, SH);
  g.fillStyle = '#0e131c'; g.fillRect(x0, y0, cssPW, h);
  g.font = '11px system-ui, sans-serif'; g.lineWidth = 1;
  const dbStep = niceStep(rng / Math.max(2, h / 28));
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let d = Math.ceil(st.minDb / dbStep) * dbStep; d <= st.maxDb + 1e-9; d += dbStep) {
    const y = Math.round(y1 - (d - st.minDb) / rng * h) + 0.5;
    g.strokeStyle = '#1c2433'; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    g.fillStyle = '#8592a8'; g.fillText(String(+d.toFixed(1)), x0 - 6, y);
  }
  g.textAlign = 'center'; g.textBaseline = 'top';
  let lastR = -1e9;
  for (const f of freqTicks()) {
    const x = Math.round(x0 + f2t(f) * cssPW) + 0.5;
    g.strokeStyle = '#1c2433'; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
    const s = fmtTick(f), w = g.measureText(s).width;
    if (x - w / 2 > lastR + 6 && x + w / 2 < x1 + 10) { g.fillStyle = '#8592a8'; g.fillText(s, x, y1 + 5); lastR = x + w / 2; }
  }
  g.textAlign = 'left'; g.fillStyle = '#5d6a80'; g.fillText('Hz', 6, y1 + 5);
  g.textBaseline = 'top'; g.fillText('dBFS', 6, 2);
  g.save(); g.beginPath(); g.rect(x0, y0, cssPW, h); g.clip();
  const yOf = v => y1 - (v - st.minDb) / rng * h;
  g.beginPath(); g.moveTo(x0, y1 + 2);
  for (let i = 0; i < pw; i++) g.lineTo(x0 + (i + 0.5) / dpr, yOf(row[i]));
  g.lineTo(x1, y1 + 2); g.closePath();
  g.fillStyle = fillGrad; g.fill();
  g.beginPath();
  for (let i = 0; i < pw; i++) { const x = x0 + (i + 0.5) / dpr, y = yOf(row[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.strokeStyle = '#e6edf7'; g.lineWidth = 1.1; g.stroke();
  if (st.peak) {
    g.beginPath();
    for (let i = 0; i < pw; i++) { const x = x0 + (i + 0.5) / dpr, y = yOf(peak[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.strokeStyle = 'rgba(255,196,77,.75)'; g.lineWidth = 1; g.stroke();
  }
  g.restore();
  g.strokeStyle = '#2a3446'; g.strokeRect(x0 + 0.5, y0 + 0.5, cssPW - 1, h - 1);
  if (mode === 'ana') {
    g.textAlign = 'right'; g.textBaseline = 'top'; g.fillStyle = '#c3cede';
    g.fillText(`slice @ ${fmtTime(sliceT, 3)}` + (st.peak ? '   ·   peak = max over visible time' : ''), x1 - 8, y0 + 6);
  }
}

function drawWaterfall() {
  wg.imageSmoothingEnabled = false;
  wg.drawImage(ring, 0, writeRow, pw, ph - writeRow, 0, 0, pw, ph - writeRow);
  if (writeRow > 0) wg.drawImage(ring, 0, 0, pw, writeRow, 0, ph - writeRow, pw, writeRow);
}

const NICE_T = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
const ANA_T = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
const fmtSec = s => s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : (+s.toFixed(1)) + 's';
let hover = null;
const ovX = () => W - MR + 8;

function drawTimeAxisLive(g) {
  if (filled <= 1) return;
  const newest = timeRing[writeRow], span = (newest - timeRing[(writeRow + filled - 1) % ph]) / 1000;
  const want = span / (filled / dpr) * 55;
  const step = NICE_T.find(s => s >= want) || 3600;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  let prevK = 0;
  for (let y = 1; y < filled; y++) {
    const k = Math.floor((newest - timeRing[(writeRow + y) % ph]) / 1000 / step);
    if (k !== prevK) {
      prevK = k;
      const yc = Math.round(SH + y / dpr) + 0.5;
      if (yc > SH + 18 && yc < H - 6) {
        g.strokeStyle = '#3a465c'; g.beginPath(); g.moveTo(TL - 5, yc); g.lineTo(TL, yc); g.stroke();
        g.fillStyle = '#8592a8'; g.fillText('-' + fmtSec(k * step), TL - 7, yc);
      }
    }
  }
}
function drawTimeAxisAna(g) {
  const t0 = A.k0 * A.spr, t1 = Math.min(A.dur, (A.k0 + ph) * A.spr);
  const step = ANA_T.find(s => s >= A.spr * dpr * 55) || 3600;
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let i = Math.ceil(t0 / step - 1e-9); i * step <= t1 + 1e-9; i++) {
    const yc = Math.round(SH + (i * step / A.spr - A.k0) / dpr) + 0.5;
    if (yc < SH + 16 || yc > H - 6) continue;
    g.strokeStyle = '#3a465c'; g.beginPath(); g.moveTo(TL - 5, yc); g.lineTo(TL, yc); g.stroke();
    g.fillStyle = '#8592a8'; g.fillText(fmtTime(i * step, dec), TL - 7, yc);
  }
  // play position
  const pt = playTime(), yp = SH + (pt / A.spr - A.k0) / dpr;
  if (yp >= SH && yp <= H) {
    g.strokeStyle = A.play ? '#7fc0ff' : 'rgba(127,192,255,.6)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(TL - 6, yp); g.lineTo(W - MR, yp); g.stroke(); g.lineWidth = 1;
    g.fillStyle = '#7fc0ff'; g.beginPath(); g.moveTo(TL - 7, yp - 4); g.lineTo(TL - 1, yp); g.lineTo(TL - 7, yp + 4); g.fill();
  }
  // overview strip with the current viewport
  const ox = ovX(), oy = SH, ow = OVW, oh = H - SH;
  g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillStyle = '#5d6a80'; g.fillText('overview', ox + ow, SH - 4);
  g.imageSmoothingEnabled = true; g.drawImage(A.ovCanvas, ox, oy, ow, oh);
  const ovT = f => Math.max(0, Math.min(1, A.ovLog ? Math.log(Math.max(f, A.ovLo) / A.ovLo) / Math.log(A.ovHi / A.ovLo) : (f - A.ovLo) / (A.ovHi - A.ovLo)));
  const vy0 = oy + Math.min(1, t0 / A.dur) * oh, vy1 = oy + Math.min(1, (A.k0 + ph) * A.spr / A.dur) * oh;
  const vx0 = ox + ovT(fr[0]) * ow, vx1 = ox + ovT(fr[1]) * ow;
  g.fillStyle = 'rgba(5,7,12,.55)';
  g.fillRect(ox, oy, ow, vy0 - oy); g.fillRect(ox, vy1, ow, oy + oh - vy1);
  g.fillRect(ox, vy0, vx0 - ox, vy1 - vy0); g.fillRect(vx1, vy0, ox + ow - vx1, vy1 - vy0);
  g.strokeStyle = '#fff'; g.strokeRect(vx0 + 0.5, vy0 + 0.5, Math.max(1, vx1 - vx0 - 1), Math.max(2, vy1 - vy0 - 1));
  const py = oy + pt / A.dur * oh;
  g.strokeStyle = '#7fc0ff'; g.beginPath(); g.moveTo(ox - 3, py); g.lineTo(ox + ow, py); g.stroke();
  g.strokeStyle = '#2a3446'; g.strokeRect(ox + 0.5, oy + 0.5, ow - 1, oh - 1);
}

const energyAt = r => mode === 'ana' && A.buf ? A.enView[r] : r < filled ? eRing[(writeRow + r) % ph] : NaN;
let enRange = [-80, 0], enLinRange = [0, 1];
function drawEnergy(g) {
  const x0 = TL, w = EW, y0 = SH, h = H - SH, lin = st.enLin;
  g.fillStyle = '#0e131c'; g.fillRect(x0, y0, w, h);
  const n = mode === 'ana' && A.buf ? Math.min(ph, totalRows() - A.k0) : filled;
  let mx = -Infinity, mn = Infinity;
  for (let r = 0; r < n; r++) { const v = energyAt(r); if (v > -250) { if (v > mx) mx = v; if (v < mn) mn = v; } }
  if (mx > -Infinity) {
    if (lin) {   // own scale: from 0 to a round value just above the loudest visible row
      const p = dbToPow(mx) * 1.05 || 1e-30, step = niceStep(p / 3);
      enLinRange = [0, Math.ceil(p / step) * step];
    } else {   // own scale: 10 dB steps around what is visible, at most 90 dB tall
      const top = Math.ceil((mx + 2) / 10) * 10, bot = Math.min(top - 20, Math.max(Math.floor((mn - 2) / 10) * 10, top - 90));
      enRange = [bot, top];
    }
  }
  const [bot, top] = lin ? enLinRange : enRange;
  const X = lin ? v => x0 + Math.max(0, Math.min(1, dbToPow(v) / top)) * w
                : v => x0 + Math.max(0, Math.min(1, (v - bot) / (top - bot))) * w;
  const step = niceStep((top - bot) / 3);
  // linear tick labels are shown as multiples of a power of ten when the values are very small or large
  const ex = lin ? Math.floor(Math.log10(top) + 1e-9) : 0, sc = lin && (ex < -2 || ex > 2) ? Math.pow(10, ex) : 1;
  g.font = '10px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
  for (let i = Math.ceil(bot / step - 1e-9); i * step <= top * (1 + 1e-9); i++) {
    const d = i * step, x = Math.round(lin ? x0 + d / top * w : X(d)) + 0.5;
    g.strokeStyle = '#1c2433'; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, H); g.stroke();
    if (x > x0 + 8 && x < x0 + w - 8) { g.fillStyle = '#8592a8'; g.fillText(lin ? String(+(d / sc).toPrecision(3)) : String(d), x, SH - SPEC_AXIS + 5); }
  }
  // filled trace, one point per device row; gaps where there is no data yet
  g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  const runs = [];
  let cur = null;
  for (let r = 0; r < n; r++) {
    const v = energyAt(r);
    if (v > -250) { const y = y0 + (r + 0.5) / dpr; if (!cur) runs.push(cur = []); cur.push(X(v), y); } else cur = null;
  }
  g.fillStyle = 'rgba(77,163,255,.28)'; g.strokeStyle = '#9cc9ff'; g.lineWidth = 1;
  for (const pts of runs) {
    g.beginPath(); g.moveTo(x0, pts[1]);
    for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.lineTo(x0, pts[pts.length - 1]); g.closePath(); g.fill();
    g.beginPath(); for (let i = 0; i < pts.length; i += 2) i ? g.lineTo(pts[i], pts[i + 1]) : g.moveTo(pts[i], pts[i + 1]); g.stroke();
  }
  g.restore();
  g.strokeStyle = '#2a3446'; g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
  // title inside the top of the panel
  g.font = '10px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
  const title = !lin ? 'band level' : sc === 1 ? 'band power' : `band power ×1e${ex}`;
  g.fillStyle = 'rgba(14,19,28,.85)'; g.fillRect(x0 + 1, y0 + 1, Math.min(w - 2, g.measureText(title).width + 8), 14);
  g.fillStyle = '#8592a8'; g.fillText(title, x0 + 4, y0 + 3);
  g.font = '11px system-ui, sans-serif';
}
const inEnergy = p => st.energy && p.x >= TL && p.x < TL + EW && p.y >= SH;

function drawOverlay(withCursor) {
  const g = og;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  g.font = '11px system-ui, sans-serif'; g.lineWidth = 1;
  g.strokeStyle = 'rgba(255,255,255,.07)';
  for (const f of freqTicks()) { const x = Math.round(ML + f2t(f) * cssPW) + 0.5; g.beginPath(); g.moveTo(x, SH); g.lineTo(x, H); g.stroke(); }
  g.fillStyle = '#5d6a80'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('time', 6, SH + 2);
  if (st.energy) drawEnergy(g);
  if (mode === 'ana' && A.buf) drawTimeAxisAna(g); else drawTimeAxisLive(g);

  readout.style.display = 'none';
  if (withCursor && drag && drag.kind === 'box' && drag.moved) return drawBox(g, drag);
  if (!withCursor || !hover) return;
  const { x, y } = hover;
  if (inEnergy(hover)) {   // hovering the energy panel: time + band level
    const r = Math.floor((y - SH) * dpr), v = energyAt(r);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(TL, Math.round(y) + 0.5); g.lineTo(W - MR, Math.round(y) + 0.5); g.stroke(); g.setLineDash([]);
    let when = '';
    if (mode === 'ana' && A.buf) { if (A.k0 + r < totalRows()) when = fmtTime((A.k0 + r + 0.5) * A.spr, 3); }
    else if (r < filled) when = '-' + ((timeRing[writeRow] - timeRing[(writeRow + r) % ph]) / 1000).toFixed(2) + ' s';
    if (!when) return;
    readout.innerHTML = `<b>band ${fmtBand(v)}</b><br>${when} · ${fmtTick(fr[0])}–${fmtTick(fr[1])} Hz`;
    readout.style.display = 'block';
    readout.style.left = (x + 14) + 'px';
    readout.style.top = Math.max(4, Math.min(H - readout.offsetHeight - 4, y + 14)) + 'px';
    return;
  }
  if (x < ML || x > W - MR) return;
  const t = (x - ML) / cssPW, f = t2f(t), col = Math.min(pw - 1, Math.max(0, Math.floor(t * pw)));
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([4, 3]);
  g.beginPath(); g.moveTo(Math.round(x) + 0.5, SPEC_TOP); g.lineTo(Math.round(x) + 0.5, H); g.stroke();
  let html = `<b>${fmtHz(f)}</b>`;
  const hline = () => { g.beginPath(); g.moveTo(y >= SH && st.energy ? TL : ML, Math.round(y) + 0.5); g.lineTo(W - MR, Math.round(y) + 0.5); g.stroke(); };
  if (mode === 'ana' && A.buf) {
    if (y >= SH) {
      hline();
      const k = A.k0 + Math.floor((y - SH) * dpr);
      if (k < totalRows()) { const spec = getRowApprox(k); html += `<br>${fmtTime((k + 0.5) * A.spr, 3)} · <b>${spec ? fmtDb(colVal(spec, col)) : '…'}</b>` + (st.energy && spec ? `<br>band ${fmtBand(energyOf(spec))}` : ''); }
    } else {
      html += `<br>slice ${fmtDb(row[col])}` + (st.peak ? ` · view max ${fmtDb(peak[col])}` : '');
    }
  } else {
    html += `<br>live ${fmtDb(row[col])}` + (st.peak ? ` · peak ${fmtDb(peak[col])}` : '') + (st.energy ? `<br>band ${fmtBand(liveEnergy)}` : '');
    if (y >= SH) {
      hline();
      const r = Math.floor((y - SH) * dpr);
      if (r < filled) {
        const idx = (writeRow + r) % ph, v = dbRing[idx * pw + col];
        html += `<br>at -${((timeRing[writeRow] - timeRing[idx]) / 1000).toFixed(2)} s: <b>${fmtDb(v)}</b>` + (st.energy ? `<br>band ${fmtBand(eRing[idx])}` : '');
      }
    }
  }
  if (y >= SPEC_TOP && y <= SH - SPEC_AXIS) {
    hline();
    html += `<br>cursor ${(st.minDb + (SH - SPEC_AXIS - y) / (SH - SPEC_AXIS - SPEC_TOP) * (st.maxDb - st.minDb)).toFixed(1)} dB`;
  }
  g.setLineDash([]);
  readout.innerHTML = html; readout.style.display = 'block';
  const rw = readout.offsetWidth, rh = readout.offsetHeight;
  readout.style.left = (x + 14 + rw > W - MR ? x - 14 - rw : x + 14) + 'px';
  readout.style.top = Math.max(4, Math.min(H - rh - 4, y + 14)) + 'px';
}

