/* pointer: hover readout, drag pan, Ctrl+drag box zoom, click to seek, wheel/pinch zoom, overview navigation */
const local = e => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const inPlot = p => p.x >= ML && p.x <= W - MR;
const inOv = p => mode === 'ana' && A.buf && p.x >= ovX() - 4 && p.x <= ovX() + OVW + 4 && p.y >= SH;
const ovNav = y => { const t = (y - SH) / (H - SH) * A.dur; A.k0 = Math.round(t / A.spr - ph / 2); clampView(); };
const boxMod = e => e.ctrlKey || e.metaKey;
let drag = null;

/* One-dimensional pinch (trackpad Ctrl+wheel, Safari gestures): time over the analysis
   spectrogram, frequency over the spectrum panel and in the live view. k < 1 zooms in. */
function pinchAt(p, k) {
  if (!inPlot(p) || !isFinite(k) || k <= 0) return;
  zoomAt(p, k, mode === 'ana' && A.buf && p.y >= SH ? 'time' : 'freq');
}
/* Fraction of the full frequency range on screen (1 = fully zoomed out), in the axis' own scale. */
function fSpan(f = fr) {
  const nyq = sr() / 2, minF = frLog ? Math.max(sr() / st.fftSize, 1) : 0;
  return frLog ? Math.log(f[1] / f[0]) / Math.log(nyq / minF) : (f[1] - f[0]) / (nyq - minF);
}
const timeSpan = () => A.spr / fitSpr();   // 1 = whole recording visible
/* Zoom by k around p on the primary axis. When zooming out and that axis reaches full scale,
   whatever is left of k carries on to the other axis (analysis view only — live has no time zoom). */
function zoomAt(p, k, primary) {
  const ana = mode === 'ana' && A.buf;
  if (primary === 'time' && ana) {
    const s0 = A.spr; zoomTime(p.y, k);
    const rest = k * s0 / A.spr;
    if (k > 1 && rest > 1.0001 && timeSpan() > 0.9999) zoomFreqBy(p.x, rest);
  } else {
    const w0 = fSpan(); zoomFreqBy(p.x, k);
    const rest = k * w0 / fSpan();
    if (ana && k > 1 && rest > 1.0001 && fSpan() > 0.9999) zoomTime(p.y >= SH ? p.y : SH + WH / 2, rest);
  }
}
/* Two-finger touch pinch: each axis scales with the fingers' spread along it, and the point
   between the fingers stays under them, so moving both fingers also pans. */
const touches = new Map();
let pinch = null;
function startPinch() {
  const [a, b] = [...touches.values()];
  pinch = { a0: { ...a }, b0: { ...b }, fr: fr.slice(), log: frLog, spr: A.spr, k0: A.k0, span: fSpan(),
            time: mode === 'ana' && !!A.buf && (a.y + b.y) / 2 >= SH };
  drag = null;
}
function applyPinch() {
  const P = pinch, [a, b] = [...touches.values()];
  const cx0 = (P.a0.x + P.b0.x) / 2, cy0 = (P.a0.y + P.b0.y) / 2, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
  const sx0 = Math.abs(P.a0.x - P.b0.x), sy0 = Math.abs(P.a0.y - P.b0.y);
  let kx = sx0 > 40 ? sx0 / Math.max(8, Math.abs(a.x - b.x)) : 1, ky = sy0 > 40 ? sy0 / Math.max(8, Math.abs(a.y - b.y)) : 1;
  if (P.time) {   // an axis zoomed out past full scale passes the rest on to the other axis
    const overT = ky * P.spr / fitSpr(), overF = kx * P.span;
    if (ky > 1 && overT > 1) kx *= overT;
    if (kx > 1 && overF > 1) ky *= overF;
  }
  const [fa, fb] = P.fr, t0 = (cx0 - ML) / cssPW, t1 = (cx - ML) / cssPW, nyq = sr() / 2;
  let lo, hi;
  if (P.log) { const la = Math.log(fa), w = (Math.log(fb) - la) * kx, lf = la + (Math.log(fb) - la) * t0; lo = Math.exp(lf - t1 * w); hi = Math.exp(lf + (1 - t1) * w); }
  else { const w = (fb - fa) * kx, f = fa + (fb - fa) * t0; lo = f - t1 * w; hi = f + (1 - t1) * w; }
  const minF = P.log ? Math.max(sr() / st.fftSize, 1) : 0;
  if (hi - lo > nyq - minF) { lo = minF; hi = nyq; }
  else if (lo < minF) { hi += minF - lo; lo = minF; } else if (hi > nyq) { lo -= hi - nyq; hi = nyq; }
  if (hi - lo >= sr() / st.fftSize * 8 && P.log === frLog) setRange(lo, hi);
  if (P.time) {
    const tAt = (P.k0 + (cy0 - SH) * dpr) * P.spr;
    setSpr(P.spr * ky);
    A.k0 = Math.round(tAt / A.spr - (cy - SH) * dpr); clampView();
  }
}
const dropTouch = e => {
  if (!touches.delete(e.pointerId)) return false;
  if (pinch) { if (touches.size < 2) pinch = null; drag = null; return true; }   // no seek/pan after a pinch
  return false;
};

