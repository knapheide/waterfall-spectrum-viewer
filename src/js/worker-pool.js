/* Worker pool: the FFTs for the analysis view run in background threads. The main thread only
   slices out the windows (cheap) so it never has to copy the whole recording to the workers. */
const WORKER_SRC = `'use strict'; const FFTT = {}, BAND_BLK = ${BAND_BLK};
${fftTables}
${fft}
${fftCore}
${spectraFromFrames}
onmessage = e => { const d = e.data, out = spectraFromFrames(fftTables(d.N), d.frames, d.counts, d.N), mean = out.mean, blk = out.blk;
  postMessage({ id: d.id, out, mean, blk }, mean ? [out.buffer, mean.buffer, blk.buffer] : [out.buffer, blk.buffer]); };`;
const pool = { workers: [], busy: [], jobs: new Map(), nextId: 1, ok: false };
function initPool() {
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'application/javascript' }));
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(url);
      w.onmessage = e => jobDone(i, e.data);
      w.onerror = e => { e.preventDefault(); poolFailed(); };
      pool.workers.push(w); pool.busy.push(0);
    }
    pool.ok = true;
  } catch (e) { pool.ok = false; }
}
function poolFailed() {   // e.g. a browser that refuses blob: workers on file:// — compute on the main thread instead
  if (!pool.ok) return;
  pool.ok = false; pool.jobs.clear(); A.pending = new Set(); A.complete = false;
  pool.workers.forEach(w => w.terminate());
  if (A.ovPending && A.buf) computeOverview();   // its jobs were lost with the workers
}
const poolFree = () => pool.busy.reduce((a, b) => a + b, 0) < pool.workers.length * 2;
function dispatch(job) {
  const N = job.N, frames = new Float32Array(job.centers.length * N);
  job.centers.forEach((c, j) => readFrame(frames, j * N, c, N));
  let wi = 0; for (let i = 1; i < pool.busy.length; i++) if (pool.busy[i] < pool.busy[wi]) wi = i;
  const id = pool.nextId++;
  pool.jobs.set(id, { rows: job.rows, key: job.key, nb: N / 2, ov: job.ov });
  pool.busy[wi]++;
  pool.workers[wi].postMessage({ id, N, counts: job.counts, frames }, [frames.buffer]);
}
function jobDone(wi, { id, out, mean, blk }) {
  pool.busy[wi] = Math.max(0, pool.busy[wi] - 1);
  const job = pool.jobs.get(id); pool.jobs.delete(id);
  if (job && job.ov) {   // overview rows (computeOverview)
    if (job.ov !== A.ov) return;
    job.rows.forEach((r, i) => A.ov.set(out.subarray(i * job.nb, (i + 1) * job.nb), r * job.nb));
    if (--A.ovPending === 0) overviewDone();
    return;
  }
  if (!job || job.key !== A.cacheKey || !A.buf) return;
  const nblk = blk.length / job.rows.length;
  job.rows.forEach((k, i) => {
    const spec = out.subarray(i * job.nb, (i + 1) * job.nb);
    if (mean) spec.mean = mean.subarray(i * job.nb, (i + 1) * job.nb);
    spec.blk = blk.subarray(i * nblk, (i + 1) * nblk);
    A.pending.delete(k); A.cache.set(k, spec);
  });
  A.newData = true; A.complete = false;
}

