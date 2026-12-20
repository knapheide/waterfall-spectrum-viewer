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
/* spec: dB per bin (the mean across windows if spec.mean is there). Analysis spectra also carry
   spec.blk, linear power summed over blocks of BAND_BLK bins: whole blocks inside the band are
   taken from it, so only the bins at the band's two edges are converted from dB. */
function bandDb(spec, b0, b1) {
  const d = spec.mean || spec, blk = spec.blk, E = 0.23025850929940458;   // exp(dB·E) = 10^(dB/10)
  let s = 0, k0 = 0, k1 = 0;
  if (blk) { k0 = Math.ceil(b0 / BAND_BLK); k1 = Math.floor((b1 + 1) / BAND_BLK); }
  if (k1 > k0) {
    for (let b = b0; b < k0 * BAND_BLK; b++) s += Math.exp(d[b] * E);
    for (let k = k0; k < k1; k++) s += blk[k];
    for (let b = k1 * BAND_BLK; b <= b1; b++) s += Math.exp(d[b] * E);
  } else for (let b = b0; b <= b1; b++) s += Math.exp(d[b] * E);
  return 10 * Math.log10(4 * s / WIN_POW + 1e-30);   // 2·(one-sided → mean square) · 2 (sine = 0 dB)
}
let enKey = '', enW = new WeakMap();
function energyOf(spec) {   // cached per spectrum for the current band
  const key = fr[0] + '|' + fr[1] + '|' + st.fftSize;
  if (key !== enKey) { enKey = key; enW = new WeakMap(); }
  let e = enW.get(spec);
  if (e === undefined) { const [b0, b1] = bandBins(); e = bandDb(spec, b0, b1); enW.set(spec, e); }
  return e;
}

