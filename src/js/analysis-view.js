const totalRows = () => Math.ceil(A.dur / A.spr - 1e-9);
const fitSpr = () => A.dur / ph;
const minSpr = () => Math.min(16 / A.sr, fitSpr());
function viewChanged() { A.dirty = true; A.complete = false; }
function setSpr(s) {
  s = Math.min(fitSpr(), Math.max(minSpr(), s));
  if (s !== A.spr) { A.spr = s; A.cache = new Map(); }
}
function clampView() {
  setSpr(A.spr);
  A.k0 = Math.max(0, Math.min(Math.max(0, totalRows() - ph), Math.round(A.k0)));
  viewChanged();
}
function fitTime() { setSpr(fitSpr()); A.k0 = 0; clampView(); }
function zoomTime(yCss, factor) {
  if (A.play) {   // while playing, zoom around the play position (40% down if it is off-screen)
    const yp = SH + (playTime() / A.spr - A.k0) / dpr;
    yCss = yp >= SH && yp <= H ? yp : SH + WH * 0.4;
    if (!(yp >= SH && yp <= H)) A.k0 = playTime() / A.spr - (yCss - SH) * dpr;
  }
  const r = (yCss - SH) * dpr, t = (A.k0 + r) * A.spr;
  setSpr(A.spr * factor);
  A.k0 = Math.round(t / A.spr - r); clampView();
}
const timeAtY = y => (A.k0 + Math.floor((y - SH) * dpr) + 0.5) * A.spr;

function getRowApprox(k) {
  let s = A.cache.get(k);
  if (s) return s;
  for (const m of [2, 4, 8, 16, 32]) { s = A.cache.get(k - (k % m)); if (s) return s; }
  return null;
}
function getRow(k) {
  let s = A.cache.get(k);
  if (!s) { s = computeSpan(k, A.spr, st.fftSize, 8); A.cache.set(k, s); }
  return s;
}
/* Progressive: coarse rows first (every 32nd row), then refine. Rows go to the worker pool in
   small batches; without workers they are computed here within a per-frame time budget. */
function schedule(budget) {
  const N = st.fftSize, key = A.spr + '|' + N;
  if (key !== A.cacheKey) { A.cacheKey = key; A.cache = new Map(); A.pending = new Set(); }
  const maxRows = Math.max(2 * ph + 64, Math.floor(120e6 / (N / 2 * 4 * (A.spr * A.sr > N / 2 ? 2 : 1))));
  if (A.cache.size > maxRows) {   // keep the view, a view's worth below it (look-ahead) and a margin
    const margin = Math.floor((maxRows - 2 * ph) / 2), lo = A.k0 - margin, hi = A.k0 + 2 * ph + margin;
    for (const k of A.cache.keys()) if (k < lo || k > hi) A.cache.delete(k);
  }
  const t0 = performance.now(), end = Math.min(A.k0 + ph, totalRows()), workers = pool.ok;
  let did = false, done = true, job = null;
  const flush = () => { if (job) dispatch(job); job = null; };
  scan:
  for (const s of [32, 16, 8, 4, 2, 1]) {
    for (let k = A.k0 - (A.k0 % s); k < end; k += s) {
      if (A.cache.has(k)) continue;
      done = false;
      if (A.pending.has(k)) continue;
      if (!workers) {
        A.cache.set(k, computeSpan(k, A.spr, N, 8)); did = true;
        if (performance.now() - t0 > budget) break scan;
        continue;
      }
      if (!job) { if (!poolFree()) break scan; job = { N, key, rows: [], counts: [], centers: [] }; }
      const c = framesFor(k, A.spr, N, 8);
      job.rows.push(k); job.counts.push(c.length); job.centers.push(...c); A.pending.add(k);
      if (job.rows.length >= 8 || job.centers.length * N >= 1 << 21) flush();
      if (performance.now() - t0 > budget) break scan;
    }
  }
  // While playing, compute what is about to scroll into view (up to ~2 s or one view ahead).
  if (done && A.play) {
    const aEnd = Math.min(totalRows(), end + Math.min(ph, Math.ceil(2 / A.spr)));
    ahead:
    for (let k = end; k < aEnd; k++) {
      if (A.cache.has(k) || A.pending.has(k)) continue;
      if (!workers) { A.cache.set(k, computeSpan(k, A.spr, N, 8)); if (performance.now() - t0 > budget) break; continue; }
      if (!job) { if (!poolFree()) break ahead; job = { N, key, rows: [], counts: [], centers: [] }; }
      const c = framesFor(k, A.spr, N, 8);
      job.rows.push(k); job.counts.push(c.length); job.centers.push(...c); A.pending.add(k);
      if (job.rows.length >= 8 || job.centers.length * N >= 1 << 21) flush();
      if (performance.now() - t0 > budget) break;
    }
  }
  flush();
  if (done && !A.ovPending) { A.complete = true; updateInfo(); }
  return did;
}
const reproC = document.createElement('canvas');
/* Draws the analysis waterfall incrementally: each screen row remembers which spectrum it shows
   (A.drawn) and its mapped levels (A.vals), so only new or changed rows are mapped and coloured.
   Scrolling shifts the existing rows; zooming stretches the old picture as a preview. */
