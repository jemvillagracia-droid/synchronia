// Evangelion Ultima theme in the real app:
//   npm run build && xvfb-run -a node scripts/e2e/ultima-theme.cjs   (Linux; on Windows omit xvfb-run)
// Choose the theme in Settings, check it is remembered after a restart, then look at the screen itself: every page,
// the Nexus animations and the System Timer counting down to SYSTEM DOWN must show no coloured pixels at all.
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-ultima-')); fs.mkdirSync(S + '/shots'); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
const launch = () => _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S }, timeout: 180000 });
(async () => {
  let app = await launch(); let w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }, [m, u, b]);
  await api('POST', '/records/awards', { title: 'Outstanding Faculty Award', issuer: 'URS', date_received: '2026-12-01' });
  await api('POST', '/research/literature', { title: 'Belonging and resilience', authors: 'Santos, M. R.', year: '2026', findings: 'School belonging predicted resilience. '.repeat(40) });
  const go = (u) => w.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, u);

  await go('/settings?tab=appearance'); await w.getByRole('radio', { name: /Evangelion Ultima/ }).click(); await w.waitForTimeout(600);
  ok('Choosing Evangelion Ultima applies it at once (light surfaces)', await w.evaluate(() => document.documentElement.dataset.theme === 'ultima' && document.documentElement.dataset.tone === 'light'));
  const prefs = (await api('GET', '/preferences')).body || (await api('GET', '/settings/preferences')).body || {};
  ok('The choice is saved', JSON.stringify(prefs).includes('"ultima"'), JSON.stringify(prefs).slice(0, 120));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  app = await launch(); w = await app.firstWindow(); await w.waitForSelector('.eva-status', { timeout: 60000 });
  ok('After a restart the app opens in Evangelion Ultima', await w.evaluate(() => document.documentElement.dataset.theme === 'ultima'));
  const colours = await w.evaluate(() => { const c = getComputedStyle(document.documentElement); return ['--accent', '--bg-1', '--text', '--ok', '--orange', '--red', '--cyan'].map((v) => c.getPropertyValue(v).trim()); });
  ok('Accent is black, surfaces white, role colours grey', colours[0] === '#0a0a0a' && colours[1] === '#ffffff' && colours.slice(3).every((x) => /^#([0-9a-f]{2})\1\1$/i.test(x)), colours.join(' '));

  // The screen itself: clearly coloured pixels (largest channel difference over 8) in the window.
  const colourPixels = () => app.evaluate(async ({ BrowserWindow }) => {
    const b = BrowserWindow.getAllWindows().find((x) => x.isVisible()); const img = await b.webContents.capturePage(); const bm = img.toBitmap(); const { width, height } = img.getSize();
    let n = 0; for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) { const i = (y * width + x) * 4; if (Math.max(bm[i], bm[i + 1], bm[i + 2]) - Math.min(bm[i], bm[i + 1], bm[i + 2]) > 8) n++; }
    return n ? { n, png: img.toPNG().toString('base64') } : { n };
  }).then((r) => { if (r.png) fs.writeFileSync(`${S}/shots/coloured-${Date.now()}.png`, Buffer.from(r.png, 'base64')); return r.n; });
  const worst = async (ms, every = 300) => { let m = 0; const t0 = Date.now(); while (Date.now() - t0 < ms) { m = Math.max(m, await colourPixels()); await w.waitForTimeout(every); } return m; };
  const g = (n) => n === 0;
  for (const u of ['/', '/research?tab=literature', '/research', '/calendar', '/credentials', '/portfolio', '/cv', '/intelligence', '/knowledge', '/extension', '/moodboard', '/system-check']) {
    await go(u); const n = await worst(2200, 200); ok(`${u}: black and white, also while the page opens`, g(n), `${n} coloured pixels`);
  }
  await go('/'); ok('Central Nexus animations stay black and white', g(await worst(5000)));
  await go('/timer'); await w.waitForSelector('.tmr-digits');
  await w.fill('[aria-label="Custom minutes"]', '0.2'); await w.getByRole('button', { name: 'Set', exact: true }).click();
  await w.getByRole('button', { name: 'Start', exact: true }).click();
  const run = await worst(6000); await w.screenshot({ path: S + '/shots/timer-running.png' });
  ok('System Timer counting down (final-minute alarm state) is black and white', g(run), `${run} coloured pixels`);
  await w.waitForSelector('.tmr-down', { timeout: 15000 }).catch(() => {});
  const down = await worst(3000); await w.screenshot({ path: S + '/shots/system-down.png' });
  ok('SYSTEM DOWN alert is black and white', await w.locator('.tmr-down').isVisible().catch(() => false) && g(down), `${down} coloured pixels`);
  const tc = await w.evaluate(() => { const lum = (c) => { const p = c.match(/\d+(\.\d+)?/g).map(Number).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]; };
    const el = document.querySelector('.tmr-down-title'); const fg = lum(getComputedStyle(el).color); return (1 + 0.05) / (fg + 0.05); });
  ok('SYSTEM DOWN title stays readable (contrast at least 4.5:1)', tc >= 4.5, tc.toFixed(2));

  await w.getByRole('button', { name: 'Dismiss' }).click().catch(() => {}); await w.waitForTimeout(400);
  await go('/settings?tab=appearance'); await w.getByRole('radio', { name: /Violet \(default\)/ }).click(); await w.waitForTimeout(400);
  ok('Switching back to Violet restores the colours', await w.evaluate(() => !document.documentElement.dataset.theme && getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() !== '#0a0a0a'));
  console.log(`${R.filter(Boolean).length}/${R.length} checks passed — screenshots in ${S}/shots`);
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('fatal', e.message); process.exit(2); });
