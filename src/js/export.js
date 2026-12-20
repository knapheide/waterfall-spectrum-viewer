/* ---------- data export ---------- */
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const baseName = () => mode === 'ana' && A.buf ? (A.kind === 'file' ? A.name.replace(/\.[^.]+$/, '') : 'capture') : 'live';
const r2 = v => v > -250 && isFinite(v) ? Math.round(v * 100) / 100 : null;   // dB; null = no data / digital silence
const r3 = v => Math.round(v * 1000) / 1000;
function exportMeta() {
  const ana = mode === 'ana' && A.buf;
  return {
    app: 'Waterfall Spectrum Viewer', exported_at: new Date().toISOString(),
    view: ana ? 'analysis' : 'live',
    source: ana ? { kind: A.kind, name: A.name, duration_s: r3(A.dur), channels: A.nch } : { kind: curKind || lastKind || null },
    sample_rate_hz: sr(), fft_size: st.fftSize, bin_hz: sr() / st.fftSize, window: 'blackman',
    band_hz: [r3(fr[0]), r3(fr[1])], frequency_scale: frLog ? 'log' : 'linear',
    units: 'dBFS (per-bin power normalised like the Web Audio AnalyserNode); null = no data',
  };
}
function downloadJson(obj, name) { download(new Blob([JSON.stringify(obj)], { type: 'application/json' }), name); }

function exportSpectrum() {
  const ana = mode === 'ana' && A.buf, [b0, b1] = bandBins(), binHz = sr() / st.fftSize;
  let spec, extra = {};
  if (ana) {
    if (sliceK < 0) return toast('No spectrum to export yet.');
    spec = getRow(sliceK);
    extra = { time_s: r3(sliceT), row_start_s: r3(sliceK * A.spr), row_duration_s: r3(A.spr),
              note: spec.mean ? 'level_db is max-hold over the FFT windows in this time slice; mean_db is their mean power'
                              : 'one FFT window centred on time_s' };
  } else {
    if (!curKind && !filled) return toast('No spectrum to export yet — start a source first.');
    spec = fData;
    extra = { smoothing: st.smoothing, paused: st.paused, note: 'current AnalyserNode frame (with its time smoothing)' };
  }
  const f = [], l = [], m = spec.mean ? [] : null;
  for (let b = b0; b <= b1; b++) { f.push(r3(b * binHz)); l.push(r2(spec[b])); if (m) m.push(r2(spec.mean[b])); }
  const out = { ...exportMeta(), kind: 'spectrum', ...extra, bins: { frequency_hz: f, level_db: l, ...(m ? { mean_db: m } : {}) } };
  if (st.peak) {   // the yellow line as drawn: one value per screen column
    const pf = [], pl = [];
    for (let x = 0; x < pw; x++) { pf.push(r3(t2f((x + 0.5) / pw))); pl.push(r2(peak[x])); }
    out.display_peak = { description: ana ? 'max over the visible time range, per screen column' : 'decaying peak hold, per screen column',
                         frequency_hz: pf, level_db: pl };
  }
  downloadJson(out, `spectrum-${baseName()}-${stamp()}.json`);
}
function exportBand() {
  const ana = mode === 'ana' && A.buf, t = [], l = [];
  let extra;
  if (ana) {
    const end = Math.min(A.k0 + ph, totalRows());
    for (let k = A.k0; k < end; k++) { t.push(r3((k + 0.5) * A.spr)); l.push(r2(energyOf(getRow(k)))); }
    extra = { time_reference: 'seconds from the start of the recording, centre of each row', row_duration_s: r3(A.spr),
              time_range_s: [r3(A.k0 * A.spr), r3(end * A.spr)] };
  } else {
    if (!filled) return toast('No band level history yet — start a source first.');
    const nowWall = Date.now(), nowPerf = performance.now(), newest = timeRing[writeRow], wall = [];
    let lastT = null;
    for (let r = filled - 1; r >= 0; r--) {   // oldest first
      const idx = (writeRow + r) % ph, tt = timeRing[idx];
      if (tt === lastT) continue;   // speed > 1 repeats rows
      lastT = tt;
      t.push(r3((tt - newest) / 1000)); l.push(r2(eRing[idx]));
      wall.push(new Date(nowWall - (nowPerf - tt)).toISOString());
    }
    extra = { time_reference: 'seconds relative to the newest row (negative = earlier)', wall_clock: wall };
  }
  downloadJson({ ...exportMeta(), kind: 'band_level',
    level_definition: 'total power in band_hz as RMS dBFS (full-scale sine = 0 dB), Blackman power gain corrected' +
      (ana ? '; mean power across the FFT windows of each row' : ''),
    ...extra, time_s: t, level_db: l }, `band-level-${baseName()}-${stamp()}.json`);
}
function exportWaterfall() {
  const ana = mode === 'ana' && A.buf;
  let range = `${Math.round(fr[0])}-${Math.round(fr[1])}Hz`;
  if (ana) range += `_${(A.k0 * A.spr).toFixed(2)}-${(Math.min(A.dur, (A.k0 + ph) * A.spr)).toFixed(2)}s`;
  wfC.toBlob(b => download(b, `waterfall-${baseName()}-${range}-${stamp()}.png`));
}

function savePng() {
  drawOverlay(false);
  const c = document.createElement('canvas'); c.width = ovC.width; c.height = ovC.height;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0e14'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(specC, 0, 0); g.drawImage(wfC, Math.round(ML * dpr), Math.round(SH * dpr)); g.drawImage(ovC, 0, 0);
  c.toBlob(b => download(b, `screenshot-${baseName()}-${stamp()}.png`));
}