function renderAna() {
  const c0 = lutRgb[0];
  if (A.imgK0 !== A.k0 || A.imgSpr !== A.spr) {
    const d = A.k0 - A.imgK0;
    if (A.imgSpr && A.imgSpr === A.spr && Math.abs(d) < ph) {   // pure scroll: move rows
      const n = ph - Math.abs(d), u = A.u32, v = A.vals, dr = A.drawn, en = A.enView;
      if (d > 0) { u.copyWithin(0, d * pw); v.copyWithin(0, d * pw); dr.copyWithin(0, d); en.copyWithin(0, d); }
      else if (d < 0) { u.copyWithin(-d * pw, 0, n * pw); v.copyWithin(-d * pw, 0, n * pw); dr.copyWithin(-d, 0, n); en.copyWithin(-d, 0, n); }
      const r0 = d > 0 ? n : 0, r1 = d > 0 ? ph : -d;
      u.fill(lut[0], r0 * pw, r1 * pw); v.fill(FLOOR, r0 * pw, r1 * pw); dr.fill(null, r0, r1); en.fill(NaN, r0, r1);
      // same move on the canvas (GPU copy), so only rows that change need uploading
      wg.imageSmoothingEnabled = false;
      wg.drawImage(wfC, 0, -d);
      wg.fillStyle = `rgb(${c0[0]},${c0[1]},${c0[2]})`; wg.fillRect(0, r0, pw, r1 - r0);
    } else {   // zoom (or first draw): stretch what is on screen as an instant preview
      reproC.width = pw; reproC.height = ph;
      reproC.getContext('2d').drawImage(wfC, 0, 0);
      wg.fillStyle = `rgb(${c0[0]},${c0[1]},${c0[2]})`; wg.fillRect(0, 0, pw, ph);
      if (A.imgSpr) {
        const ratio = A.imgSpr / A.spr;
        wg.imageSmoothingEnabled = ratio > 1;
        wg.drawImage(reproC, 0, 0, pw, ph, 0, A.imgK0 * ratio - A.k0, pw, ph * ratio);
      }
      A.img = wg.getImageData(0, 0, pw, ph); A.u32 = new Uint32Array(A.img.data.buffer);
      A.vals.fill(FLOOR); A.drawn.fill(null); A.enView.fill(NaN);
    }
    A.imgK0 = A.k0; A.imgSpr = A.spr;
  }
  if (A.full) { A.full = false; A.drawn.fill(null); }   // colours, levels or frequency axis changed
  const u = A.u32, vals = A.vals, dr = A.drawn, en = A.enView, total = totalRows();
  let dMin = ph, dMax = -1;
  for (let r = 0; r < ph; r++) {
    const k = A.k0 + r, base = r * pw;
    if (k >= total) {
      if (dr[r] !== 'bg') { u.fill(BGPX, base, base + pw); vals.fill(FLOOR, base, base + pw); dr[r] = 'bg'; en[r] = NaN; if (r < dMin) dMin = r; dMax = r; }
      continue;
    }
    const spec = getRowApprox(k);
    if (!spec || spec === dr[r]) continue;
    if (r < dMin) dMin = r; dMax = r;
    const rv = vals.subarray(base, base + pw);
    mapSpec(spec, rv);
    for (let x = 0; x < pw; x++) u[base + x] = lut[level(rv[x])];
    dr[r] = spec;
    en[r] = st.energy ? energyOf(spec) : NaN;
  }
  if (dMax >= dMin) wg.putImageData(A.img, 0, 0, 0, dMin, pw, dMax - dMin + 1);   // upload changed rows only
  // peak line = max over the visible time (a few times a second while playing)
  const now = performance.now();
  if (A.play && now - A.cmT < 300) return;
  A.cmT = now;
  const cm = A.colMax; cm.fill(FLOOR);
  for (let r = 0; r < ph; r++) {
    if (!dr[r] || dr[r] === 'bg') continue;
    const base = r * pw;
    for (let x = 0; x < pw; x++) { const v = vals[base + x]; if (v > cm[x]) cm[x] = v; }
  }
  peak.set(cm);
}
/* The overview's rows go to the worker pool (in jobs of 64) ahead of the view's, so the view opens
   without waiting for it; the strip shows blank until all rows are in. Without workers: computed here. */
