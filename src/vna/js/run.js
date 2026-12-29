/* ---------- measurement runs ----------
   A run plays a short probe to find the round-trip delay, then sweeps until its averages are done or it is stopped. */
let run = null, progress = 0;   // run: { cont, stop }
const PROBE_LAG = 0.8;          // longest round trip looked for, s

const sweepGrid = () => {
  const stop = Math.min(st.stop, 0.45 * actx.sampleRate);
  return makeGrid(Math.min(st.start, stop / 1.01), stop, st.points, st.scale);
};
const makePlan = f => {
  const amp = Math.pow(10, st.level / 20);
  return st.stim === 'step' ? planStepped(f, actx.sampleRate, amp, st.ifbw, st.settle) : planChirp(f, actx.sampleRate, amp, st.chirpT, st.scale);
};
const newRaw = f => ({ f, re: new Float64Array(f.length).fill(NaN), im: new Float64Array(f.length).fill(NaN), cnt: new Uint32Array(f.length) });

async function probeDelay() {
  const rate = actx.sampleRate, x = chirp(50, 0.4 * rate, 0.15, rate, Math.pow(10, st.level / 20), 'log');
  const maxLag = Math.round(PROBE_LAG * rate), c = await playCapture(x, x.length + maxLag);
  const best = (st.role.length === 2 ? [c.a, c.b] : [st.role === 'L' ? c.a : c.b])
    .map(y => findDelay(y, x, maxLag)).sort((p, q) => q.conf - p.conf)[0];
  if (best.conf >= MIN_CONF) return best.lag;
  return null;
}

/* Complex ratio at point i of a plan from capture c, for round-trip delay d. X: chirp spectrum. */
function ratioAt(plan, i, c, d, X) {
  const f = plan.f[i], rate = plan.rate;
  let det, ref;
  if (plan.kind === 'step') {
    const p = plan.pts[i];
    det = y => lockIn(y, p.n + d + p.settle, p.m, f, rate, p.n);
    ref = [plan.amp * Math.cos(p.ph), plan.amp * Math.sin(p.ph)];
  } else {
    det = y => dtft(y, d0From(d), plan.buf.length + plan.tail + d - d0From(d), f, rate, 0);
    ref = X && X[i];
  }
  const two = st.role.length === 2, meas = det(st.role === 'LR' || st.role === 'R' ? c.b : c.a);
  if (two) ref = det(st.role === 'LR' ? c.a : c.b);
  if (!(Math.hypot(ref[0], ref[1]) > (two ? 1e-6 * (plan.kind === 'step' ? 1 : 100) : 0))) return [NaN, NaN];
  const h = cDiv(meas, ref);
  if (two) return h;
  const a = TAU * f / rate * lat0;   // single input: phase relative to the round trip found when the port was opened
  return cMul(h, [Math.cos(a), Math.sin(a)]);
}
const d0From = d => Math.max(0, d - 240);   // start a little early: filters can peak later than they start

function addPoint(r, i, h, avg) {
  if (!isFinite(h[0]) || !isFinite(h[1])) return;
  const k = Math.min(++r.cnt[i], avg);
  if (k === 1) { r.re[i] = h[0]; r.im[i] = h[1]; } else { r.re[i] += (h[0] - r.re[i]) / k; r.im[i] += (h[1] - r.im[i]) / k; }
}
const pauseUi = () => new Promise(r => setTimeout(r));

/* One sweep into trace r. */
async function sweep(me, plan, r, d, show) {
  const len = plan.buf.length + plan.tail + d, n = plan.f.length;
  let next = 0;
  const c = await playCapture(plan.buf.slice(), len, plan.kind !== 'step' ? c => { progress = c.got / len; dirty = true; } : c => {
    while (next < n && plan.pts[next].n + d + plan.pts[next].settle + plan.pts[next].m <= c.got) { addPoint(r, next, ratioAt(plan, next, c, d), st.avg); next++; }
    progress = c.got / len;
    if (show) refresh();
  });
  checkInputs(c);
  if (plan.kind === 'chirp') {
    const two = st.role.length === 2;
    // fade the edges so hum and noise cut off at the ends don't spread over the spectrum
    for (const y of [c.a, c.b]) fadeSpan(y, d0From(d), len, 200, plan.tail >> 2);
    if (!two && !plan.X) plan.X = Array.from(plan.f, f => dtft(plan.buf, 0, plan.buf.length, f, plan.rate, 0));
    let t = performance.now();
    for (let i = 0; i < n; i++) {
      addPoint(r, i, ratioAt(plan, i, c, d, plan.X), st.avg);
      if (performance.now() - t > 25) { await pauseUi(); if (me.stop) throw new Error('stopped'); t = performance.now(); }
    }
    if (show) refresh();
  }
}
function fadeSpan(y, from, to, nIn, nOut) {
  for (let i = 0; i < nIn; i++) y[from + i] *= i / nIn;
  for (let i = 0; i < nOut; i++) y[to - 1 - i] *= i / nOut;
}

