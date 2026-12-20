'use strict';
const $ = s => document.querySelector(s);
const TL = 56, EW = 96, EGAP = 8, MR_LIVE = 14, OVW = 64, MR_ANA = OVW + 22, SPEC_TOP = 10, SPEC_AXIS = 22, PEAK_DECAY = 15, FLOOR = -300;
const CAP_SEC = 300;              // live capture length kept for analysis
let MR = MR_LIVE, ML = TL, mode = 'live';   // ML = left edge of the plots (after the energy panel)  // 'live' | 'ana'

/* ---------- settings ---------- */
const DEF = { fftSize: 8192, smoothing: 0.3, minDb: -120, maxDb: -20, fMin: 0, fMax: 0, log: false,
              cmap: 'turbo', speed: 1, peak: true, monitor: false, energy: true, enLin: false, playBand: false };
const st = Object.assign({}, DEF);
try { Object.assign(st, JSON.parse(localStorage.getItem('wfsv-settings') || '{}')); } catch (e) {}
st.paused = false;
const save = () => { try { const { paused, ...s } = st; localStorage.setItem('wfsv-settings', JSON.stringify(s)); } catch (e) {} };

