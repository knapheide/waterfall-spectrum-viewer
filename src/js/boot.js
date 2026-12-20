/* ---------- boot ---------- */
buildLut(); syncControls(); initPool();
new ResizeObserver(layout).observe(view);
layout();
requestAnimationFrame(frame);
