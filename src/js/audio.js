/* ---------- audio ---------- */
let actx = null, analyser = null, monGain = null, curSrc = null, curKind = null, lastKind = null, stream = null,
    testNode = null, testBuf = null, fData = new Float32Array(st.fftSize / 2).fill(FLOOR);
const sr = () => mode === 'ana' && A.buf ? A.sr : actx ? actx.sampleRate : 48000;

async function ensureAudio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = actx.createAnalyser();
    monGain = actx.createGain();
    monGain.connect(actx.destination);
    applyMonitor();
    applyAnalyser();
    await setupCapture();
  }
  if (actx.state !== 'running') await actx.resume();
}
function applyAnalyser() {
  const old = fr.slice(), oldLog = frLog;
  if (analyser) {
    analyser.fftSize = st.fftSize;
    analyser.smoothingTimeConstant = st.smoothing;
  }
  fData = new Float32Array(st.fftSize / 2).fill(FLOOR);
  axisChanged(old, oldLog);
}
function applyMonitor() { if (monGain) monGain.gain.value = st.monitor ? 1 : 0; $('#mon').checked = st.monitor; }

/* Capture: every live source is also recorded (mono, last CAP_SEC seconds) for the analysis view. */
const WORKLET = `class Cap extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(4096); this.n = 0; }
  process(ins) {
    const c = ins[0];
    if (c && c.length) {
      const L = c[0].length, nc = c.length;
      for (let j = 0; j < L; j++) {
        let s = 0; for (let ch = 0; ch < nc; ch++) s += c[ch][j];
        this.b[this.n++] = s / nc;
        if (this.n === 4096) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(4096); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('wfsv-cap', Cap);`;
let capNode = null, capChunks = [], capLen = 0;
async function setupCapture() {
  const sink = actx.createGain(); sink.gain.value = 0; sink.connect(actx.destination);
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await actx.audioWorklet.addModule(url);
    capNode = new AudioWorkletNode(actx, 'wfsv-cap');
    capNode.port.onmessage = e => pushCap(e.data);
  } catch (e) {   // fallback for browsers without AudioWorklet from blob URLs
    capNode = actx.createScriptProcessor(4096, 1, 1);
    capNode.onaudioprocess = e => pushCap(new Float32Array(e.inputBuffer.getChannelData(0)));
  }
  capNode.connect(sink);
}
function pushCap(chunk) {
  if (!curKind) return;
  capChunks.push(chunk); capLen += chunk.length;
  const max = CAP_SEC * actx.sampleRate;
  while (capChunks.length > 1 && capLen - capChunks[0].length >= max) capLen -= capChunks.shift().length;
}
function resetCapture() { capChunks = []; capLen = 0; }
function captureBuffer() {
  const buf = actx.createBuffer(1, capLen, actx.sampleRate), d = buf.getChannelData(0);
  let o = 0; for (const c of capChunks) { d.set(c, o); o += c.length; }
  return buf;
}

function stopSource() {
  if (curSrc) { try { curSrc.disconnect(); } catch (e) {} }
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  if (testNode) { try { testNode.stop(); } catch (e) {} testNode = null; }
  curSrc = null; curKind = null;
  updateSourceButtons();
}
function attach(node, kind) {
  if (mode === 'ana') exitAnalysis(false);
  resetCapture();
  curSrc = node; curKind = lastKind = kind;
  node.connect(analyser); node.connect(monGain);
  if (capNode) node.connect(capNode);
  $('#splash').hidden = true;
  updateSourceButtons();
}
function updateSourceButtons() {
  $('#bMic').classList.toggle('on', mode === 'live' && curKind === 'mic');
  $('#bTest').classList.toggle('on', mode === 'live' && curKind === 'test');
  $('#bFile').classList.toggle('on', mode === 'ana' && A.kind === 'file');
}

