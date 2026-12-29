'use strict';
const $ = s => document.querySelector(s);
const TAU = 2 * Math.PI;

/* ---------- settings ---------- */
const DEF = { meas: 'T', role: 'LR', start: 20, stop: 20000, points: 201, scale: 'log', stim: 'step', ifbw: 100, settle: 20,
              chirpT: 1, level: -12, outCh: 0, avg: 1, calOn: true, z0: 100, zl: 100, delay: 0, polar: true,
              fmtT: ['db', 'phase'], fmtR: ['zmag', 'zphase'], dutT: 'bandpass', dutR: 'speaker', inId: '', outId: '' };
const st = Object.assign({}, DEF);
try { Object.assign(st, JSON.parse(localStorage.getItem('avna-settings') || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem('avna-settings', JSON.stringify(st)); } catch (e) {} };

/* ---------- number formatting ---------- */
const wrapPi = a => a - TAU * Math.round(a / TAU);
function fmtEng(v, unit = '', digits = 4) {
  if (!isFinite(v)) return '—';
  if (v === 0) return '0 ' + unit;
  const e = Math.max(-5, Math.min(3, Math.floor(Math.log10(Math.abs(v) * (1 + 1e-12)) / 3)));
  return +(v / Math.pow(1000, e)).toPrecision(digits) + ' ' + ['f', 'p', 'n', 'µ', 'm', '', 'k', 'M', 'G'][e + 5] + unit;
}
const fmtHz = f => fmtEng(f, 'Hz', 5);

let toastT;
function toast(msg, info = false, ms = 9000) {
  const t = $('#toast'); t.textContent = msg; t.className = info ? 'info' : ''; t.style.display = 'block';
  clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, ms);
}
