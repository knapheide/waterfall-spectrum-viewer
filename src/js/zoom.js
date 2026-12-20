/* Box zoom with a history so each zoom can be undone. */
const zoomHist = [];
function pushZoom() {
  zoomHist.push({ fr: fr.slice(), log: frLog, ana: mode === 'ana' && !!A.buf, spr: A.spr, k0: A.k0 });
  if (zoomHist.length > 50) zoomHist.shift();
  $('#bZoomBack').disabled = false;
}
function clearZoomHist() { zoomHist.length = 0; $('#bZoomBack').disabled = true; }
function zoomBack() {
  const z = zoomHist.pop();
  $('#bZoomBack').disabled = !zoomHist.length;
  if (!z) return;
  if (z.log === st.log) setRange(z.fr[0], z.fr[1]);
  if (z.ana && mode === 'ana' && A.buf) { setSpr(z.spr); A.k0 = z.k0; clampView(); }
}
/* The box being dragged, clamped to the plot. Over the waterfall in the analysis view it selects
   time and frequency; elsewhere (live view, spectrum panel) it is a frequency band. */
function boxOf(d) {
  const x0 = Math.max(ML, Math.min(d.x, d.cx)), x1 = Math.min(W - MR, Math.max(d.x, d.cx));
  const timeBox = mode === 'ana' && A.buf && d.wf;
  const y0 = timeBox ? Math.max(SH, Math.min(d.y, d.cy)) : SPEC_TOP, y1 = timeBox ? Math.min(H, Math.max(d.y, d.cy)) : H;
  return { x0, x1, y0, y1, timeBox, useX: x1 - x0 >= 6, useY: timeBox && y1 - y0 >= 6 };
}
function applyBox(d) {
  const b = boxOf(d);
  if (!b.useX && !b.useY) return;
  pushZoom();
  if (b.useX) {
    let lo = t2f((b.x0 - ML) / cssPW), hi = t2f((b.x1 - ML) / cssPW);
    const minW = sr() / st.fftSize * 8;
    if (hi - lo < minW) { const c = (lo + hi) / 2; lo = Math.max(0, c - minW / 2); hi = Math.min(sr() / 2, lo + minW); }
    setRange(lo, hi);
  }
  if (b.useY) {
    const t0 = (A.k0 + (b.y0 - SH) * dpr) * A.spr, t1 = Math.min(A.dur, (A.k0 + (b.y1 - SH) * dpr) * A.spr);
    setSpr((t1 - t0) / ph);
    A.k0 = Math.round(t0 / A.spr); clampView();
  }
}
function drawBox(g, d) {
  const b = boxOf(d), w = b.x1 - b.x0, h = b.y1 - b.y0;
  // dim everything outside the box, then outline it
  const top = b.timeBox ? SH : SPEC_TOP, L = ML, R = W - MR;
  g.fillStyle = 'rgba(5,7,12,.5)';
  g.fillRect(L, top, R - L, b.y0 - top); g.fillRect(L, b.y1, R - L, H - b.y1);
  g.fillRect(L, b.y0, b.x0 - L, h); g.fillRect(b.x1, b.y0, R - b.x1, h);
  g.lineWidth = 1.5; g.setLineDash([]); g.strokeStyle = '#fff';
  g.strokeRect(Math.round(b.x0) + 0.5, Math.round(b.y0) + 0.5, Math.max(1, Math.round(w) - 1), Math.max(1, Math.round(h) - 1));
  g.lineWidth = 1;
  let label = b.useX ? `${fmtHz(t2f((b.x0 - ML) / cssPW))} – ${fmtHz(t2f((b.x1 - ML) / cssPW))}` : '';
  if (b.useY) {
    const ta = (A.k0 + (b.y0 - SH) * dpr) * A.spr, tb = (A.k0 + (b.y1 - SH) * dpr) * A.spr;
    label += (label ? '  ·  ' : '') + `${fmtTime(ta, 3)} – ${fmtTime(tb, 3)}`;
  }
  if (!label) return;
  g.font = '12px system-ui, sans-serif'; g.textBaseline = 'bottom';
  const tw = g.measureText(label).width, lx = Math.max(ML + 2, Math.min(W - MR - tw - 10, b.x0)), ly = Math.max(SPEC_TOP + 20, b.y0 - 4);
  g.fillStyle = 'rgba(12,16,24,.9)'; g.fillRect(lx, ly - 18, tw + 10, 18);
  g.textAlign = 'left'; g.fillStyle = '#d6e6ff'; g.fillText(label, lx + 5, ly - 3);
}
function resetView() { setRange(0, sr() / 2); if (mode === 'ana') fitTime(); }

