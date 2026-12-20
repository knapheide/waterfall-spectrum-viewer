/* ---------- live per-frame processing ---------- */
const level = v => { const t = (v - st.minDb) / (st.maxDb - st.minDb) * 255; return t <= 0 ? 0 : t >= 255 ? 255 : t | 0; };
function pushRow(now) {
  writeRow = (writeRow - 1 + ph) % ph;
  const base = writeRow * pw;
  for (let x = 0; x < pw; x++) { const v = row[x]; dbRing[base + x] = v; rowU32[x] = lut[level(v)]; }
  rg.putImageData(rowImg, 0, writeRow);
  timeRing[writeRow] = now;
  eRing[writeRow] = liveEnergy;
  if (filled < ph) filled++;
  rowCount++;
}
function recolorAll() {
  const img = rg.createImageData(pw, ph), u = new Uint32Array(img.data.buffer);
  for (let i = 0; i < u.length; i++) u[i] = lut[level(dbRing[i])];
  rg.putImageData(img, 0, 0);
}