let warned = '';
function warnOnce(key, msg) { if (warned !== key) { warned = key; toast(msg); } }
function checkInputs(c) {
  const now = performance.now(), pk = [0, 0]; let same = true;
  for (let i = 0; i < c.len; i++) { pk[0] = Math.max(pk[0], Math.abs(c.a[i])); pk[1] = Math.max(pk[1], Math.abs(c.b[i])); if (c.a[i] !== c.b[i]) same = false; }
  const used = { LR: [0, 1], RL: [0, 1], L: [0], R: [1] }[st.role], refCh = st.role === 'RL' ? 1 : 0;
  if (used.some(k => pk[k] >= 0.999)) warnOnce('clip', 'The input is clipping: lower the level or the input gain.');
  else if (used.length === 2 && pk[0] > 0 && (same || pk[1] === 0))
    warnOnce('mono', 'This input is mono, so there is no separate reference channel. Use a stereo line input, or set Inputs to “L only” and calibrate.');
  else if (used.length === 2 && pk[refCh] < 1e-4) warnOnce('ref', `No signal on the reference input (${refCh ? 'R' : 'L'}). Check the wiring, volume and input selection.`);
  else if (now - clipAt[0] > 5000) warned = warned === 'nosig' ? warned : '';
}

/* Start a run. std: measure this calibration standard instead of the device. Resolves true when completed. */
async function startRun({ cont = false, std = null } = {}) {
  if (!source) { toast('Choose Audio ports or Demo first.', true); return false; }
  while (run) await stopRun();   // again if another start got in first
  const me = run = { cont, stop: false, std };
  let finish; me.done = new Promise(r => { finish = r; });
  syncUi();
  try {
    setDemoPart(std);
    const lag = await probeDelay();
    if (lag != null && lat0 == null) lat0 = lag;
    if (lag == null && !std) warnOnce('nosig', 'The output signal was not found at the input. Check the wiring, the volume and the selected devices.');
    // no echo found (e.g. a shorted fixture): use the last known delay, else the browser's estimate
    const d = lag != null ? lag : lat0 != null ? lat0 : Math.round(((actx.outputLatency || 0) + (actx.baseLatency || 0) + 0.02) * actx.sampleRate);
    if (lat0 == null) lat0 = d;
    const f = sweepGrid(), plan = makePlan(f), r = newRaw(f);
    if (!std) { raw = r; refresh(); }
    for (let k = 0; !me.stop && (cont || k < st.avg); k++) { me.k = k + 1; await sweep(me, plan, r, d, !std); }
    if (me.stop) return false;
    if (std) {
      if (cal.role !== st.role) Object.assign(cal, { thru: null, open: null, short: null, load: null });
      cal.role = st.role; cal[std] = { f: r.f, re: r.re, im: r.im };
      st.calOn = true; refresh();
    }
    return true;
  } catch (e) {
    if (!me.stop && e.message !== 'stopped') toast(e.message || String(e));
    return false;
  } finally {
    if (std) setDemoPart(null);
    if (run === me) { run = null; progress = 0; }
    finish(); syncUi(); dirty = true;
  }
}
async function stopRun() {
  if (!run) return;
  const r = run; r.stop = true; abortCapture(); await r.done;
}
/* Settings that change the stimulus take effect at once while sweeping continuously. */
let restartT;
function restart() {
  clearTimeout(restartT);
  if (run && !run.std) restartT = setTimeout(() => { if (run && !run.std) startRun({ cont: run.cont }); }, 250);
}
async function calibrate(std) {
  const resume = run && run.cont && !run.std;
  toast(`Measuring ${std}…`, true, 2000);
  const ok = await startRun({ std });
  if (ok) { toast(`${std[0].toUpperCase() + std.slice(1)} stored.`, true, 2500); if (resume) startRun({ cont: true }); }
}
let opening = false;
async function powerOn(kind) {
  if (opening) return;
  opening = true;
  try { await stopRun(); await openAudio(kind); }
  catch (e) { closeAudio(); syncUi(); return toast(e.message || String(e)); }
  finally { opening = false; }
  // calibration made with other hardware does not apply
  Object.assign(cal, { role: null, thru: null, open: null, short: null, load: null });
  warned = ''; raw = null; refresh();
  $('#splash').hidden = true;
  if (kind === 'audio') await listDevices();
  syncUi();
  if (kind === 'demo') startRun({ cont: true });
  else toast('Ports open. Turn the volume down, check the wiring, then press Run.', true);
}
async function powerOff() { await stopRun(); closeAudio(); syncUi(); dirty = true; }
