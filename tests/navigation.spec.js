// Navigation in the analysis view: pan, Ctrl+drag box zoom, zoom back, seeking, wheel/pinch zoom,
// zoom-out carry-over, two-finger touch pinch, keyboard.
const { test, expect } = require('@playwright/test');
const { REF, openViewer, loadWav, pointAt, viewState, setView, ctrlWheel, ctrlDrag, trackErrors } = require('./helpers');

test.describe('navigation', () => {
  let errors;
  test.beforeEach(async ({ page }) => { errors = trackErrors(page); await openViewer(page); await loadWav(page); });
  test.afterEach(() => expect(errors).toEqual([]));

  test('left-drag pans frequency and time', async ({ page }) => {
    await setView(page, { lo: 2000, hi: 8000, t0: 10, span: 10 });
    await page.mouse.move(600, 600); await page.mouse.down();
    await page.mouse.move(700, 500, { steps: 6 }); await page.mouse.up();
    const v = await viewState(page);
    expect(v.lo).toBeLessThan(2000);              // content follows the pointer to the right → lower Hz
    expect(v.hi - v.lo).toBeCloseTo(6000, 0);     // same width
    expect(v.t0).toBeGreaterThan(10);             // dragged up → later time
    expect(v.span).toBeCloseTo(10, 1);
  });

  test('Ctrl+drag zooms to the box; thin boxes zoom one axis; zoom back undoes', async ({ page }) => {
    await ctrlDrag(page, await pointAt(page, 500, 10), await pointAt(page, 3000, 20));
    let v = await viewState(page);
    expect(v.lo).toBeCloseTo(500, -1); expect(v.hi).toBeCloseTo(3000, -1);
    expect(v.t0).toBeCloseTo(10, 0); expect(v.t1).toBeCloseTo(20, 0);

    // thin horizontal box: frequency only
    await ctrlDrag(page, await pointAt(page, 900, 14), await pointAt(page, 1100, 14.05));
    v = await viewState(page);
    expect(v.lo).toBeCloseTo(900, -1); expect(v.hi).toBeCloseTo(1100, -1);
    expect(v.t0).toBeCloseTo(10, 0); expect(v.t1).toBeCloseTo(20, 0);

    // right-click steps back twice, then the Zoom back button is disabled
    await page.mouse.click(600, 600, { button: 'right' });
    v = await viewState(page); expect(v.lo).toBeCloseTo(500, -1); expect(v.t0).toBeCloseTo(10, 0);
    await page.keyboard.press('Backspace');
    v = await viewState(page); expect(v.lo).toBe(0); expect(v.t1).toBeCloseTo(REF.dur, 1);
    await expect(page.locator('#bZoomBack')).toBeDisabled();
  });

  test('click sets the play position, double-click fits', async ({ page }) => {
    await setView(page, { lo: 1000, hi: 3000, t0: 5, span: 10 });
    const p = await pointAt(page, 2000, 12);
    await page.mouse.click(p.x, p.y);
    expect(await page.evaluate(() => A.pos)).toBeCloseTo(12, 1);
    await page.mouse.dblclick(p.x, p.y);
    const v = await viewState(page);
    expect(v.lo).toBe(0); expect(v.t0).toBe(0); expect(v.t1).toBeCloseTo(REF.dur, 1);
  });

  test('pinch (Ctrl+wheel) zooms time over the waterfall and frequency over the spectrum', async ({ page }) => {
    await setView(page, { lo: 2000, hi: 8000, t0: 10, span: 16 });
    const top = await page.evaluate(() => view.getBoundingClientRect().top);
    await ctrlWheel(page, 600, top + 500, -8, 10);
    let v = await viewState(page);
    expect(v.span).toBeLessThan(10);              // time zoomed in
    expect(v.lo).toBe(2000); expect(v.hi).toBe(8000);
    await ctrlWheel(page, 600, top + 120, -8, 10);
    const w = await viewState(page);
    expect(w.hi - w.lo).toBeLessThan(4000);       // frequency zoomed in
    expect(w.span).toBeCloseTo(v.span, 3);
  });

  test('zooming out continues on the other axis at full scale', async ({ page }) => {
    await setView(page, { lo: 3000, hi: 5000, t0: 15, span: 10 });
    const top = await page.evaluate(() => view.getBoundingClientRect().top);
    await ctrlWheel(page, 600, top + 500, 60, 4);    // pinch out over the waterfall
    const v = await viewState(page);
    expect(v.span).toBeCloseTo(REF.dur, 1);          // time reached full scale…
    expect(v.hi - v.lo).toBeGreaterThan(2500);       // …then frequency widened
    expect(v.hi - v.lo).toBeLessThan(REF.sr / 2);
    await page.keyboard.press('-');                  // the − key carries over too
    const w = await viewState(page);
    expect(w.hi - w.lo).toBeGreaterThan(v.hi - v.lo);
  });

  test('keyboard scrolls and zooms time', async ({ page }) => {
    await setView(page, { t0: 10, span: 10 });
    await page.keyboard.press('End');
    expect((await viewState(page)).t1).toBeCloseTo(REF.dur, 1);
    await page.keyboard.press('Home');
    expect((await viewState(page)).t0).toBe(0);
    await page.keyboard.press('+');
    expect((await viewState(page)).span).toBeLessThan(10);
  });

  test('overview strip jumps in time', async ({ page }) => {
    await setView(page, { t0: 0, span: 5 });
    const p = await page.evaluate(() => { const r = view.getBoundingClientRect(); return { x: r.left + ovX() + OVW / 2, y: r.top + SH + (H - SH) * 0.75 }; });
    await page.mouse.click(p.x, p.y);
    const v = await viewState(page);
    expect((v.t0 + v.t1) / 2).toBeCloseTo(REF.dur * 0.75, 0);
  });
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('two-finger pinch zooms both axes by the finger spread', async ({ page, context }) => {
    const errors = trackErrors(page);
    await openViewer(page); await loadWav(page);
    await setView(page, { lo: 2000, hi: 8000, t0: 10, span: 18 });
    const top = await page.evaluate(() => view.getBoundingClientRect().top);
    const cdp = await context.newCDPSession(page);
    const tp = pts => pts.map((q, i) => ({ x: q[0], y: q[1], id: i }));
    const cx = 640, cy = top + 520;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([[cx - 50, cy - 50], [cx + 50, cy + 50]]) });
    for (let s = 1; s <= 10; s++) {
      const d = 50 + s * 10;   // spread 100 → 300 px on both axes = 3× zoom
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp([[cx - d, cy - d], [cx + d, cy + d]]) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const v = await viewState(page);
    expect(v.hi - v.lo).toBeCloseTo(2000, -2);
    expect(v.span).toBeCloseTo(6, 0);
    expect(errors).toEqual([]);
  });
});