view.addEventListener('pointermove', e => {
  const p = local(e);
  if (touches.has(e.pointerId)) { touches.set(e.pointerId, p); if (pinch) { if (touches.size >= 2) applyPinch(); return; } }
  hover = p;
  view.style.cursor = inOv(p) ? 'pointer' : drag && drag.moved && drag.kind === 'pan' ? 'grabbing' : 'crosshair';
  if (!drag) return;
  A.userT = performance.now();
  if (drag.kind === 'ov') return ovNav(p.y);
  if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) > 3) drag.moved = true;
  if (!drag.moved) return;
  if (drag.kind === 'box') { drag.cx = p.x; drag.cy = p.y; return; }
  if (p.x !== drag.lx) { panFreqFrom(drag.fr, p.x - drag.x); drag.lx = p.x; }
  if (mode === 'ana' && drag.wf) { A.k0 = drag.k0 - Math.round((p.y - drag.y) * dpr); clampView(); }
});
view.addEventListener('pointerleave', e => { if (!drag && !touches.size) hover = null; });
view.addEventListener('pointercancel', e => { dropTouch(e); drag = null; });
view.addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('pointerdown', e => {
  if (e.button > 2 || e.target.closest('#splash')) return;
  A.userT = performance.now();
  const p = local(e);
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, p);
    if (touches.size >= 2) { if (touches.size === 2) startPinch(); view.setPointerCapture(e.pointerId); return; }
  }
  if (e.button === 0 && inOv(p)) { drag = { kind: 'ov' }; ovNav(p.y); }
  else if (inPlot(p)) {
    // drag: pan · Ctrl/Cmd+drag: zoom box · right-click: zoom back
    const kind = e.button === 0 && boxMod(e) ? 'box' : 'pan';
    drag = { kind, button: e.button, x: p.x, y: p.y, cx: p.x, cy: p.y, lx: p.x, fr: fr.slice(), k0: A.k0, wf: p.y >= SH, moved: false };
    if (e.button === 1) e.preventDefault();   // no autoscroll
  }
  else return;
  view.setPointerCapture(e.pointerId);
});
view.addEventListener('pointerup', e => {
  if (dropTouch(e)) return;
  if (drag && drag.kind !== 'ov') {
    if (drag.moved) { if (drag.kind === 'box') applyBox(drag); }
    else if (drag.button === 2) zoomBack();
    else if (drag.button === 0 && !boxMod(e) && drag.wf && mode === 'ana' && A.buf) seek(timeAtY(drag.y));
  }
  drag = null; try { view.releasePointerCapture(e.pointerId); } catch (_) {}
});
view.addEventListener('dblclick', e => { if (!e.target.closest('#splash') && !inOv(local(e))) resetView(); });
view.addEventListener('wheel', e => {
  if (e.target.closest('#splash')) return;
  if (!(e.ctrlKey || e.metaKey)) A.userT = performance.now();   // scrolling pauses play-follow; zooming doesn't
  const p = local(e), unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? WH : 1;
  let dx = e.deltaX * unit, dy = e.deltaY * unit;
  const ana = mode === 'ana' && A.buf;
  if (ana && inEnergy(p)) { p.x = ML + 1; dx = 0; }   // scroll/zoom time from the energy panel too
  if (e.ctrlKey || e.metaKey) {   // trackpad pinch arrives as Ctrl+wheel; never let it zoom the page
    e.preventDefault();
    return pinchAt(p, Math.exp(Math.max(-60, Math.min(60, dy)) * 0.01));
  }
  if (ana && inOv(p)) { e.preventDefault(); A.k0 += Math.round(dy * dpr * 4); clampView(); return; }
  if (!inPlot(p)) return;
  e.preventDefault();
  if (ana && p.y >= SH && !e.altKey) {
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    if (dx) panFreqFrom(fr.slice(), -dx);
    if (dy) { A.k0 += Math.round(dy * dpr); clampView(); }
    return;
  }
  zoomAt(p, Math.exp((dy || dx) * 0.0015), 'freq');
}, { passive: false });
/* Safari reports trackpad pinch as gesture events instead of Ctrl+wheel. */
let gScale = 1;
view.addEventListener('gesturestart', e => { e.preventDefault(); gScale = 1; });
view.addEventListener('gesturechange', e => { e.preventDefault(); pinchAt(local(e), gScale / e.scale); gScale = e.scale; });
view.addEventListener('gestureend', e => e.preventDefault());

/* drag & drop files */
let dragDepth = 0;
window.addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; $('#drop').classList.add('show'); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.remove('show'); } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; $('#drop').classList.remove('show');
  const f = e.dataTransfer.files[0]; if (f) startFile(f);
});

