// UHD: on big windows at 100% Windows scaling the interface is enlarged automatically (quarter steps, up to 200%),
// every page still fits its window, and Ctrl + / − / 0 work on top of the automatic size.
//   npm run build && xvfb-run -a -s "-screen 0 3900x2250x24" node scripts/e2e/uhd.cjs [shots-dir]
const { _electron } = require('playwright'); const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-uhd-')); const OUT = process.argv[2] || S; fs.mkdirSync(OUT, { recursive: true });
const R = []; const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x && !c ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--force-device-scale-factor=1', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data', SYNCHRONIA_DOWNLOAD_DIR: S }, timeout: 300000 });
  const w = await app.firstWindow(); const errors = [];
  w.on('pageerror', (e) => errors.push(e.message)); w.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api'))); w.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.text()) && errors.push(m.text()));
  await w.waitForSelector('.unit-monitor', { timeout: 300000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return r.json().catch(() => null); }, [m, u, b]);
  await api('PUT', '/profile', { full_name: 'Maria Santos' });
  const size = async (W, H) => { await app.evaluate(({ BrowserWindow }, [W, H]) => { const b = BrowserWindow.getAllWindows().find((x) => x.isVisible()); b.unmaximize(); b.setContentSize(W, H); }, [W, H]); await w.waitForTimeout(700); };
  const zoom = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents.getZoomFactor());
  // Electron's own capture: Playwright's page screenshot crops a zoomed page to its CSS size.
  const shot = async (file) => fs.writeFileSync(file, Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows().find((x) => x.isVisible()).webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  const go = async (r) => { await w.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, r); await w.waitForTimeout(700); };
  const fit = () => w.evaluate(() => { const m = document.querySelector('.main'); return { vw: innerWidth, vh: innerHeight, scroll: m.scrollHeight > m.clientHeight + 1, side: document.documentElement.scrollWidth > innerWidth + 1 }; });

  for (const [W, H, f] of [[3840, 2160, 2], [2560, 1440, 1.25], [3440, 1440, 1.25], [1920, 1080, 1], [1366, 768, 1]]) {
    await size(W, H); await go('/');
    const z = await zoom(); const v = await fit();
    ok(`${W}×${H}: interface at ${Math.round(f * 100)}%`, Math.abs(z - f) < 0.01, `zoom ${z}`);
    ok(`${W}×${H}: the Central Nexus fits the window with no scrolling`, (W < 1180 || !v.scroll) && !v.side, JSON.stringify(v));
    if (W >= 2560) await shot(path.join(OUT, `nexus-${W}x${H}.png`));
  }
  await size(3840, 2160);
  const pages = ['/calendar', '/extension', '/research', '/portfolio', '/credentials', '/cv', '/intelligence', '/knowledge', '/settings', '/timer', '/moodboard', '/system-check'];
  const sideways = []; for (const p of pages) { await go(p); const v = await fit(); if (v.side) sideways.push(p); }
  ok(`3840×2160: ${pages.length} other pages have no sideways scroll`, !sideways.length, sideways.join(' '));
  await go('/timer'); await shot(path.join(OUT, 'timer-3840x2160.png'));
  await go('/');

  // Ctrl + / − / 0 on top of the automatic size (real key input)
  const key = (keyCode) => app.evaluate(({ BrowserWindow }, k) => { const wc = BrowserWindow.getAllWindows().find((b) => b.isVisible()).webContents; wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: ['control'] }); }, keyCode);
  await w.locator('main').click({ position: { x: 4, y: 4 } }).catch(() => {});
  await key('='); await w.waitForTimeout(200); const zin = await zoom();
  await key('-'); await key('-'); await w.waitForTimeout(200); const zout = await zoom();
  await key('0'); await w.waitForTimeout(200); const zback = await zoom();
  ok('Ctrl+= / Ctrl+- adjust on top of 200%, Ctrl+0 returns to it', zin > 2 && zout < 2 && Math.abs(zback - 2) < 0.01, `${zin} ${zout} ${zback}`);
  await size(1600, 1000); ok('Back to a normal window: 100%', Math.abs((await zoom()) - 1) < 0.01);

  // Every dock pop-up still opens and closes at UHD
  await size(3840, 2160); await go('/');
  const docks = await w.locator('[data-dock]').count(); let opened = 0;
  for (let i = 0; i < docks; i++) { await w.locator('[data-dock]').nth(i).click(); await w.waitForTimeout(250); if (await w.locator('.modal').count()) opened++; await w.keyboard.press('Escape'); await w.waitForTimeout(200); }
  ok(`3840×2160: all ${docks} dock buttons open their pop-up`, docks > 10 && opened === docks, `${opened}/${docks}`);
  ok('No page errors', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} passed · shots in ${OUT}`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