function computeOverview() {
  const rows = Math.max(1, Math.min(1024, Math.ceil(A.len / 256))), nb = OV_N / 2, spr = A.dur / rows;
  A.ov = new Float32Array(rows * nb).fill(-300); A.ovRows = rows; A.ovPending = 0; A.ovMin = -120; A.ovMax = -20;
  if (pool.ok) {
    for (let r0 = 0; r0 < rows; r0 += 64) {
      const job = { N: OV_N, key: 'ov', ov: A.ov, rows: [], counts: [], centers: [] };
      for (let r = r0; r < Math.min(rows, r0 + 64); r++) {
        const c = framesFor(r, spr, OV_N, 16);
        job.rows.push(r); job.counts.push(c.length); job.centers.push(...c);
      }
      dispatch(job); A.ovPending++;
    }
    A.ovDirty = true;
  } else {
    for (let r = 0; r < rows; r++) A.ov.set(computeSpan(r, spr, OV_N, 16), r * nb);
    overviewDone();
  }
}
function overviewDone() {
  // The overview is only for navigation, so it gets its own contrast instead of floor/ceiling.
  const smp = []; for (let i = 0; i < A.ov.length; i += 7) if (A.ov[i] > -250) smp.push(A.ov[i]);
  smp.sort((x, y) => x - y);
  A.ovMin = smp.length ? smp[Math.floor(smp.length * 0.3)] - 3 : -120;
  A.ovMax = smp.length ? Math.max(A.ovMin + 20, smp[Math.floor(smp.length * 0.9995)]) : -20;
  A.ovDirty = true;
}
function renderOverview() {
  const ow = Math.max(1, Math.round(OVW * dpr)), rows = A.ovRows, nb = OV_N / 2;
  A.ovLog = st.log; A.ovHi = A.sr / 2; A.ovLo = st.log ? Math.max(20, A.sr / OV_N) : 0;
  const m = makeMap(ow, OV_N, A.sr, A.ovLo, A.ovHi, A.ovLog), tmp = new Float32Array(ow);
  const c = A.ovCanvas; c.width = ow; c.height = rows;
  const g = c.getContext('2d'), img = g.createImageData(ow, rows), u = new Uint32Array(img.data.buffer);
  const k = 255 / (A.ovMax - A.ovMin);
  for (let r = 0; r < rows; r++) {
    mapSpecWith(m, A.ov.subarray(r * nb, (r + 1) * nb), tmp);
    for (let x = 0; x < ow; x++) { const t = (tmp[x] - A.ovMin) * k; u[r * ow + x] = lut[t <= 0 ? 0 : t >= 255 ? 255 : t | 0]; }
  }
  g.putImageData(img, 0, 0);
}

function enterAnalysis(buf, name, kind) {
  stopPlay(); stopSource(); clearZoomHist();
  Object.assign(A, { buf, nch: buf.numberOfChannels, len: buf.length, sr: buf.sampleRate, dur: buf.duration,
                     name, kind, pos: 0, k0: 0, cache: new Map(), cacheKey: '', pending: new Set(), imgK0: 0, imgSpr: 0 });
  A.chans = Array.from({ length: A.nch }, (_, i) => buf.getChannelData(i));
  mode = 'ana'; MR = MR_ANA;
  document.body.classList.add('mode-ana');
  $('#splash').hidden = true;
  layout();
  computeOverview();
  fitTime();
  updateAnaBar(); updateSourceButtons(); updateInfo();
}
function exitAnalysis(resume = true) {
  stopPlay(); clearZoomHist();
  mode = 'live'; MR = MR_LIVE;
  A.buf = A.chans = A.ov = null; A.cache = new Map(); A.pending = new Set();
  document.body.classList.remove('mode-ana');
  layout(); updateSourceButtons(); updateInfo();
  if (resume) {
    if (lastKind === 'mic') startMic($('#dev').value || undefined);
    else if (lastKind === 'test') startTest();
    else $('#splash').hidden = false;
  }
}
function analyseCapture() {
  if (!actx || capLen < actx.sampleRate * 0.2) return toast('Nothing captured yet — start the mic or test signal first.');
  const buf = captureBuffer(), what = curKind || lastKind;
  resetCapture();
  enterAnalysis(buf, `${what === 'mic' ? 'Mic' : 'Test'} capture · ${new Date().toLocaleTimeString()}`, what);
  A.k0 = totalRows();   // start at the most recent audio
  clampView();
  A.pos = Math.max(0, A.dur - 5);
}

