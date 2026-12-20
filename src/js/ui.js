/* ---------- UI ---------- */
function updateInfo() {
  const binHz = sr() / st.fftSize;
  let s = `${sr()} Hz · ${binHz.toFixed(2)} Hz/bin · ${(st.fftSize / sr() * 1000).toFixed(0)} ms window`;
  if (mode === 'ana' && A.buf) s += ` · showing ${fmtTime(Math.min(A.dur, ph * A.spr), 2)}` + (A.complete ? '' : ' · rendering…');
  else {
    s += curKind && !st.paused ? ` · ${Math.round(rowRate)} rows/s` : st.paused ? ' · paused' : '';
    const capS = actx ? capLen / actx.sampleRate : 0, b = $('#bAna');
    b.classList.toggle('idle', capS < 0.2);   // space stays reserved so the header doesn't reflow
    b.textContent = `Analyse ${fmtTime(capS, 0)}`;
  }
  $('#info').textContent = s;
}
let toastT;
function toast(msg, info = false, ms = 9000) {
  const t = $('#toast'); t.textContent = msg; t.className = info ? 'info' : ''; t.style.display = 'block';
  clearTimeout(toastT); toastT = setTimeout(hideToast, ms);
}
function hideToast() { $('#toast').style.display = 'none'; }

function syncControls() {
  $('#fft').value = st.fftSize; $('#smooth').value = st.smoothing;
  $('#minDb').value = st.minDb; $('#maxDb').value = st.maxDb;
  $('#minDbO').textContent = st.minDb + ' dB'; $('#maxDbO').textContent = st.maxDb + ' dB';
  $('#scale').value = st.log ? 'log' : 'lin'; $('#cmap').value = st.cmap; $('#speed').value = st.speed;
  $('#peak').checked = st.peak; $('#mon').checked = st.monitor; $('#energy').checked = st.energy; $('#enScale').value = st.enLin ? 'lin' : 'db'; $('#playBand').checked = st.playBand;
  $('#bPause').classList.toggle('on', st.paused); $('#bPause').textContent = st.paused ? 'Resume' : 'Pause';
}
for (let n = 256; n <= 32768; n *= 2) { const o = document.createElement('option'); o.value = n; o.textContent = n; $('#fft').appendChild(o); }
for (const k of Object.keys(CMAPS)) { const o = document.createElement('option'); o.value = k; o.textContent = k[0].toUpperCase() + k.slice(1); $('#cmap').appendChild(o); }

function setDb(min, max) {
  st.minDb = Math.max(-180, Math.min(-10, Math.round(min)));
  st.maxDb = Math.max(st.minDb + 5, Math.min(20, Math.round(max)));
  syncControls(); needRecolor = true; save();
}
function togglePause() { st.paused = !st.paused; syncControls(); updateInfo(); }
function autoLevel() {
  const v = [], stride = Math.max(1, Math.floor(pw / 512));
  if (mode === 'ana' && A.buf) {   // everything currently visible
    const end = Math.min(ph, totalRows() - A.k0), step = Math.max(1, Math.floor(end / 200));
    for (let r = 0; r < end; r += step) {
      const spec = getRowApprox(A.k0 + r); if (!spec) continue;
      mapSpec(spec, A.tmp);
      for (let x = 0; x < pw; x += stride) if (A.tmp[x] > -200) v.push(A.tmp[x]);
    }
  } else {   // the last ~2 s of history plus the live row, so one quiet frame doesn't skew it
    for (const x of row) if (x > -200) v.push(x);
    const n = Math.min(filled, Math.round(rowRate * 2) || 120);
    for (let r = 0; r < n; r++) {
      const base = ((writeRow + r) % ph) * pw;
      for (let x = 0; x < pw; x += stride) { const d = dbRing[base + x]; if (d > -200) v.push(d); }
    }
  }
  v.sort((a, b) => a - b);
  if (v.length < 10) return toast('No signal to level against yet.');
  const lo = v[Math.floor(v.length * 0.1)], hi = v[Math.floor(v.length * 0.9995)];
  setDb(Math.floor((lo - 10) / 5) * 5, Math.ceil((hi + 5) / 5) * 5);
}
function clearHistory() { dbRing.fill(FLOOR); eRing.fill(NaN); timeRing.fill(0); filled = 0; peak.fill(FLOOR); needRecolor = true; resetCapture(); updateInfo(); }
