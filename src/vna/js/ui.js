/* ---------- controls ---------- */
for (const v of [1000, 300, 100, 30, 10, 3, 1]) $('#ifbw').add(new Option(v + ' Hz', v));

function sweepSeconds() {   // rough length of one sweep
  if (st.stim === 'chirp') return st.chirpT + 0.5;
  const f = makeGrid(st.start, st.stop, st.points, st.scale); let t = 0.2;
  for (const x of f) t += Math.max(st.settle / 1000, 2 / x) + Math.max(5 / x, 1.5 / st.ifbw);
  return t;
}
let duts = '';
function syncUi() {
  for (const id of ['meas', 'role', 'start', 'stop', 'points', 'scale', 'stim', 'ifbw', 'settle', 'chirpT', 'level', 'outCh', 'avg', 'z0', 'zl', 'delay']) $('#' + id).value = st[id];
  $('#levelO').textContent = st.level + ' dBFS'; $('#calOn').checked = st.calOn; $('#polar').checked = st.polar;
  $('#polarName').textContent = st.meas === 'R' ? 'Smith chart' : 'Polar plot';
  const show = (sel, on) => document.querySelectorAll(sel).forEach(e => { e.hidden = !on; });
  show('.t-only', st.meas === 'T'); show('.r-only', st.meas === 'R');
  show('.step-only', st.stim === 'step'); show('.chirp-only', st.stim === 'chirp');
  if (duts !== st.meas) {
    duts = st.meas;
    for (const k of [0, 1]) { const s = $('#fmt' + k); s.innerHTML = ''; for (const n in FMT) if (FMT[n].on.includes(st.meas)) s.add(new Option(FMT[n].name, n)); }
    const s = $('#dut'); s.innerHTML = ''; for (const n in DUTS[st.meas]) s.add(new Option(DUTS[st.meas][n], n));
  }
  $('#fmt0').value = fmts()[0]; $('#fmt1').value = fmts()[1]; $('#dut').value = st.meas === 'T' ? st.dutT : st.dutR;
  $('#dutWrap').hidden = source !== 'demo'; $('#inWrap').hidden = source !== 'audio';
  $('#outWrap').hidden = source !== 'audio' || !$('#outDev').options.length;
  $('#bAudio').classList.toggle('on', source === 'audio'); $('#bDemo').classList.toggle('on', source === 'demo');
  $('#bOff').disabled = !source; $('#splashClose').hidden = !source;
  const measuring = !!run && !!run.std;
  $('#bRun').textContent = run ? 'Stop' : 'Run'; $('#bRun').classList.toggle('on', !!run);
  $('#bRun').disabled = !source; $('#bSingle').disabled = !source || measuring;
  for (const k of ['thru', 'open', 'short', 'load']) {
    const b = $('#c' + k[0].toUpperCase() + k.slice(1));
    b.disabled = !source || measuring; b.classList.toggle('done', !!cal[k] && cal.role === st.role); b.classList.toggle('on', measuring && run.std === k);
  }
  $('#bMem').textContent = mem ? 'Clear stored' : 'Store trace'; $('#bMem').classList.toggle('on', !!mem);
  updateInfo();
}
function updateInfo() {
  const kind = calKind(), covers = !raw || calCovers(raw.f), c = $('#calInfo');
  c.textContent = !kind ? 'uncalibrated' : !covers ? 'sweep exceeds cal range: not applied' : { thru: 'thru', open: 'open only', osl: 'open/short/load' }[kind];
  c.classList.toggle('warn', !!kind && !covers);
  const t = sweepSeconds(), est = t >= 60 ? (t / 60).toFixed(1) + ' min' : t.toFixed(t < 10 ? 1 : 0) + ' s';
  $('#info').textContent = (actx ? actx.sampleRate + ' Hz · ' : '') + `${est} per sweep`
    + (run ? run.std ? ` · measuring ${run.std}` : st.avg > 1 ? ` · average ${Math.min(run.k || 1, st.avg)}/${st.avg}` : ' · sweeping' : '')
    + (lat0 != null ? ` · round trip ${(lat0 / actx.sampleRate * 1000).toFixed(1)} ms` : '');
}
async function listDevices() {
  let devs = []; try { devs = await navigator.mediaDevices.enumerateDevices(); } catch (e) {}
  const fill = (sel, kind, cur) => {
    sel.innerHTML = '';
    devs.filter(d => d.kind === kind).forEach((d, i) => sel.add(new Option(d.label || `${kind === 'audioinput' ? 'Input' : 'Output'} ${i + 1}`, d.deviceId)));
    if (cur) sel.value = cur;
  };
  fill($('#inDev'), 'audioinput', stream && stream.getAudioTracks()[0].getSettings().deviceId);
  if (actx && actx.setSinkId) fill($('#outDev'), 'audiooutput', st.outId || 'default'); else $('#outDev').innerHTML = '';
}

