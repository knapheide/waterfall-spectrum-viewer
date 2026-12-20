$('#bMic').onclick = () => startMic($('#dev').value || undefined);
$('#bFile').onclick = () => $('#fileIn').click();
$('#bTest').onclick = startTest;
$('#bStop').onclick = stopSource;
$('#bAna').onclick = analyseCapture;
$('#fileIn').onchange = e => { const f = e.target.files[0]; if (f) startFile(f); e.target.value = ''; };
$('#dev').onchange = e => startMic(e.target.value);
document.querySelectorAll('#splash [data-act]').forEach(b => b.onclick = () =>
  ({ mic: () => startMic(), file: () => $('#fileIn').click(), test: startTest })[b.dataset.act]());
$('#fft').onchange = e => { st.fftSize = +e.target.value; applyAnalyser(); if (mode === 'ana') viewChanged(); };
$('#smooth').oninput = e => { st.smoothing = +e.target.value; if (analyser) analyser.smoothingTimeConstant = st.smoothing; save(); };
$('#minDb').oninput = e => { const v = +e.target.value; setDb(v, Math.max(st.maxDb, v + 5)); };
$('#maxDb').oninput = e => { const v = +e.target.value; setDb(Math.min(st.minDb, v - 5), v); };
$('#bAuto').onclick = autoLevel;
$('#scale').onchange = e => { const old = fr.slice(), ol = frLog; st.log = e.target.value === 'log'; axisChanged(old, ol); };
$('#fMin').onchange = $('#fMax').onchange = () => {
  const lo = +$('#fMin').value, hi = +$('#fMax').value;
  if (!(hi > lo)) { $('#fMin').value = Math.round(fr[0]); $('#fMax').value = Math.round(fr[1]); return toast('Max frequency must be above min.'); }
  setRange(lo, hi);
};
$('#cmap').onchange = e => { st.cmap = e.target.value; buildLut(); makeGrad(); needRecolor = true; A.ovDirty = true; save(); };
$('#speed').onchange = e => { st.speed = +e.target.value; save(); };
$('#peak').onchange = e => { st.peak = e.target.checked; if (mode === 'live') peak.fill(FLOOR); save(); };
$('#energy').onchange = e => { st.energy = e.target.checked; save(); layout(); A.full = true; };
$('#enScale').onchange = e => { st.enLin = e.target.value === 'lin'; save(); };
$('#playBand').onchange = e => { st.playBand = e.target.checked; updateBandFilter(); save(); };
$('#mon').onchange = e => { st.monitor = e.target.checked; applyMonitor(); save(); };
$('#bPause').onclick = togglePause;
$('#bClear').onclick = clearHistory;
$('#bPng').onclick = savePng;
$('#bExpSpec').onclick = exportSpectrum;
$('#bExpBand').onclick = exportBand;
$('#bExpWf').onclick = exportWaterfall;
$('#bZoomBack').onclick = zoomBack;
$('#bLive').onclick = () => exitAnalysis(true);
$('#bPlay').onclick = togglePlay;
$('#bFit').onclick = resetView;
$('#bWav').onclick = saveWav;

document.addEventListener('keydown', e => {
  if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase(), ana = mode === 'ana' && A.buf;
  if (k === 'l') { $('#scale').value = st.log ? 'lin' : 'log'; $('#scale').onchange({ target: $('#scale') }); }
  else if (k === 'a') autoLevel();
  else if (k === 's') savePng();
  else if (k === 'backspace') { e.preventDefault(); zoomBack(); }
  else if (k === 'escape' && drag) { drag = null; }
  else if (!ana) {
    if (k === ' ') { e.preventDefault(); togglePause(); }
    else if (k === 'c') clearHistory();
    else if (k === 'enter') analyseCapture();
  } else {
    A.userT = performance.now();
    const scroll = d => { A.k0 += d; clampView(); };
    if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (k === 'escape') exitAnalysis(true);
    else if (k === 'f') resetView();
    else if (k === 'b') { $('#playBand').checked = !st.playBand; $('#playBand').onchange({ target: $('#playBand') }); }
    else if (k === 'home') scroll(-1e12);
    else if (k === 'end') scroll(1e12);
    else if (k === 'arrowup') { e.preventDefault(); scroll(-Math.round(ph / 10)); }
    else if (k === 'arrowdown') { e.preventDefault(); scroll(Math.round(ph / 10)); }
    else if (k === 'pageup') { e.preventDefault(); scroll(-Math.round(ph * 0.9)); }
    else if (k === 'pagedown') { e.preventDefault(); scroll(Math.round(ph * 0.9)); }
    else if (k === '+' || k === '=') zoomTime(SH + WH / 2, 1 / 1.5);
    else if (k === '-' || k === '_') zoomAt({ x: ML + cssPW / 2, y: SH + WH / 2 }, 1.5, 'time');
  }
});