async function startMic(deviceId) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
    return toast('Microphone needs a secure page: open this file directly from disk, or serve it over https:// or localhost.');
  await ensureAudio();
  // Try progressively simpler requests: some browsers/devices reject the "raw" constraints
  // or a remembered device id with NotFoundError / OverconstrainedError.
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const attempts = [];
  if (deviceId) attempts.push({ audio: { deviceId: { exact: deviceId }, ...raw } });
  attempts.push({ audio: raw }, { audio: true });
  let s = null, err = null;
  for (const c of attempts) {
    try { s = await navigator.mediaDevices.getUserMedia(c); break; }
    catch (e) { err = e; if (e.name === 'NotAllowedError' || e.name === 'SecurityError') break; }
  }
  if (!s) return toast('Microphone: ' + await micDiagnosis(err));
  stopSource();
  stream = s;
  attach(actx.createMediaStreamSource(stream), 'mic');
  listDevices(stream.getAudioTracks()[0]?.getSettings().deviceId);
}
async function micDiagnosis(e) {
  const framed = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();
  let inputs = -1;
  try { inputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput').length; } catch (_) {}
  const name = e ? e.name : 'Error';
  if (framed && (name === 'NotAllowedError' || name === 'NotFoundError' || inputs === 0))
    return 'this page is running inside an embedded viewer that has no microphone access. Open the .html file directly in Chrome, Edge, Firefox or Safari.';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'permission denied. Allow the microphone for this page (address-bar icon) and check your OS privacy settings for the browser.';
  if (name === 'NotFoundError' || inputs === 0)
    return 'the browser can\'t see any microphone. Check one is connected and enabled, and that your OS allows this browser to use it (Linux: check `pactl list short sources`; Snap/Flatpak browsers need audio-record / pulseaudio permission).';
  if (name === 'NotReadableError')
    return 'the microphone is in use by another app or blocked by the OS/driver.';
  return (e && (e.message || e.name)) || 'unknown error';
}
async function listDevices(activeId) {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    const sel = $('#dev'); sel.innerHTML = '';
    devs.forEach((d, i) => {
      const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Input ${i + 1}`;
      if (d.deviceId === activeId) o.selected = true; sel.appendChild(o);
    });
    $('#devWrap').hidden = devs.length < 2;
  } catch (e) {}
}

async function startFile(file) {
  try {
    await ensureAudio();
    toast(`Decoding ${file.name}…`, true, 60000);
    const buf = await actx.decodeAudioData(await file.arrayBuffer());
    hideToast();
    enterAnalysis(buf, file.name, 'file');
  } catch (e) { toast('Could not decode file: ' + (e && (e.message || e.name) || 'unsupported format')); }
}

function makeTestBuffer() {
  const rate = actx.sampleRate, dur = 10, n = rate * dur, buf = actx.createBuffer(1, n, rate), d = buf.getChannelData(0);
  const f0 = 50, f1 = Math.min(18000, rate * 0.45), TAU = Math.PI * 2;
  let p1 = 0, p2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    p1 = (p1 + TAU * f0 * Math.pow(f1 / f0, t / dur) / rate) % TAU;           // log sweep
    p2 = (p2 + TAU * (3000 + 400 * Math.sin(TAU * 0.5 * t)) / rate) % TAU;    // FM warble
    const pulse = (t % 1) < 0.2 ? 1 : 0;                                        // 6 kHz bursts
    d[i] = 0.22 * Math.sin(p1)
         + 0.08 * Math.sin(TAU * 1000 * t) + 0.025 * Math.sin(TAU * 2000 * t) + 0.008 * Math.sin(TAU * 3000 * t)
         + 0.08 * Math.sin(p2)
         + 0.07 * pulse * Math.sin(TAU * 6000 * t)
         + 0.01 * (Math.random() * 2 - 1);
  }
  return buf;
}
async function startTest() {
  await ensureAudio();
  stopSource();
  if (!testBuf || testBuf.sampleRate !== actx.sampleRate) testBuf = makeTestBuffer();
  testNode = actx.createBufferSource(); testNode.buffer = testBuf; testNode.loop = true; testNode.start();
  attach(testNode, 'test');
}