/* Settings. "sweep" ones restart a running sweep; the others only change how the data is shown. */
const LIMITS = { start: [1, 90000], stop: [2, 96000], points: [11, 2001], settle: [0, 2000], z0: [1e-3, 1e9], zl: [1e-3, 1e9], delay: [-1e4, 1e4] };
function bind(id, isSweep) {
  $('#' + id).addEventListener(id === 'level' ? 'input' : 'change', e => {
    let v = e.target.value;
    if (typeof DEF[id] === 'number') {
      v = parseFloat(v);
      if (!isFinite(v)) return syncUi();
      if (LIMITS[id]) v = Math.max(LIMITS[id][0], Math.min(LIMITS[id][1], v));
      if (id === 'points') v = Math.round(v);
      if ((id === 'start' && v >= st.stop) || (id === 'stop' && v <= st.start)) { toast('Start must be below Stop.'); return syncUi(); }
    }
    st[id] = v;
    if (id === 'meas' || id === 'role') yView.fill(null);
    if (id === 'role') { raw = null; mem = null; lat0 = null; }   // the ratio measured so far means something else now
    if (id === 'outCh') setDemoOut();
    if ((id === 'meas' || id === 'z0') && !(run && run.std)) setDemoPart(null);
    save(); refresh(); syncUi();
    if (isSweep || (source === 'demo' && (id === 'meas' || id === 'z0'))) restart();
  });
}
['start', 'stop', 'points', 'scale', 'stim', 'ifbw', 'settle', 'chirpT', 'level', 'outCh', 'avg', 'role'].forEach(id => bind(id, true));
['meas', 'z0', 'zl', 'delay'].forEach(id => bind(id, false));
[0, 1].forEach(k => $('#fmt' + k).addEventListener('change', e => { fmts()[k] = e.target.value; yView[k] = null; save(); dirty = true; }));
$('#dut').addEventListener('change', e => { st[st.meas === 'T' ? 'dutT' : 'dutR'] = e.target.value; save(); if (!(run && run.std)) setDemoPart(null); restart(); });
$('#calOn').addEventListener('change', e => { st.calOn = e.target.checked; save(); refresh(); syncUi(); });
$('#polar').addEventListener('change', e => { st.polar = e.target.checked; save(); dirty = true; });
$('#inDev').addEventListener('change', e => { st.inId = e.target.value; save(); powerOn('audio'); });
$('#outDev').addEventListener('change', e => { st.outId = e.target.value; save(); powerOn('audio'); });

const toggleRun = () => run ? stopRun() : startRun({ cont: true });
function toggleMem() { if (mem) mem = null; else if (data) mem = { ...derive(raw), f: raw.f.slice() }; dirty = true; syncUi(); }
function autoscale() { yView.fill(null); dirty = true; }
$('#bAudio').onclick = () => powerOn('audio'); $('#bDemo').onclick = () => powerOn('demo'); $('#bOff').onclick = powerOff;
$('#bRun').onclick = toggleRun; $('#bSingle').onclick = () => startRun();
for (const k of ['Thru', 'Open', 'Short', 'Load']) $('#c' + k).onclick = () => calibrate(k.toLowerCase());
$('#cClear').onclick = () => { for (const k of st.meas === 'T' ? ['thru'] : ['open', 'short', 'load']) cal[k] = null; refresh(); syncUi(); };
$('#bDelay').onclick = () => {
  if (!data) return;
  const v = Array.from(groupDelay(data)).filter(isFinite).sort((a, b) => a - b);
  if (v.length) { st.delay = +(st.delay + v[v.length >> 1] * 1000).toFixed(6); save(); refresh(); syncUi(); }
};
$('#bScale').onclick = autoscale; $('#bMem').onclick = toggleMem;
$('#bHelp').onclick = () => { $('#splash').hidden = !$('#splash').hidden; };
document.querySelectorAll('#splash [data-act]').forEach(b => { b.onclick = () => b.dataset.act === 'close' ? $('#splash').hidden = true : powerOn(b.dataset.act); });

