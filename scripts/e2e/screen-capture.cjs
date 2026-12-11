// Capture (screenshot): the top-bar button opens an area picker over a photograph of the screen; dragging copies that
// area to the clipboard as a picture, which pastes onto a moodboard (and in any other app, being an ordinary clipboard
// picture). Esc cancels. Gestalt Insight is the renamed note-taking button.
//   npm run build && xvfb-run -a node scripts/e2e/screen-capture.cjs   (Linux; on Windows omit xvfb-run)
const { _electron } = require('playwright');
const fs = require('fs'); const path = require('path');
const S = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synchronia-snip-')); const R = [];
const ok = (n, c, x = '') => { R.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  ' + x : ''}`); };
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..', '..')], env: { ...process.env, SYNCHRONIA_DATA_DIR: S + '/data' }, timeout: 180000 });
  const w = await app.firstWindow();
  const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  await w.setViewportSize({ width: 1400, height: 900 });
  await w.waitForSelector('.eva-status', { timeout: 60000 });
  const api = (m, u, b) => w.evaluate(async ([m, u, b]) => { const r = await fetch('/api' + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Synchronia': '1' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; }, [m, u, b]);
  const bar = w.locator('.topbar');
  const clipImage = () => app.evaluate(async ({ clipboard, nativeImage }) => {
    for (const it of await clipboard.read()) if (it.types.includes('image/png')) { const b = await it.getType('image/png'); return nativeImage.createFromBuffer(Buffer.from(await b.arrayBuffer())).getSize(); }
    return null;
  });
  ok('The top bar has Gestalt and Capture', await bar.getByRole('button', { name: 'Gestalt', exact: true }).count() === 1 && await bar.getByRole('button', { name: 'Capture', exact: true }).count() === 1);
  await bar.getByRole('button', { name: 'Gestalt', exact: true }).click();
  ok('Gestalt Insight opens the insight dialog', await w.getByRole('dialog', { name: 'Gestalt Insight' }).count() === 1);
  await w.keyboard.press('Escape'); await w.waitForTimeout(300);

  await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
  const picker = async (start) => { const p = app.waitForEvent('window', { timeout: 15000 }); await start(); const pw = await p; await pw.waitForSelector('#shot'); await pw.waitForFunction(() => document.getElementById('shot').naturalWidth > 0); return pw; };
  // Esc cancels: nothing copied
  let pw = await picker(() => bar.getByRole('button', { name: 'Capture', exact: true }).click());
  ok('The picker shows the screen with instructions', (await pw.locator('#hint').innerText()).includes('Drag to choose an area'));
  await pw.keyboard.press('Escape').catch(() => {}); await w.waitForTimeout(600);
  ok('Esc cancels (the clipboard is untouched)', (await app.evaluate(({ clipboard }) => clipboard.readText())) === 'before');
  // Drag an area
  pw = await picker(() => bar.getByRole('button', { name: 'Capture', exact: true }).click());
  await pw.mouse.move(100, 120); await pw.mouse.down(); await pw.mouse.move(250, 200, { steps: 5 }); await pw.mouse.move(400, 320, { steps: 5 });
  const label = await pw.locator('#size').innerText();
  await pw.mouse.up().catch(() => {}); await w.waitForTimeout(800);
  const img = await clipImage();
  ok('Dragging copies that area as a picture, full resolution', img && img.width === 300 && img.height === 200, JSON.stringify(img) + ' ' + label);
  ok('The size is shown while dragging', label === '300 × 200', label);
  ok('A message says it is copied', /Screenshot copied \(300 × 200\)/.test((await w.locator('.toast').allInnerTexts()).join(' ')));
  // Paste onto a moodboard
  const B = (await api('POST', '/moodboards', { title: 'Snips' })).body.id;
  await w.evaluate((b) => { history.pushState({}, '', `/moodboard/${b}`); dispatchEvent(new PopStateEvent('popstate')); }, B); await w.waitForSelector('.mb-stage'); await w.waitForTimeout(500);
  await w.locator('.mb-stage').click({ position: { x: 500, y: 300 } }); await w.keyboard.press('Control+v'); await w.waitForTimeout(1500);
  const its = (await api('GET', `/moodboards/${B}`)).body.items;
  ok('The screenshot pastes onto a moodboard as a picture', its.some((i) => i.kind === 'image'), JSON.stringify(its.map((i) => i.kind)));
  // Keyboard: Ctrl+Shift+S
  pw = await picker(() => w.keyboard.press('Control+Shift+S'));
  ok('Ctrl+Shift+S opens the picker', !!pw);
  await pw.keyboard.press('Enter').catch(() => {}); await w.waitForTimeout(800);
  const ci = await clipImage(); const whole = [ci?.width, ci?.height, ...(await app.evaluate(({ screen }) => { const d = screen.getPrimaryDisplay(); return [d.bounds.width * d.scaleFactor, d.bounds.height * d.scaleFactor]; }))];
  ok('Enter copies the whole screen', whole[0] === whole[2] && whole[1] === whole[3], JSON.stringify(whole));
  ok('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n${R.filter(Boolean).length}/${R.length} checks passed`);
  await app.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
