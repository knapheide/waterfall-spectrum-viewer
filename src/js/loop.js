/* ---------- main loop ---------- */
let last = performance.now(), acc = 0, rowCount = 0, rowRate = 0, rateT = last, lastTimeStr = '';
function liveFrame(now, dt) {
  if (analyser && curKind && !st.paused) {
    analyser.getFloatFrequencyData(fData);
    for (let i = 0; i < fData.length; i++) if (!(fData[i] > FLOOR)) fData[i] = FLOOR;
    mapSpec(fData, row);
    { const [b0, b1] = bandBins(); liveEnergy = bandDb(fData, b0, b1); }
    const decay = PEAK_DECAY * dt;
    for (let x = 0; x < pw; x++) { const p = peak[x] - decay; peak[x] = row[x] > p ? row[x] : p; }
    acc += st.speed;
    while (acc >= 1) { acc -= 1; pushRow(now); }
  }
  if (needRecolor) { needRecolor = false; recolorAll(); }
  drawWaterfall();
}
function anaFrame() {
  if (needRecolor) { needRecolor = false; A.dirty = true; A.full = true; }
  if (A.play && !drag && !pinch && performance.now() - A.userT > 1200) {
    // follow the play position: it rides 40% down the view and the waterfall scrolls under it
    const r = playTime() / A.spr - A.k0;
    if (r > ph * 0.4 || r < 0) { const k0 = Math.round(playTime() / A.spr - ph * 0.4); if (k0 !== A.k0) { A.k0 = k0; clampView(); } }
  }
  if (!A.complete && schedule(8)) A.newData = true;
  const now = performance.now();
  if (A.dirty || (A.newData && (A.complete || now - A.lastRender > 90))) {
    A.dirty = A.newData = false; A.lastRender = now; renderAna();
  }
  if (A.ovDirty) { A.ovDirty = false; renderOverview(); }
  // spectrum panel: slice under the cursor, otherwise at the play position
  const hk = hover && !drag && hover.y >= SH && hover.x >= ML && hover.x <= W - MR ? A.k0 + Math.floor((hover.y - SH) * dpr) : -1;
  const k = hk >= 0 ? hk : Math.min(totalRows() - 1, Math.floor(playTime() / A.spr));
  if (k >= 0 && k < totalRows()) { mapSpec(getRow(k), row); sliceT = (k + 0.5) * A.spr; sliceK = k; } else { row.fill(FLOOR); sliceK = -1; }
  const ts = `${fmtTime(playTime(), 2)} / ${fmtTime(A.dur, 2)}`;
  if (ts !== lastTimeStr) { lastTimeStr = ts; $('#anaTime').textContent = ts; }
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!dbRing) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (mode === 'ana' && A.buf) anaFrame(); else liveFrame(now, dt);
  if (now - rateT > 1000) { rowRate = rowCount * 1000 / (now - rateT); rowCount = 0; rateT = now; updateInfo(); }
  drawSpectrum(); drawOverlay(true);
}