/* ---------- export ---------- */
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const num = x => isFinite(x) ? String(+x.toPrecision(9)) : '';
function csvText(d) {
  const T = d.meas === 'T';
  const rows = [T ? 'frequency_hz,h_re,h_im,gain_db,phase_deg' : 'frequency_hz,z_re_ohm,z_im_ohm,z_abs_ohm,z_phase_deg,gamma_re,gamma_im'];
  rows[0] += ',thd_db' + HARMONICS.map(n => `,h${n}_dbc`).join('');
  const dist = ['thd', ...HARMONICS.map(n => 'h' + n)].map(k => FMT[k].get(d));   // empty for chirp sweeps
  for (let i = 0; i < d.f.length; i++) {
    const r = d.hr[i], m = d.hi[i], a = Math.hypot(r, m), p = Math.atan2(m, r) * DEG;
    rows.push([d.f[i], r, m, ...(T ? [20 * Math.log10(a), p] : [a, p, d.gr[i], d.gi[i]]), ...dist.map(v => v[i])].map(num).join(','));
  }
  return rows.join('\n') + '\n';
}
function s1pText(d) {
  const rows = ['! Audio Vector Network Analyzer', `# Hz S RI R ${d.z0}`];
  for (let i = 0; i < d.f.length; i++) if (isFinite(d.gr[i]) && isFinite(d.gi[i])) rows.push(`${num(d.f[i])} ${num(d.gr[i])} ${num(d.gi[i])}`);
  return rows.join('\n') + '\n';
}
const needData = fn => () => data ? fn() : toast('Nothing measured yet.', true, 3000);
$('#bCsv').onclick = needData(() => download(`vna-${stamp()}.csv`, new Blob([csvText(data)], { type: 'text/csv' })));
$('#bS1p').onclick = needData(() => download(`vna-${stamp()}.s1p`, new Blob([s1pText(data)], { type: 'text/plain' })));
const savePng = () => { draw(); canvas.toBlob(b => download(`vna-${stamp()}.png`, b)); };
$('#bPng').onclick = savePng;

/* ---------- markers bar ---------- */
const MAX_MARKERS = 6;
function addMarker(f) {
  if (markers.length >= MAX_MARKERS) markers.pop();
  markers.push({ f }); active = markers.length - 1; dirty = true;
}
function removeMarker(k) { markers.splice(k, 1); active = Math.min(active, markers.length - 1); dirty = true; }
let bwOn = false;
const bar = $('#markers');
bar.innerHTML = `<span>Markers</span><span class="grp"><button id="mMax" title="Marker at the largest gain or |Z|">Max</button>
  <button id="mMin" title="Marker at the smallest gain or |Z|">Min</button>
  <button id="mBw" title="-3 dB bandwidth and Q around the maximum">−3 dB</button></span><span id="bw" class="mono"></span><span id="mList" class="grp"></span>`;
$('#mMax').onclick = () => { const i = findExtreme(1); if (i >= 0) addMarker(data.f[i]); };
$('#mMin').onclick = () => { const i = findExtreme(-1); if (i >= 0) addMarker(data.f[i]); };
$('#mBw').onclick = () => { bwOn = !bwOn; $('#mBw').classList.toggle('on', bwOn); dirty = true; };
function drawMarkers() {
  const list = $('#mList');
  while (list.children.length > markers.length) list.lastChild.remove();
  while (list.children.length < markers.length) {
    const s = document.createElement('span'), k = list.children.length;
    s.className = 'mk'; s.innerHTML = `<b>${k + 1}</b><span></span><button title="Remove marker">×</button>`;
    s.onclick = () => { active = k; dirty = true; };
    s.lastChild.onclick = e => { e.stopPropagation(); removeMarker(k); };
    list.appendChild(s);
  }
  markers.forEach((m, k) => { const s = list.children[k]; s.classList.toggle('act', k === active); s.children[1].textContent = markerText(m.f); });
  let t = '';
  if (bwOn && data) {
    const b = bandwidth();
    t = !b ? '' : b.lo && b.hi ? `${fmtHz(b.lo)} – ${fmtHz(b.hi)}, BW ${fmtHz(b.hi - b.lo)}, Q ${(Math.sqrt(b.lo * b.hi) / (b.hi - b.lo)).toPrecision(3)}`
      : b.hi ? `−3 dB at ${fmtHz(b.hi)}` : b.lo ? `−3 dB at ${fmtHz(b.lo)}` : 'no −3 dB point in the sweep';
  }
  $('#bw').textContent = t;
}

