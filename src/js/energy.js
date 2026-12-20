/* ---------- band energy ----------
   Level of everything in the visible frequency range, from the spectrum of a row: the band's
   bin powers are summed (Parseval), corrected for the Blackman window's power gain, and given
   as RMS dBFS where a full-scale sine reads 0 dB. In the analysis view the row spectra are
   kept as max-hold for the picture, but the band level uses the mean power across the row's windows. */
const WIN_POW = 0.42 * 0.42 + 0.5 * 0.5 / 2 + 0.08 * 0.08 / 2;   // mean of Blackman²
function bandBins() {
  const binHz = sr() / st.fftSize, nb = st.fftSize / 2;
  let b0 = Math.max(0, Math.ceil(fr[0] / binHz)), b1 = Math.min(nb - 1, Math.floor(fr[1] / binHz));
  if (b1 < b0) b0 = b1 = Math.min(nb - 1, Math.round((fr[0] + fr[1]) / 2 / binHz));
  return [b0, b1];
}
function bandDb(spec, b0, b1) {
  let s = 0;
  for (let b = b0; b <= b1; b++) s += Math.exp(spec[b] * 0.23025850929940458);   // 10^(dB/10)
  return 10 * Math.log10(4 * s / WIN_POW + 1e-30);   // 2·(one-sided → mean square) · 2 (sine = 0 dB)
}
let enKey = '', enW = new WeakMap();
function energyOf(spec) {   // cached per spectrum for the current band
  const key = fr[0] + '|' + fr[1] + '|' + st.fftSize;
  if (key !== enKey) { enKey = key; enW = new WeakMap(); }
  let e = enW.get(spec);
  if (e === undefined) { const [b0, b1] = bandBins(); e = bandDb(spec.mean || spec, b0, b1); enW.set(spec, e); }
  return e;
}

