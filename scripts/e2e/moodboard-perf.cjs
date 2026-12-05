// Moodboard smoothness: 500 cards of every kind, then panning, wheel scrolling, zooming and dragging cards while
// every frame is timed. Reports the median and the 95th percentile frame time, and frames slower than 50 ms.
//   npm run build && xvfb-run -a node scripts/e2e/moodboard-perf.cjs
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-mbperf-'));
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow();
  await w.setViewportSize({ width: 1440, height: 950 });
  await w.waitForSelector('.eva-status', { timeout: 60000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const b = (await api('POST', '/moodboards', { title: 'Perf' })).body;
  const kinds = ['note', 'heading', 'todo', 'swatch', 'note', 'note'];
  const cards = [];
  for (let i = 0; i < 500; i++) {
    const k = kinds[i % kinds.length]; const x = (i % 25) * 270; const y = Math.floor(i / 25) * 190;
    cards.push({ kind: k, x, y, w: 250, h: 170, text: `Card ${i} with a few words of text to lay out`, color: k === 'swatch' ? '#8a3ffc' : 'violet', data: k === 'todo' ? { items: [{ t: 'One', done: true }, { t: 'Two', done: false }] } : undefined });
  }
  console.log('batch', (await api('POST', `/moodboards/${b.id}/items/batch`, { items: cards })).status);
  await w.evaluate((id) => { localStorage.setItem(`moodboard-view-${id}`, JSON.stringify({ x: 40, y: 40, s: 0.6 })); history.pushState({}, '', `/moodboard/${id}`); dispatchEvent(new PopStateEvent('popstate')); }, b.id);
  await w.waitForSelector('.mb-card'); await w.waitForTimeout(1500);
  const r = await w.locator('.mb-stage').boundingBox();
  const cdp = await w.context().newCDPSession(w); await cdp.send('Performance.enable');
  const cpu = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const measure = async (name, act) => {
    const c0 = await cpu();
    await w.evaluate(() => { window.__f = []; window.__lt = 0; window.__po = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }); window.__po.observe({ type: 'longtask' }); let last = performance.now(); const tick = (t) => { window.__f.push(t - last); last = t; if (window.__on) requestAnimationFrame(tick); }; window.__on = true; requestAnimationFrame(tick); });
    const t0 = Date.now(); await act(); const ms = Date.now() - t0;
    const [f, lt] = await w.evaluate(() => { window.__on = false; window.__po.disconnect(); return [window.__f.slice(1), Math.round(window.__lt)]; });
    const c1 = await cpu(); const d = (k) => Math.round((c1[k] - c0[k]) * 1000);
    f.sort((a, c) => a - c);
    const q = (p) => f[Math.min(f.length - 1, Math.floor(f.length * p))].toFixed(1);
    console.log(`${name.padEnd(22)} frames ${String(f.length).padStart(4)}  median ${q(0.5)} ms  p95 ${q(0.95)} ms  slow(>50ms) ${f.filter((x) => x > 50).length}  long tasks ${lt} ms  | CPU: script ${d('ScriptDuration')} ms, style ${d('RecalcStyleDuration')} ms, layout ${d('LayoutDuration')} ms, all tasks ${d('TaskDuration')} ms`);
  };
  const mx = r.x + 40; const my = r.y + r.height - 30; // an empty strip of board (cards start further in)
  await measure('pan (drag background)', async () => {
    await w.mouse.move(r.x + r.width - 20, r.y + r.height - 12); await w.mouse.down();
    for (let i = 0; i < 60; i++) await w.mouse.move(r.x + r.width - 20 - i * 8, r.y + r.height - 12 - i * 3);
    await w.mouse.up();
  });
  await measure('wheel scroll', async () => { await w.mouse.move(r.x + r.width / 2, r.y + r.height / 2); for (let i = 0; i < 40; i++) await w.mouse.wheel(0, 40); });
  await measure('ctrl+wheel zoom', async () => { await w.keyboard.down('Control'); for (let i = 0; i < 20; i++) await w.mouse.wheel(0, i < 10 ? -60 : 60); await w.keyboard.up('Control'); });
  const cid = await w.evaluate(() => { const st = document.querySelector('.mb-stage').getBoundingClientRect();
    const c = [...document.querySelectorAll('.mb-card')].find((e) => { const b = e.getBoundingClientRect(); return b.left > st.left + 200 && b.right < st.right - 300 && b.top > st.top + 60 && b.bottom < st.bottom - 200 && document.elementFromPoint(b.left + b.width / 2, b.top + 5)?.closest('.mb-card') === e; });
    return Number(c?.getAttribute('data-card')); });
  const xOf = async (i) => (await api('GET', `/moodboards/${b.id}`)).body.items.find((x) => x.id === i).x;
  const x0 = await xOf(cid);
  const c = await w.locator(`[data-card="${cid}"]`).boundingBox();
  await measure('drag a card', async () => {
    await w.mouse.move(c.x + c.width / 2, c.y + 6); await w.mouse.down();
    for (let i = 0; i < 60; i++) await w.mouse.move(c.x + c.width / 2 + i * 5, c.y + 6 + i * 2);
    await w.mouse.up();
  });
  await w.waitForTimeout(600); console.log('card moved by', (await xOf(cid)) - x0);
  await w.keyboard.press('Control+A').catch(() => {});
  await w.evaluate(() => document.querySelector('.mb-stage')?.focus());
  await app.evaluate(({ BrowserWindow }) => { const wc = BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: ['control'] }); });
  await w.waitForTimeout(400);
  const c2 = await w.locator(`[data-card="${cid}"]`).boundingBox();
  await measure('drag 500 cards', async () => {
    await w.mouse.move(c2.x + c2.width / 2, c2.y + 6); await w.mouse.down();
    for (let i = 0; i < 30; i++) await w.mouse.move(c2.x + c2.width / 2 + i * 4, c2.y + 6 + i * 2);
    await w.mouse.up();
  });
  const pan2 = async (label) => measure(label, async () => {
    await w.mouse.move(r.x + r.width - 20, r.y + r.height - 12); await w.mouse.down();
    for (let i = 0; i < 60; i++) await w.mouse.move(r.x + r.width - 20 - i * 8, r.y + r.height - 12 - i * 3);
    await w.mouse.up();
  });
  if (process.env.PERF_DIAG) {
    await w.keyboard.press('Escape'); await w.waitForTimeout(500);
    await pan2('pan again');
    await w.addStyleTag({ content: '.mb-stage:active{cursor:grab!important}' }); await w.waitForTimeout(300);
    await pan2('pan, no :active');
    await w.addStyleTag({ content: '.mb-card:hover .mb-x{opacity:0!important}' }); await w.waitForTimeout(300);
    await pan2('pan, no hover x');
  }
  await w.waitForTimeout(1500); console.log('others moved with it', (await xOf(cid + 1)) !== cards[cid].x);
  await w.waitForTimeout(1500);
  await app.close();
  fs.rmSync(S, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
