/* ---------- audio ports ----------
   Two worklets on one audio clock: "gen" plays a stimulus from a known frame, "rec" delivers both input channels
   tagged with their frame, so recording and stimulus line up to the sample. */
const WORKLET = `
class Gen extends AudioWorkletProcessor {
  constructor() {
    super(); this.buf = null; this.g = 1; this.dg = 0; this.ch = 0;
    this.port.onmessage = ({ data: m }) => {
      if (m.buf) { this.buf = m.buf; this.start = currentFrame + 8192; this.g = 1; this.dg = 0; this.ch = m.ch; this.port.postMessage({ id: m.id, start: this.start }); }
      else this.dg = 1 / 256;   // stop: short fade
    };
  }
  process(ins, outs) {
    const o = outs[0], b = this.buf;
    if (b) {
      const n0 = currentFrame - this.start;
      for (let i = 0; i < o[0].length; i++) {
        const n = n0 + i, v = n >= 0 && n < b.length ? b[n] * this.g : 0;
        if (this.dg) this.g = Math.max(0, this.g - this.dg);
        if (this.ch !== 2) o[0][i] = v;
        if (this.ch !== 1) o[1][i] = v;
      }
      if (n0 > b.length || this.g === 0) this.buf = null;
    }
    return true;
  }
}
class Rec extends AudioWorkletProcessor {
  constructor() { super(); this.fresh(); }
  fresh() { this.a = new Float32Array(2048); this.b = new Float32Array(2048); this.n = 0; }
  process(ins) {
    const c = ins[0], L = 128;
    if (!this.n) this.f = currentFrame;
    if (c[0]) this.a.set(c[0], this.n);
    if (c[1]) this.b.set(c[1], this.n);
    this.n += c[0] ? c[0].length : L;
    if (this.n >= 2048) { this.port.postMessage({ f: this.f, a: this.a, b: this.b }, [this.a.buffer, this.b.buffer]); this.fresh(); }
    return true;
  }
}
registerProcessor('avna-gen', Gen); registerProcessor('avna-rec', Rec);`;

let actx = null, gen = null, rec = null, stream = null, source = null;   // source: null | 'audio' | 'demo'
let micNode = null, demo = null, cap = null, capId = 0, lastChunk = 0;
let lat0 = null;   // round-trip delay (samples) that single-input phases are referred to
const peakLv = [0, 0], clipAt = [-1e9, -1e9];