/* ---------- pointer and keys ---------- */
const at = e => { const r = view.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return { x, y, p: plots.find(p => x >= p.x - 4 && x <= p.x + p.w + 4 && y >= p.y && y <= p.y + p.h) }; };
let drag = null;
canvas.addEventListener('pointerdown', e => {
  if (e.button) return;
  const { x, y, p } = at(e); if (!p) return;
  const k = data ? markers.findIndex(m => Math.abs(f2x(p, m.f) - x) < 7) : -1;
  drag = { p, x, y, mark: k, moved: false, range: p.range.slice() };
  if (k >= 0) { active = k; dirty = true; }
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  const { x, y, p } = at(e);
  if (drag) {
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag.moved = true;
    if (drag.mark >= 0 && raw) markers[drag.mark].f = raw.f[nearest(x2f(drag.p, x))];
    else if (drag.mark < 0) { const [a, b] = drag.range, dy = (y - drag.y) / drag.p.h * (b - a); yView[drag.p.k] = [a + dy, b + dy]; }
    dirty = true;
  }
  const ro = $('#readout');
  if (!p || !data) { ro.style.display = 'none'; return; }
  ro.style.display = 'block'; ro.textContent = markerText(x2f(p, x));
  ro.style.left = Math.max(4, Math.min(W - ro.offsetWidth - 4, x + 14)) + 'px'; ro.style.top = Math.max(4, y - 34) + 'px';
});
canvas.addEventListener('pointerup', () => { if (drag && !drag.moved && drag.mark < 0 && raw) addMarker(raw.f[nearest(x2f(drag.p, drag.x))]); drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('pointerleave', () => { $('#readout').style.display = 'none'; });
canvas.addEventListener('wheel', e => {
  const { y, p } = at(e); if (!p) return;
  e.preventDefault();
  const [a, b] = p.range, c = b - (y - p.y) / p.h * (b - a), k = Math.pow(1.0015, Math.max(-300, Math.min(300, e.deltaY)));
  if ((b - a) * k > 1e-9 && (b - a) * k < 1e6) yView[p.k] = [c + (a - c) * k, c + (b - c) * k];
  dirty = true;
}, { passive: false });
canvas.addEventListener('dblclick', e => {
  const { p } = at(e); if (!p) return;
  yView[p.k] = null; dirty = true;
});
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { if (source && !e.repeat) toggleRun(); }
  else if (k === 'a') autoscale();
  else if (k === 'm') toggleMem();
  else if (k === 's') savePng();
  else if (k === 'escape') { if (source) $('#splash').hidden = true; }
  else if ((k === 'arrowleft' || k === 'arrowright') && markers[active] && raw) {
    const i = nearest(markers[active].f) + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1);
    markers[active].f = raw.f[Math.max(0, Math.min(raw.f.length - 1, i))]; dirty = true;
  } else if ((k === 'delete' || k === 'backspace') && markers[active]) removeMarker(active);
  else return;
  e.preventDefault();
});
new ResizeObserver(() => { dirty = true; }).observe(view);

/* ---------- main loop ---------- */
function meters() {
  ['mL', 'mR'].forEach((id, k) => {
    const m = $('#' + id), v = 20 * Math.log10(peakLv[k] + 1e-9);
    m.firstElementChild.style.width = Math.max(0, Math.min(100, (v + 80) / 80 * 100)) + '%';
    m.title = source ? v.toFixed(0) + ' dBFS' : '';
    m.classList.toggle('hot', v > -3); m.classList.toggle('clip', performance.now() - clipAt[k] < 1500);
  });
}
function loop() {
  if (dirty) { dirty = false; draw(); drawMarkers(); updateInfo(); }
  meters();
  requestAnimationFrame(loop);
}
syncUi();
requestAnimationFrame(loop);