/* playback of the analysed audio */
const playTime = () => A.play ? Math.min(A.dur, A.play.t0 + (actx.currentTime - A.play.c0)) : A.pos;
function playFrom(t) {
  stopPlay();
  if (t >= A.dur - 0.02) t = 0;
  if (actx.state !== 'running') actx.resume();
  const n = actx.createBufferSource(); n.buffer = A.buf; n.connect(bandInput()); n.start(0, t);
  A.play = { n, t0: t, c0: actx.currentTime }; A.userT = 0;
  n.onended = () => { if (A.play && A.play.n === n) { A.pos = playTime(); A.play = null; updateAnaBar(); } };
  updateAnaBar();
}
/* "Visible band only": playback runs through 8th-order Butterworth high- and low-pass filters at the edges
   of the visible frequency range (-3 dB at each edge, flat in between). They follow zoom and pan while playing. */
const BW_Q = [0.5098, 0.6013, 0.9000, 2.5629];   // Q of the four biquads of an 8th-order Butterworth (Web Audio wants them in dB)
let band = null;
function bandInput() {
  if (!band) {
    const mk = type => BW_Q.map(q => { const f = actx.createBiquadFilter(); f.type = type; f.Q.value = 20 * Math.log10(q); return f; });
    band = { in: actx.createGain(), hp: mk('highpass'), lp: mk('lowpass'), wiring: '' };
    updateBandFilter();
  }
  return band.in;
}
function updateBandFilter() {
  if (!band) return;
  const nyq = actx.sampleRate / 2, lo = fr[0], hi = fr[1];
  const useHp = st.playBand && lo >= 1, useLp = st.playBand && hi < nyq * 0.98;
  const t = actx.currentTime;
  for (const f of band.hp) f.frequency.setTargetAtTime(Math.min(lo, nyq * 0.98), t, 0.01);
  for (const f of band.lp) f.frequency.setTargetAtTime(Math.min(hi, nyq * 0.98), t, 0.01);
  const wiring = `${useHp}${useLp}`;
  if (wiring === band.wiring) return;
  band.wiring = wiring;
  const chain = [band.in, ...(useHp ? band.hp : []), ...(useLp ? band.lp : []), actx.destination];
  for (const n of [band.in, ...band.hp, ...band.lp]) n.disconnect();
  for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
}
function stopPlay() {
  if (A.play) { const n = A.play.n; A.pos = playTime(); A.play = null; try { n.stop(); } catch (e) {} }
  updateAnaBar();
}
function togglePlay() { A.play ? stopPlay() : playFrom(A.pos); }
function seek(t) { A.pos = Math.max(0, Math.min(A.dur, t)); if (A.play) playFrom(A.pos); }
function updateAnaBar() {
  if (!A.buf) return;
  $('#anaName').textContent = A.name; $('#anaName').title = A.name;
  $('#bPlay').textContent = A.play ? 'Pause' : 'Play'; $('#bPlay').classList.toggle('on', !!A.play);
}
function saveWav() {
  const b = A.buf, nch = b.numberOfChannels, len = b.length, rate = b.sampleRate;
  const ab = new ArrayBuffer(44 + len * nch * 2), v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + len * nch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * nch * 2, true); v.setUint16(32, nch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, len * nch * 2, true);
  const ch = Array.from({ length: nch }, (_, i) => b.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < nch; c++) {
    const s = Math.max(-1, Math.min(1, ch[c][i])); v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true); o += 2;
  }
  const base = A.kind === 'file' ? A.name.replace(/\.[^.]+$/, '') : 'capture-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  download(new Blob([ab], { type: 'audio/wav' }), base + '.wav');
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