async function loadWorklet(ctx) {
  if (!ctx.audioWorklet) throw new Error('This page needs a secure address: open the file directly from disk, or serve it over https:// or localhost.');
  // Chrome refuses blob: modules on pages opened from disk but takes data: ones; blob: is for browsers that don't.
  try { return await ctx.audioWorklet.addModule('data:application/javascript,' + encodeURIComponent(WORKLET)); } catch (e) {}
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}
async function openAudio(kind) {
  closeAudio();
  let s = null;
  if (kind === 'audio') s = await openInput();
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
  try {
    await loadWorklet(ctx);
    if (ctx.state !== 'running') await ctx.resume();
    if (kind === 'audio' && st.outId && ctx.setSinkId) { try { await ctx.setSinkId(st.outId); } catch (e) { st.outId = ''; } }
    actx = ctx;
    gen = new AudioWorkletNode(ctx, 'avna-gen', { numberOfInputs: 0, outputChannelCount: [2] });
    // "discrete": a mono input leaves the right channel silent instead of copying left, so it can be recognised
    rec = new AudioWorkletNode(ctx, 'avna-rec', { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'discrete' });
    rec.port.onmessage = e => onChunk(e.data);
    const mute = ctx.createGain(); mute.gain.value = 0;
    rec.connect(mute).connect(ctx.destination);   // keeps the recorder running
    if (kind === 'audio') {
      stream = s;
      micNode = ctx.createMediaStreamSource(s);   // kept in a variable: Firefox may collect an unreferenced one
      micNode.connect(rec);
      gen.connect(ctx.destination);
      s.getAudioTracks()[0].onended = () => { if (stream === s) { powerOff(); toast('The audio input was disconnected.'); } };
    } else buildDemo();
  } catch (e) {
    if (s) s.getTracks().forEach(t => t.stop());
    stream = null; actx = gen = rec = null; ctx.close();
    throw e;
  }
  source = kind; lastChunk = performance.now();
}
async function openInput() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
    throw new Error('Audio input needs a secure page: open this file directly from disk, or serve it over https:// or localhost.');
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
  const tries = [{ audio: raw }, { audio: true }];
  if (st.inId) tries.unshift({ audio: { deviceId: { exact: st.inId }, ...raw } });
  let err;
  for (const c of tries) {
    try { return await navigator.mediaDevices.getUserMedia(c); }
    catch (e) { err = e; if (e.name === 'NotAllowedError' || e.name === 'SecurityError') break; }
  }
  throw new Error({
    NotAllowedError: 'Audio input: permission denied. Allow the microphone for this page (address-bar icon) and in your OS privacy settings.',
    NotFoundError: 'Audio input: the browser can\'t see any input. Check that one is connected, enabled and available to this browser.',
    NotReadableError: 'Audio input: the device is in use by another app or blocked by the OS.',
  }[err.name] || 'Audio input: ' + (err.message || err.name));
}
function closeAudio() {
  if (cap) { cap.reject(new Error('stopped')); cap = null; }
  if (stream) stream.getTracks().forEach(t => t.stop());
  if (actx) actx.close();
  actx = gen = rec = stream = micNode = source = demo = null; lat0 = null; peakLv.fill(0);
}

function onChunk({ f, a, b }) {
  lastChunk = performance.now();
  [a, b].forEach((x, k) => {
    let p = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v; }
    peakLv[k] = Math.max(p, peakLv[k] * 0.8);
    if (p >= 0.999) clipAt[k] = lastChunk;
  });
  if (!cap || cap.start == null) return;
  const o = f - cap.start, from = Math.max(0, -o), to = Math.min(a.length, cap.len - o);
  if (to <= from) return;
  cap.a.set(a.subarray(from, to), o + from); cap.b.set(b.subarray(from, to), o + from);
  cap.got = o + to;
  if (cap.onData) cap.onData(cap);
  if (cap.got >= cap.len) { const c = cap; cap = null; c.resolve(c); }
}
/* Play buf and record both inputs from its first sample on, for len samples. */
function playCapture(buf, len, onData) {
  return new Promise((resolve, reject) => {
    const id = ++capId;
    const c = cap = { id, len, start: null, got: 0, a: new Float32Array(len), b: new Float32Array(len), onData, resolve, reject };
    gen.port.onmessage = ({ data }) => { if (data.id === c.id) c.start = data.start; };
    gen.port.postMessage({ buf, id, ch: +st.outCh });
    lastChunk = performance.now();
    const watch = setInterval(() => {
      if (cap !== c) clearInterval(watch);
      else if (performance.now() - lastChunk > 4000) { cap = null; clearInterval(watch); reject(new Error('The audio device stopped delivering samples.')); }
    }, 500);
  });
}
function abortCapture() {
  if (gen) gen.port.postMessage({ stop: true });
  if (cap) { const c = cap; cap = null; c.reject(new Error('stopped')); }
}

/* ---------- demo: a simulated sound card with a device connected ----------
   gen → round-trip delay → L (reference) and → device → R, with mismatched channels for calibration to correct. */
