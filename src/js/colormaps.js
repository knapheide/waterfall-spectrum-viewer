/* ---------- colormaps ---------- */
const CMAPS = {
  turbo:   ['#30123b','#4145ab','#4675ed','#39a2fc','#1bcfd4','#24eca6','#61fc6c','#a4fc3b','#d1e834','#f3c63a','#fe9b2d','#f36315','#d93806','#b11901','#7a0402'],
  viridis: ['#440154','#482878','#3e4a89','#31688e','#26828e','#1f9e89','#35b779','#6ece58','#b5de2b','#fde725'],
  inferno: ['#000004','#1b0c41','#4a0c6b','#781c6d','#a52c60','#cf4446','#ed6925','#fb9b06','#f7d13d','#fcffa4'],
  magma:   ['#000004','#180f3d','#440f76','#721f81','#9e2f7f','#cd4071','#f1605d','#fd9668','#feca8d','#fcfdbf'],
  classic: ['#000000','#00007f','#0000ff','#00ffff','#ffff00','#ff0000','#ffffff'],
  gray:    ['#000000','#ffffff'],
};
const lut = new Uint32Array(256), lutRgb = [];
const BGPX = ((255 << 24) | (0x14 << 16) | (0x0e << 8) | 0x0b) >>> 0;   // #0b0e14 as RGBA little-endian
function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function buildLut() {
  const stops = (CMAPS[st.cmap] || CMAPS.turbo).map(hexRgb), n = stops.length - 1;
  for (let i = 0; i < 256; i++) {
    const t = i / 255 * n, k = Math.min(n - 1, Math.floor(t)), f = t - k, a = stops[k], b = stops[k + 1];
    const r = Math.round(a[0] + (b[0] - a[0]) * f), g = Math.round(a[1] + (b[1] - a[1]) * f), bl = Math.round(a[2] + (b[2] - a[2]) * f);
    lut[i] = ((255 << 24) | (bl << 16) | (g << 8) | r) >>> 0;
    lutRgb[i] = [r, g, bl];
  }
}