const DUTS = {
  T: { bandpass: 'Band-pass 1 kHz', lowpass: 'Low-pass 2 kHz', notch: 'Notch 1 kHz', amp: 'Distorting amplifier' },
  R: { speaker: 'Loudspeaker', rlc: 'Series RLC' },
};
const AMP2 = 0.1, AMP3 = -0.4;   // distorting amplifier: x + AMP2·x² + AMP3·x³
const polyMul = (a, b) => { const r = new Array(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => { r[i + j] += x * y; })); return r; };
const polyAdd = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] || 0) + (b[i] || 0));
/* Impedance of the demo parts as polynomials in s, lowest power first: [numerator, denominator]. */
function dutImpedance(name) {
  if (name === 'rlc') { const R = 50, L = 0.01, C = 1e-6; return [[1, R * C, L * C], [0, C]]; }
  const Re = 6, Le = 0.0005, Rp = 30, C = 200e-6, L = 1 / (Math.pow(TAU * 60, 2) * C);   // voice coil + 60 Hz resonance
  const den = [1, L / Rp, L * C];
  return [polyAdd(polyMul([Re, Le], den), [0, L]), den];
}
function iirFromS(num, den) {   // bilinear transform
  const n = Math.max(num.length, den.length) - 1, K = 2 * actx.sampleRate;
  const conv = p => {
    let r = [0];
    for (let i = 0; i <= n; i++) {
      let t = [(p[i] || 0) * Math.pow(K, i)];
      for (let j = 0; j < n; j++) t = polyMul(t, j < i ? [1, -1] : [1, 1]);
      r = polyAdd(r, t);
    }
    return r;
  };
  const b = conv(num), a = conv(den);
  return actx.createIIRFilter(b.map(x => x / a[0]), a.map(x => x / a[0]));
}
const gainNode = v => { const g = actx.createGain(); g.gain.value = v; return g; };
function buildDemo() {
  const split = actx.createChannelSplitter(2), delay = actx.createDelay(1), merge = actx.createChannelMerger(2);
  delay.delayTime.value = 1500 / actx.sampleRate;
  gen.connect(split); split.connect(delay, +st.outCh === 2 ? 1 : 0);
  const a = gainNode(0.95), b = gainNode(0.93), roll = iirFromS([1], [1, 1 / (TAU * 15000)]);
  delay.connect(a).connect(merge, 0, 0);
  b.connect(roll).connect(merge, 0, 1);
  const len = actx.sampleRate * 3;
  for (const c of [0, 1]) {   // input noise, about -90 dBFS
    const nb = actx.createBuffer(1, len, actx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 5e-5;
    const n = actx.createBufferSource(); n.buffer = nb; n.loop = true; n.connect(merge, 0, c); n.start();
  }
  merge.connect(rec);
  demo = { split, delay, b, node: null };
  setDemoPart(null);
}
/* Connect the chosen device, or a calibration standard ('thru' | 'open' | 'short' | 'load'). */
function setDemoPart(std) {
  if (!demo) return;
  if (demo.node) { demo.delay.disconnect(demo.node); demo.node.disconnect(); }
  let n;
  if (std) n = gainNode({ thru: 1, open: 1, short: 0, load: st.zl / (st.zl + st.z0) }[std]);
  else if (st.meas === 'T' && st.dutT === 'amp') {
    n = actx.createWaveShaper();
    n.curve = Float32Array.from({ length: 65537 }, (_, i) => { const x = i / 32768 - 1; return x + AMP2 * x * x + AMP3 * x * x * x; });
  } else if (st.meas === 'T') {
    n = actx.createBiquadFilter(); n.type = st.dutT; n.frequency.value = st.dutT === 'lowpass' ? 2000 : 1000; n.Q.value = st.dutT === 'lowpass' ? 0 : 2;
  } else { const [zn, zd] = dutImpedance(st.dutR); n = iirFromS(zn, polyAdd(zn, zd.map(x => x * st.z0))); }
  demo.delay.connect(n); n.connect(demo.b); demo.node = n;
}
function setDemoOut() {   // output channel choice: the simulated wire follows it
  if (!demo) return;
  demo.split.disconnect(); demo.split.connect(demo.delay, +st.outCh === 2 ? 1 : 0);
}
